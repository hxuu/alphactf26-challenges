/*
 * nvault-tpmgw - locality shim for the swtpm control channel.
 *
 * Why this exists
 * ---------------
 * libtss2-tcti-swtpm sets the TPM locality through swtpm's *control* channel
 * during Tss2_Tcti_Swtpm_Init().  For a TCP transport it connects to
 * <command-port>+1, so a remote player using stock tpm2-tools needs something
 * listening there.  swtpm's control channel can also stop, reset and migrate
 * the TPM, so it must never be reachable by players.
 *
 * This shim forwards exactly one control operation:
 *
 *      request  : 00 00 00 05 <locality>     (5 bytes, big endian command 5
 *                                            = PTM_SET_LOCALITY)
 *      response : 00 00 00 <result>          (4 bytes, big endian result)
 *
 * Anything else is refused without touching the real control socket.  The
 * real swtpm control socket stays bound to loopback on a private port, and the
 * command channel is the only other thing players can reach.
 *
 * Environment:
 *   NV_GW_PORT        port to listen on            (default 2322)
 *   NV_GW_BIND        bind address                 (default 127.0.0.1)
 *   NV_GW_UPSTREAM    host:port of swtpm --ctrl    (default 127.0.0.1:2323)
 */

#define _GNU_SOURCE

#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

#define MAX_CONN      32
#define REQ_LEN       5
#define RES_LEN       4
#define IDLE_TIMEOUT_S 5

#define PTM_SET_LOCALITY 5u
#define ALLOWED_LOCALITY 0u
#define RC_DENIED        1u   /* any non-zero result is an error to the client */

struct conn {
    int fd;
    int used;
    size_t got;
    unsigned char buf[REQ_LEN];
    time_t last;
};

static const char *g_up_host = "127.0.0.1";
static unsigned short g_up_port = 2323;

static int send_all(int fd, const void *buf, size_t len)
{
    const unsigned char *p = buf;
    size_t off = 0;
    while (off < len) {
        ssize_t w = send(fd, p + off, len - off, MSG_NOSIGNAL);
        if (w < 0) {
            if (errno == EINTR)
                continue;
            return -1;
        }
        off += (size_t)w;
    }
    return 0;
}

static void send_result(int fd, uint32_t result)
{
    unsigned char out[RES_LEN];
    /* big endian, matching the client protocol */
    out[0] = (unsigned char)(result >> 24);
    out[1] = (unsigned char)(result >> 16);
    out[2] = (unsigned char)(result >> 8);
    out[3] = (unsigned char)result;
    send_all(fd, out, sizeof(out));
}

/* Relay an allowed request to the real control socket and return its answer. */
static void relay_to_swtpm(int cfd, const unsigned char *req)
{
    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_port = htons(g_up_port);
    if (inet_pton(AF_INET, g_up_host, &addr.sin_addr) != 1) {
        send_result(cfd, RC_DENIED);
        return;
    }

    int ufd = socket(AF_INET, SOCK_STREAM, 0);
    if (ufd < 0) {
        send_result(cfd, RC_DENIED);
        return;
    }

    struct timeval tv = { 2, 0 };
    setsockopt(ufd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    setsockopt(ufd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

    if (connect(ufd, (struct sockaddr *)&addr, sizeof(addr)) < 0) {
        close(ufd);
        send_result(cfd, RC_DENIED);
        return;
    }
    if (send_all(ufd, req, REQ_LEN) != 0) {
        close(ufd);
        send_result(cfd, RC_DENIED);
        return;
    }

    unsigned char resp[RES_LEN];
    size_t got = 0;
    while (got < sizeof(resp)) {
        ssize_t r = recv(ufd, resp + got, sizeof(resp) - got, 0);
        if (r <= 0) {
            if (r < 0 && errno == EINTR)
                continue;
            break;
        }
        got += (size_t)r;
    }
    close(ufd);

    if (got != sizeof(resp)) {
        send_result(cfd, RC_DENIED);
        return;
    }
    send_all(cfd, resp, sizeof(resp));
}

static void handle_request(struct conn *c)
{
    uint32_t cmd = ((uint32_t)c->buf[0] << 24) | ((uint32_t)c->buf[1] << 16) |
                   ((uint32_t)c->buf[2] << 8) | (uint32_t)c->buf[3];
    unsigned locality = c->buf[4];

    if (cmd == PTM_SET_LOCALITY && locality == ALLOWED_LOCALITY) {
        relay_to_swtpm(c->fd, c->buf);
    } else {
        /* Everything else - including shutdown, init, state migration and
         * non-zero localities - is refused locally. */
        send_result(c->fd, RC_DENIED);
    }
}

int main(void)
{
    const char *port_s = getenv("NV_GW_PORT");
    const char *bind_s = getenv("NV_GW_BIND");
    const char *up = getenv("NV_GW_UPSTREAM");

    int port = port_s ? atoi(port_s) : 2322;
    if (!bind_s)
        bind_s = "127.0.0.1";
    if (up) {
        static char host[128];
        snprintf(host, sizeof(host), "%s", up);
        char *colon = strrchr(host, ':');
        if (colon) {
            *colon = '\0';
            g_up_port = (unsigned short)atoi(colon + 1);
        }
        char *resolved = host;
        g_up_host = resolved;
    }
    if (port <= 0 || port > 65535) {
        fprintf(stderr, "tpmgw: bad NV_GW_PORT\n");
        return 1;
    }

    signal(SIGPIPE, SIG_IGN);

    int lfd = socket(AF_INET, SOCK_STREAM, 0);
    if (lfd < 0) {
        perror("tpmgw: socket");
        return 1;
    }
    int one = 1;
    setsockopt(lfd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));

    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_port = htons((unsigned short)port);
    if (inet_pton(AF_INET, bind_s, &addr.sin_addr) != 1) {
        fprintf(stderr, "tpmgw: bad NV_GW_BIND\n");
        return 1;
    }
    if (bind(lfd, (struct sockaddr *)&addr, sizeof(addr)) < 0) {
        perror("tpmgw: bind");
        return 1;
    }
    if (listen(lfd, 16) < 0) {
        perror("tpmgw: listen");
        return 1;
    }
    fprintf(stderr, "tpmgw: locality shim on %s:%d -> %s:%u (set-locality only)\n",
            bind_s, port, g_up_host, g_up_port);

    static struct conn conns[MAX_CONN];
    for (int i = 0; i < MAX_CONN; i++)
        conns[i].fd = -1;
    conns[0].fd = lfd;
    conns[0].used = 1;

    for (;;) {
        struct pollfd pfd[MAX_CONN];
        int n = 0;
        for (int i = 0; i < MAX_CONN; i++) {
            pfd[i].fd = conns[i].fd;
            pfd[i].events = conns[i].fd >= 0 ? POLLIN : 0;
            pfd[i].revents = 0;
            if (conns[i].fd >= 0)
                n = i + 1;
        }
        if (n == 0)
            break;
        if (poll(pfd, (nfds_t)n, 1000) < 0) {
            if (errno == EINTR)
                continue;
            perror("tpmgw: poll");
            break;
        }

        time_t now = time(NULL);

        if (pfd[0].revents & POLLIN) {
            int cfd = accept(lfd, NULL, NULL);
            if (cfd >= 0) {
                int slot = -1;
                for (int i = 1; i < MAX_CONN; i++)
                    if (!conns[i].used) { slot = i; break; }
                if (slot < 0) {
                    close(cfd);
                } else {
                    struct conn *c = &conns[slot];
                    memset(c, 0, sizeof(*c));
                    c->used = 1;
                    c->fd = cfd;
                    c->last = now;
                }
            }
        }

        for (int i = 1; i < MAX_CONN; i++) {
            struct conn *c = &conns[i];
            if (c->fd < 0)
                continue;
            if (!(pfd[i].revents & (POLLIN | POLLHUP | POLLERR)))
                continue;

            ssize_t r = recv(c->fd, c->buf + c->got, REQ_LEN - c->got, 0);
            if (r <= 0) {
                close(c->fd);
                c->fd = -1;
                c->used = 0;
                continue;
            }
            c->got += (size_t)r;
            c->last = now;
            if (c->got == REQ_LEN) {
                handle_request(c);
                close(c->fd);
                c->fd = -1;
                c->used = 0;
            }
        }

        for (int i = 1; i < MAX_CONN; i++) {
            struct conn *c = &conns[i];
            if (c->fd >= 0 && now - c->last > IDLE_TIMEOUT_S) {
                close(c->fd);
                c->fd = -1;
                c->used = 0;
            }
        }
    }
    return 0;
}
