/*
 * nvault - NVault TPM NV cache broker.
 *
 * A menu-driven front end for a TPM 2.0 NV cache.  It holds the TPM owner
 * authorization, seeds a local cache from PUBLIC_NV, lets the operator stage
 * bytes into it, and commits the cache to NV on request.
 *
 * It is deployed under socat:
 *     socat TCP-LISTEN:$PORT,reuseaddr,fork EXEC:/usr/local/bin/nvault,stderr
 * There is no socket code in here: one process serves exactly one connection
 * on stdin/stdout.
 *
 * Environment:
 *   NV_TPM_TCTI         TCTI config       (default swtpm:host=127.0.0.1,port=2321)
 *   NV_OWNER_AUTH_FILE  owner auth file   (default /tmp/nvault/owner.auth)
 */

#define _GNU_SOURCE

#include <ctype.h>
#include <errno.h>
#include <limits.h>
#include <signal.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include <tss2/tss2_esys.h>
#include <tss2/tss2_rc.h>
#include <tss2/tss2_tctildr.h>

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

#define CACHE_SIZE   0x100
#define PUBLIC_NV    0x01500010u
#define POLICY_NV    0x01500020u
#define SEALED_FLAG  0x81000002u
#define POLICY_OFFSET 0

#define TPM_TIMEOUT_S 15
#define LINE_MAX_LEN  1024   /* 0x100 bytes of hex needs 513 */

static const uint8_t POLICY_MAGIC[8] = { 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08 };

struct nv_cache {
    uint32_t nv_handle;
    uint32_t dirty;
    uint8_t  data[CACHE_SIZE];
};

/* The cache is moved to and from NV as one flat object, so its layout is part
 * of the contract with the rest of the tooling. */
_Static_assert(offsetof(struct nv_cache, data) == 8,
               "nv_cache layout must stay stable");
_Static_assert(sizeof(struct nv_cache) == 8 + CACHE_SIZE,
               "nv_cache must not grow padding");

/* Single static instance of the cache. */
struct nv_cache_arena {
    uint8_t pad_before[CACHE_SIZE];
    struct nv_cache cache;
    uint8_t pad_after[CACHE_SIZE];
};

static struct nv_cache_arena g_arena;
static struct nv_cache *const g_cache = &g_arena.cache;

static const char *g_tcti = "swtpm:host=127.0.0.1,port=2321";
static const char *g_auth_path = "/tmp/nvault/owner.auth";
static unsigned char g_owner_auth[64];
static size_t g_owner_auth_len;

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

static int hexval(int c)
{
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

static int hex_to_bytes(const char *hex, uint8_t *out, size_t out_len)
{
    if (strlen(hex) != out_len * 2)
        return -1;
    for (size_t i = 0; i < out_len; i++) {
        int hi = hexval((unsigned char)hex[i * 2]);
        int lo = hexval((unsigned char)hex[i * 2 + 1]);
        if (hi < 0 || lo < 0)
            return -1;
        out[i] = (uint8_t)((hi << 4) | lo);
    }
    return 0;
}

static void hexdump(const uint8_t *buf, size_t len)
{
    for (size_t i = 0; i < len; i += 32) {
        printf("  %04zx  ", i);
        for (size_t j = i; j < i + 32 && j < len; j++)
            printf("%02x", buf[j]);
        printf("\n");
    }
}

static void on_alarm(int sig)
{
    (void)sig;
}

static char *read_line(const char *prompt, char *buf, size_t cap)
{
    if (prompt)
        printf("%s", prompt);
    fflush(stdout);
    if (!fgets(buf, (int)cap, stdin))
        return NULL;
    size_t n = strlen(buf);
    while (n > 0 && (buf[n - 1] == '\n' || buf[n - 1] == '\r'))
        buf[--n] = '\0';
    return buf;
}

static int read_owner_auth(void)
{
    FILE *f = fopen(g_auth_path, "r");
    if (!f) {
        printf("[!] cannot open owner authorization %s: %s\n", g_auth_path, strerror(errno));
        return -1;
    }
    unsigned char buf[256];
    size_t n = fread(buf, 1, sizeof(buf), f);
    fclose(f);

    size_t h = 0;
    for (size_t i = 0; i < n; i++) {
        if (isspace(buf[i]))
            continue;
        if (h >= sizeof(g_owner_auth)) {
            printf("[!] owner authorization is too long\n");
            return -1;
        }
        g_owner_auth[h++] = buf[i];
    }
    if (h == 0) {
        printf("[!] owner authorization file is empty\n");
        return -1;
    }
    g_owner_auth_len = h;
    return 0;
}

/* ------------------------------------------------------------------ */
/* TPM plumbing                                                        */
/* ------------------------------------------------------------------ */

struct tpm {
    TSS2_TCTI_CONTEXT *tcti;
    ESYS_CONTEXT *esys;
    ESYS_TR owner;
};

/* TPM_RC_POLICY is 0x26; a format-1 error sets context bits above it. */
/* StartAuthSession rejects a zero-length caller nonce as TPM_RC_SIZE. */
static void make_nonce(TPM2B_NONCE *nonce)
{
    nonce->size = 32;
    FILE *f = fopen("/dev/urandom", "rb");
    if (f) {
        if (fread(nonce->buffer, 1, nonce->size, f) != nonce->size)
            for (UINT16 i = 0; i < nonce->size; i++)
                nonce->buffer[i] = (BYTE)(i * 7 + 1);
        fclose(f);
    } else {
        for (UINT16 i = 0; i < nonce->size; i++)
            nonce->buffer[i] = (BYTE)(i * 7 + 1);
    }
}

static int is_policy_rc(TSS2_RC rc)
{
    return (rc & 0x7f) == 0x26;
}

static const char *rc_str(TSS2_RC rc)
{
    const char *s = Tss2_RC_Decode(rc);
    return s ? s : "unknown TPM error";
}

static int tpm_open(struct tpm *t)
{
    memset(t, 0, sizeof(*t));
    TSS2_RC rc = Tss2_TctiLdr_Initialize(g_tcti, &t->tcti);
    if (rc != TSS2_RC_SUCCESS || !t->tcti) {
        printf("[!] TPM transport unavailable: 0x%08x %s\n", rc, rc_str(rc));
        return -1;
    }
    rc = Esys_Initialize(&t->esys, t->tcti, NULL);
    if (rc != TSS2_RC_SUCCESS || !t->esys) {
        printf("[!] TPM context failed: 0x%08x %s\n", rc, rc_str(rc));
        return -1;
    }
    /* Hierarchy handles have no public area; never route them through
     * Esys_TR_FromTPMPublic. */
    t->owner = ESYS_TR_RH_OWNER;

    TPM2B_AUTH auth = { 0 };
    auth.size = (UINT16)g_owner_auth_len;
    memcpy(auth.buffer, g_owner_auth, g_owner_auth_len);
    Esys_TR_SetAuth(t->esys, t->owner, &auth);
    return 0;
}

static void tpm_close(struct tpm *t)
{
    if (t->esys) {
        Esys_Finalize(&t->esys);
        t->esys = NULL;
    }
    t->tcti = NULL;
}

/* Wrap a TPM call in an alarm so a stalled TPM cannot hang the process. */
#define TPM_GUARD_BEGIN() do { alarm(TPM_TIMEOUT_S); } while (0)
#define TPM_GUARD_END()   do { alarm(0); } while (0)

static int tpm_nv_write(uint32_t handle, const uint8_t *buf, size_t len)
{
    struct tpm t;
    ESYS_TR nv = ESYS_TR_NONE;
    int ret = -1;

    TPM_GUARD_BEGIN();
    if (tpm_open(&t) != 0)
        goto done;

    TSS2_RC rc = Esys_TR_FromTPMPublic(t.esys, handle,
                                       ESYS_TR_NONE, ESYS_TR_NONE, ESYS_TR_NONE, &nv);
    if (rc != TSS2_RC_SUCCESS) {
        printf("[!] NV 0x%08x: 0x%08x %s\n", handle, rc, rc_str(rc));
        goto done;
    }

    TPM2B_MAX_NV_BUFFER data = { 0 };
    data.size = (UINT16)len;
    memcpy(data.buffer, buf, len);

    rc = Esys_NV_Write(t.esys, t.owner, nv,
                       ESYS_TR_PASSWORD, ESYS_TR_NONE, ESYS_TR_NONE, &data, 0);
    if (rc != TSS2_RC_SUCCESS) {
        printf("[!] TPM write to 0x%08x failed: 0x%08x %s\n", handle, rc, rc_str(rc));
        goto done;
    }
    ret = 0;

done:
    TPM_GUARD_END();
    tpm_close(&t);
    return ret;
}

static int tpm_nv_read(uint32_t handle, uint8_t *buf, size_t len)
{
    struct tpm t;
    ESYS_TR nv = ESYS_TR_NONE;
    TPM2B_MAX_NV_BUFFER *data = NULL;
    int ret = -1;

    TPM_GUARD_BEGIN();
    if (tpm_open(&t) != 0)
        goto done;

    TSS2_RC rc = Esys_TR_FromTPMPublic(t.esys, handle,
                                       ESYS_TR_NONE, ESYS_TR_NONE, ESYS_TR_NONE, &nv);
    if (rc != TSS2_RC_SUCCESS) {
        printf("[!] NV 0x%08x: 0x%08x %s\n", handle, rc, rc_str(rc));
        goto done;
    }
    rc = Esys_NV_Read(t.esys, t.owner, nv,
                      ESYS_TR_PASSWORD, ESYS_TR_NONE, ESYS_TR_NONE,
                      (UINT16)len, 0, &data);
    if (rc != TSS2_RC_SUCCESS || !data) {
        printf("[!] TPM read of 0x%08x failed: 0x%08x %s\n", handle, rc, rc_str(rc));
        goto done;
    }
    if (data->size < len) {
        printf("[!] short NV read (%u < %zu)\n", data->size, len);
        goto done;
    }
    memcpy(buf, data->buffer, len);
    ret = 0;

done:
    TPM_GUARD_END();
    free(data);
    tpm_close(&t);
    return ret;
}

/* Read the current policy digest out of a fresh session, for display. */
static int tpm_policy_digest(char *out_hex, size_t out_len)
{
    struct tpm t;
    ESYS_TR sess = ESYS_TR_NONE;
    TPM2B_DIGEST *digest = NULL;
    int ret = -1;

    memset(&t, 0, sizeof(t));
    TPM_GUARD_BEGIN();
    if (tpm_open(&t) != 0)
        goto done;

    ESYS_TR nv = ESYS_TR_NONE;
    TSS2_RC rc = Esys_TR_FromTPMPublic(t.esys, POLICY_NV,
                                       ESYS_TR_NONE, ESYS_TR_NONE, ESYS_TR_NONE, &nv);
    if (rc != TSS2_RC_SUCCESS)
        goto done;

    TPM2B_NONCE nonce = { 0 };
    make_nonce(&nonce);
    TPMT_SYM_DEF sym = { 0 };
    sym.algorithm = TPM2_ALG_NULL;
    rc = Esys_StartAuthSession(t.esys, ESYS_TR_NONE, ESYS_TR_NONE,
                               ESYS_TR_NONE, ESYS_TR_NONE, ESYS_TR_NONE,
                               &nonce, TPM2_SE_POLICY, &sym, TPM2_ALG_SHA256, &sess);
    if (rc != TSS2_RC_SUCCESS) {
        printf("[!] StartAuthSession failed: 0x%08x %s\n", rc, rc_str(rc));
        goto done;
    }

    TPM2B_OPERAND operand = { 0 };
    operand.size = sizeof(POLICY_MAGIC);
    memcpy(operand.buffer, POLICY_MAGIC, sizeof(POLICY_MAGIC));
    rc = Esys_PolicyNV(t.esys, nv, nv, sess,
                       ESYS_TR_PASSWORD, ESYS_TR_NONE, ESYS_TR_NONE,
                       &operand, POLICY_OFFSET, TPM2_EO_EQ);
    if (rc != TSS2_RC_SUCCESS) {
        if (is_policy_rc(rc))
            printf("[!] PolicyNV: comparison is false\n");
        else
            printf("[!] PolicyNV failed: 0x%08x %s\n", rc, rc_str(rc));
        goto done;
    }

    rc = Esys_PolicyGetDigest(t.esys, sess, ESYS_TR_NONE, ESYS_TR_NONE, ESYS_TR_NONE, &digest);
    if (rc != TSS2_RC_SUCCESS || !digest) {
        printf("[!] PolicyGetDigest failed: 0x%08x %s\n", rc, rc_str(rc));
        goto done;
    }

    size_t n = 0;
    for (UINT16 i = 0; i < digest->size && n + 2 < out_len; i++)
        n += (size_t)snprintf(out_hex + n, out_len - n, "%02x", digest->buffer[i]);
    ret = 0;

done:
    TPM_GUARD_END();
    free(digest);
    if (t.esys && sess != ESYS_TR_NONE)
        Esys_FlushContext(t.esys, sess);
    tpm_close(&t);
    return ret;
}

/* Unseal the flag object, presenting the policy session as its authorization. */
static int tpm_unseal(uint8_t *out, size_t out_cap, size_t *out_len)
{
    struct tpm t;
    ESYS_TR sess = ESYS_TR_NONE;
    ESYS_TR sealed = ESYS_TR_NONE;
    TPM2B_SENSITIVE_DATA *data = NULL;
    int ret = -1;

    memset(&t, 0, sizeof(t));
    TPM_GUARD_BEGIN();
    if (tpm_open(&t) != 0)
        goto done;

    ESYS_TR nv = ESYS_TR_NONE;
    TSS2_RC rc = Esys_TR_FromTPMPublic(t.esys, POLICY_NV,
                               ESYS_TR_NONE, ESYS_TR_NONE, ESYS_TR_NONE, &nv);
    if (rc != TSS2_RC_SUCCESS) {
        printf("[!] NV 0x%08x: 0x%08x %s\n", POLICY_NV, rc, rc_str(rc));
        goto done;
    }

    TPM2B_NONCE nonce = { 0 };
    make_nonce(&nonce);
    TPMT_SYM_DEF sym = { 0 };
    sym.algorithm = TPM2_ALG_NULL;
    rc = Esys_StartAuthSession(t.esys, ESYS_TR_NONE, ESYS_TR_NONE,
                               ESYS_TR_NONE, ESYS_TR_NONE, ESYS_TR_NONE,
                               &nonce, TPM2_SE_POLICY, &sym, TPM2_ALG_SHA256, &sess);
    if (rc != TSS2_RC_SUCCESS) {
        printf("[!] StartAuthSession failed: 0x%08x %s\n", rc, rc_str(rc));
        goto done;
    }

    TPM2B_OPERAND operand = { 0 };
    operand.size = sizeof(POLICY_MAGIC);
    memcpy(operand.buffer, POLICY_MAGIC, sizeof(POLICY_MAGIC));
    rc = Esys_PolicyNV(t.esys, nv, nv, sess,
                       ESYS_TR_PASSWORD, ESYS_TR_NONE, ESYS_TR_NONE,
                       &operand, POLICY_OFFSET, TPM2_EO_EQ);
    if (rc != TSS2_RC_SUCCESS) {
        if (is_policy_rc(rc))
            printf("[!] policy not satisfied: the TPM's POLICY_NV does not hold the required value\n");
        else
            printf("[!] PolicyNV failed: 0x%08x %s\n", rc, rc_str(rc));
        goto done;
    }

    rc = Esys_TR_FromTPMPublic(t.esys, SEALED_FLAG,
                               ESYS_TR_NONE, ESYS_TR_NONE, ESYS_TR_NONE, &sealed);
    if (rc != TSS2_RC_SUCCESS) {
        printf("[!] sealed object 0x%08x: 0x%08x %s\n", SEALED_FLAG, rc, rc_str(rc));
        goto done;
    }

    rc = Esys_Unseal(t.esys, sealed, sess, ESYS_TR_NONE, ESYS_TR_NONE, &data);
    if (rc != TSS2_RC_SUCCESS || !data) {
        printf("[!] unseal refused: 0x%08x %s\n", rc, rc_str(rc));
        goto done;
    }
    if (data->size > out_cap) {
        printf("[!] unsealed data too large\n");
        goto done;
    }
    memcpy(out, data->buffer, data->size);
    *out_len = data->size;
    ret = 0;

done:
    TPM_GUARD_END();
    free(data);
    if (t.esys && sess != ESYS_TR_NONE)
        Esys_FlushContext(t.esys, sess);
    tpm_close(&t);
    return ret;
}

/* ------------------------------------------------------------------ */
/* Cache writes                                                        */
/* ------------------------------------------------------------------ */

static uint8_t *cache_base(struct nv_cache *cache)
{
    return (uint8_t *)cache + offsetof(struct nv_cache, data);
}

static int cache_range_ok(int32_t offset, uint32_t length)
{
    if (length > CACHE_SIZE)
        return 0;
    if (offset < -(int32_t)CACHE_SIZE)
        return 0;

    /* the requested window has to end inside the buffer */
    return offset + length <= CACHE_SIZE;
}

/* ------------------------------------------------------------------ */
/* Menu                                                                */
/* ------------------------------------------------------------------ */

static void menu_status(void)
{
    printf(" cache    : handle 0x%08x  dirty %u  0x%x bytes\n",
           g_cache->nv_handle, g_cache->dirty, CACHE_SIZE);
    printf(" contents :\n");
    hexdump(g_cache->data, 64);
}

static void menu_write(void)
{
    char off_line[LINE_MAX_LEN], len_line[LINE_MAX_LEN], hex_line[LINE_MAX_LEN];
    char *end = NULL;

    /* Read all three answers before judging any of them: rejecting early
     * would leave the caller with an unread prompt and desync the session. */
    if (!read_line(" offset > ", off_line, sizeof(off_line)))
        return;
    if (!read_line(" length > ", len_line, sizeof(len_line)))
        return;
    if (!read_line(" hex    > ", hex_line, sizeof(hex_line)))
        return;

    errno = 0;
    long off = strtol(off_line, &end, 10);
    if (errno || end == off_line || *end || off < INT32_MIN || off > INT32_MAX) {
        printf("[!] offset must be a 32-bit signed integer\n");
        return;
    }

    errno = 0;
    unsigned long len = strtoul(len_line, &end, 10);
    if (errno || end == len_line || *end) {
        printf("[!] length must be a non-negative integer\n");
        return;
    }
    if (len > CACHE_SIZE) {
        printf("[!] length out of range (max %u)\n", CACHE_SIZE);
        return;
    }

    if (strlen(hex_line) != len * 2) {
        printf("[!] hex data must be exactly %lu characters\n", len * 2);
        return;
    }

    uint8_t tmp[CACHE_SIZE];
    if (len > 0 && hex_to_bytes(hex_line, tmp, (size_t)len) != 0) {
        printf("[!] hex data contains a non-hex character\n");
        return;
    }

    if (!cache_range_ok((int32_t)off, (uint32_t)len)) {
        printf("[!] access out of range\n");
        return;
    }

    memcpy(cache_base(g_cache) + off, tmp, (size_t)len);
    g_cache->dirty = 1;
    printf("[+] staged %lu byte(s) at offset %ld\n", len, off);
}

static void menu_sync(void)
{
    if (!g_cache->dirty) {
        printf("[!] nothing staged\n");
        return;
    }
    if (tpm_nv_write(g_cache->nv_handle, g_cache->data, CACHE_SIZE) != 0)
        return;
    g_cache->dirty = 0;
    printf("[+] committed 0x%x bytes to NV 0x%08x\n", CACHE_SIZE, g_cache->nv_handle);
}

static void menu_read_nv(void)
{
    char line[LINE_MAX_LEN];
    if (!read_line(" index (1=PUBLIC_NV 2=POLICY_NV) > ", line, sizeof(line)))
        return;

    uint32_t handle;
    if (line[0] == '1')
        handle = PUBLIC_NV;
    else if (line[0] == '2')
        handle = POLICY_NV;
    else {
        printf("[!] unknown index\n");
        return;
    }

    uint8_t buf[CACHE_SIZE];
    printf(" NV 0x%08x:\n", handle);
    if (tpm_nv_read(handle, buf, CACHE_SIZE) == 0)
        hexdump(buf, CACHE_SIZE);
}

static void menu_policy_check(void)
{
    char digest[80] = { 0 };
    if (tpm_policy_digest(digest, sizeof(digest)) != 0) {
        printf("[!] policy session did not complete\n");
        return;
    }
    printf("[+] PolicyNV(POLICY_NV[0..8) == %02x%02x%02x%02x%02x%02x%02x%02x) ok\n",
           POLICY_MAGIC[0], POLICY_MAGIC[1], POLICY_MAGIC[2], POLICY_MAGIC[3],
           POLICY_MAGIC[4], POLICY_MAGIC[5], POLICY_MAGIC[6], POLICY_MAGIC[7]);
    printf("    session digest %s\n", digest);
}

static void menu_unseal(void)
{
    uint8_t data[256];
    size_t len = 0;

    if (tpm_unseal(data, sizeof(data), &len) != 0) {
        printf("[!] no flag for you\n");
        return;
    }
    printf("[+] flag: ");
    fwrite(data, 1, len, stdout);
    if (len == 0 || data[len - 1] != '\n')
        printf("\n");
}

static void print_menu(void)
{
    printf(
        " 1) status          cache handle, dirty flag and contents\n"
        " 2) write cache     stage bytes at a signed offset\n"
        " 3) sync to NV      commit the cache to its NV index\n"
        " 4) read NV index   read PUBLIC_NV or POLICY_NV back from the TPM\n"
        " 5) policy check    run TPM2_PolicyNV and report the session digest\n"
        " 6) unseal          unseal the flag object with that policy session\n"
        " 7) help\n"
        " 8) quit\n");
}

static void menu_help(void)
{
    printf(
        " NVault keeps a local cache of a TPM NV index.  Writes to the cache are\n"
        " staged in memory and only reach the TPM when you sync.  The service\n"
        " holds the TPM owner authorization, so it - and only it - can write NV.\n"
        "\n");
    print_menu();
}

static void banner(void)
{
    printf(
        "==========================================\n"
        "        N V a u l t   T P M   N V\n"
        "==========================================\n");
    menu_status();
    printf("------------------------------------------\n");
    print_menu();
    printf("------------------------------------------\n");
}

int main(void)
{
    const char *env;

    setvbuf(stdin, NULL, _IONBF, 0);
    setvbuf(stdout, NULL, _IONBF, 0);
    setenv("TSS2_LOG", "all+none", 0);
    signal(SIGPIPE, SIG_IGN);
    signal(SIGALRM, on_alarm);

    if ((env = getenv("NV_TPM_TCTI")) != NULL)
        g_tcti = env;
    if ((env = getenv("NV_OWNER_AUTH_FILE")) != NULL)
        g_auth_path = env;

    if (read_owner_auth() != 0)
        return 1;

    /* seed the cache from the public index, as a real front end would */
    g_cache->nv_handle = PUBLIC_NV;
    g_cache->dirty = 0;
    if (tpm_nv_read(PUBLIC_NV, g_cache->data, CACHE_SIZE) != 0)
        memset(g_cache->data, 0, CACHE_SIZE);

    banner();

    for (;;) {
        char line[LINE_MAX_LEN];
        if (!read_line("> ", line, sizeof(line)))
            break;
        if (line[0] == '\0')
            continue;

        switch (line[0]) {
        case '1': menu_status();       break;
        case '2': menu_write();        break;
        case '3': menu_sync();         break;
        case '4': menu_read_nv();      break;
        case '5': menu_policy_check(); break;
        case '6': menu_unseal();       break;
        case '7': menu_help();         break;
        case '8':
        case 'q':
        case 'Q':
            printf("bye\n");
            return 0;
        default:
            printf("[!] unknown option\n");
            break;
        }
    }
    return 0;
}
