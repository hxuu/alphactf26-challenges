# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# build stage: compile the broker and the locality shim against libtss2
# ---------------------------------------------------------------------------
FROM debian:bookworm-slim AS build

RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential libtss2-dev \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /src
COPY broker/ ./broker/
COPY gateway/ ./gateway/
RUN make -C broker && make -C gateway

# Export stage so the player handout binary is byte-identical to the deployed
# one:
#   docker build --target export-broker --output type=local,dest=dist .
FROM scratch AS export-broker
COPY --from=build /src/broker/nvault /nvault

# ---------------------------------------------------------------------------
# runtime: swtpm + provisioning tools + broker
# ---------------------------------------------------------------------------
FROM debian:bookworm-slim AS runtime

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
        swtpm \
        tpm2-tools \
        libtss2-esys-3.0.2-0 \
        libtss2-tctildr0 \
        libtss2-tcti-swtpm0 \
        libtss2-rc0 \
        socat \
        bash \
        coreutils \
        util-linux \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system nvault \
 && useradd --system --gid nvault --no-create-home --shell /usr/sbin/nologin nvault

COPY --from=build /src/broker/nvault   /usr/local/bin/nvault
COPY --from=build /src/gateway/tpmgw   /usr/local/bin/tpmgw
COPY provisioning/provision.sh    /usr/local/bin/provision.sh
COPY provisioning/entrypoint.sh   /usr/local/bin/entrypoint.sh
RUN chmod 0755 /usr/local/bin/nvault  /usr/local/bin/tpmgw \
               /usr/local/bin/provision.sh /usr/local/bin/entrypoint.sh

# The TPM lives inside the container.  State goes under /tmp, which the
# deployment backs with an emptyDir, so the image itself stays stateless and a
# fresh pod always provisions a fresh TPM.
ENV NV_STATE_ROOT=/tmp/nvault \
    NV_PORT=1337 \
    NV_TPM_PORT=2321 \
    NV_TPM_GW_PORT=2322 \
    NV_TPM_CTRL_PORT=2323

# Exactly one player-facing port.  socat forks /usr/local/bin/nvault per
# connection.  The TPM command channel (2321), the locality shim (2322) and the
# swtpm control channel (2323) all bind 127.0.0.1 and are never published.
EXPOSE 1337

HEALTHCHECK --interval=5s --timeout=3s --start-period=20s --retries=18 \
    CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/${PORT:-1337}; head -c 64 <&3 >/dev/null' || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
