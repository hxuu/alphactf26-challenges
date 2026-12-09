# Local NVault replica.
#
# Gives you your own instance of the challenge binary with its own private TPM,
# so you can poke it as much as you like before touching the remote.  Nothing
# here is shared with the real deployment.
FROM debian:bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
        swtpm \
        tpm2-tools \
        socat \
        bash \
        coreutils \
        util-linux \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system nvault \
 && useradd --system --gid nvault --no-create-home --shell /usr/sbin/nologin nvault

COPY nvault                /usr/local/bin/nvault
COPY local/entrypoint.sh   /usr/local/bin/entrypoint.sh
COPY local/provision.sh    /usr/local/bin/provision.sh
RUN chmod 0755 /usr/local/bin/nvault /usr/local/bin/entrypoint.sh /usr/local/bin/provision.sh \
 && install -d -m 0700 /var/lib/nvault/tpm

ENV NV_STATE_ROOT=/var/lib/nvault \
    NV_TPM_PORT=2321 \
    NV_TPM_CTRL_PORT=2322 \
    NV_PORT=31337

EXPOSE 31337
HEALTHCHECK --interval=5s --timeout=3s --start-period=25s --retries=18 \
    CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/31337; head -c 64 <&3 >/dev/null' || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
