# de_wiretap - AlphaCTF CS 1.6 network forensics challenge
# ReHLDS 3.15 + Metamod-R 1.3 + AMX Mod X 1.10 on top of the official HLDS (Steam app 90, cstrike)
# --- Stage 1: build the out-of-band leak Metamod plugin (32-bit, like the engine) ---
FROM i386/debian:bookworm-slim AS mmplugin
RUN apt-get update && apt-get install -y --no-install-recommends g++ git ca-certificates && rm -rf /var/lib/apt/lists/*
COPY mmplugin/ /src/
RUN /src/build.sh /src/wiretap_oob_mm_i386.so

# --- Stage 2: the game server ---
FROM debian:bookworm-slim

ARG REHLDS_VER=3.15.0.896
ARG METAMOD_VER=1.3.0.149
ARG AMXX_BUILD=amxmodx-1.10.0-git5490
ARG REUNION_VER=0.2.0.34
ARG REGAMEDLL_VER=5.30.0.814

RUN dpkg --add-architecture i386 && apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates curl unzip lib32gcc-s1 lib32stdc++6 libc6:i386 && \
    rm -rf /var/lib/apt/lists/* && \
    useradd -m -u 1000 hlds

USER hlds
WORKDIR /home/hlds

# --- Official HLDS + cstrike, steam_legacy branch (required by ReHLDS; app 90 often needs several attempts) ---
RUN mkdir steamcmd && curl -sSL https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz | tar -xz -C steamcmd && \
    for i in 1 2 3 4 5; do \
      ./steamcmd/steamcmd.sh +force_install_dir /home/hlds/hlds +login anonymous \
        +app_set_config 90 mod cstrike +app_update 90 -beta steam_legacy validate +quit; \
      [ -f hlds/cstrike/maps/de_dust2.bsp ] && [ -f hlds/hlds_linux ] && break; \
    done && \
    test -f hlds/cstrike/maps/de_dust2.bsp && \
    mkdir -p .steam/sdk32 && cp steamcmd/linux32/steamclient.so .steam/sdk32/

# --- ReHLDS engine (replaces the original engine binaries) ---
RUN curl -sSL -o /tmp/rehlds.zip https://github.com/rehlds/ReHLDS/releases/download/${REHLDS_VER}/rehlds-bin-${REHLDS_VER}.zip && \
    unzip -q /tmp/rehlds.zip -d /tmp/rehlds && cp -r /tmp/rehlds/bin/linux32/* hlds/ && rm -rf /tmp/rehlds*

# --- Metamod-R ---
RUN curl -sSL -o /tmp/mm.zip https://github.com/rehlds/Metamod-R/releases/download/${METAMOD_VER}/metamod-bin-${METAMOD_VER}.zip && \
    unzip -q /tmp/mm.zip -d /tmp/mm && mkdir -p hlds/cstrike/addons/metamod && \
    cp /tmp/mm/addons/metamod/metamod_i386.so hlds/cstrike/addons/metamod/ && rm -rf /tmp/mm* && \
    sed -i 's|^gamedll_linux.*|gamedll_linux "addons/metamod/metamod_i386.so"|' hlds/cstrike/liblist.gam && \
    printf 'linux addons/reunion/reunion_mm_i386.so\nlinux addons/wiretap/wiretap_oob_mm_i386.so\nlinux addons/amxmodx/dlls/amxmodx_mm_i386.so\n' > hlds/cstrike/addons/metamod/plugins.ini

# --- ReGameDLL: game logic with built-in deathmatch options (infinite round, respawn, buy anywhere) ---
RUN curl -sSL -o /tmp/regame.zip https://github.com/rehlds/ReGameDLL_CS/releases/download/${REGAMEDLL_VER}/regamedll-bin-${REGAMEDLL_VER}.zip && \
    unzip -q /tmp/regame.zip -d /tmp/regame && cp -r /tmp/regame/bin/linux32/cstrike/* hlds/cstrike/ && rm -rf /tmp/regame*

# --- ReUnion: lets non-Steam (protocol 47/48) clients join a ReHLDS server ---
RUN curl -sSL -o /tmp/reunion.zip https://github.com/rehlds/ReUnion/releases/download/${REUNION_VER}/reunion-${REUNION_VER}.zip && \
    unzip -q /tmp/reunion.zip -d /tmp/reunion && mkdir -p hlds/cstrike/addons/reunion && \
    cp /tmp/reunion/addons/reunion/reunion_mm_i386.so hlds/cstrike/addons/reunion/ && rm -rf /tmp/reunion*

# --- AMX Mod X ---
RUN for p in base cstrike; do \
      curl -sSL https://www.amxmodx.org/amxxdrop/1.10/${AMXX_BUILD}-$p-linux.tar.gz | tar -xz -C hlds/cstrike; \
    done

# --- Challenge: out-of-band part 1 leak (Metamod), AMXX plugin (parts 2 & 3), resources and config ---
COPY --from=mmplugin --chown=hlds /src/wiretap_oob_mm_i386.so hlds/cstrike/addons/wiretap/
COPY --chown=hlds plugin/wiretap.sma plugin/dm_guns.sma hlds/cstrike/addons/amxmodx/scripting/
RUN cd hlds/cstrike/addons/amxmodx/scripting && ./amxxpc wiretap.sma -o../plugins/wiretap.amxx && ./amxxpc dm_guns.sma -o../plugins/dm_guns.amxx && \
    rm wiretap.sma dm_guns.sma && \
    printf 'admin.amxx\nadmincmd.amxx\nwiretap.amxx\ndm_guns.amxx\n' > ../configs/plugins.ini
COPY --chown=hlds files/ hlds/cstrike/
COPY --chown=hlds config/server.cfg config/mapcycle.txt config/reunion.cfg hlds/cstrike/

WORKDIR /home/hlds/hlds
ENV LD_LIBRARY_PATH=/home/hlds/hlds
EXPOSE 27015/udp
ENTRYPOINT ["./hlds_linux", "-game", "cstrike", "-port", "27015", "+ip", "0.0.0.0"]
# NOTE: do not add -nomaster: with current steamclient.so the server then stops answering A2S queries (part 1)
CMD ["+maxplayers", "32", "+map", "de_dust2", "+sv_lan", "1"]
