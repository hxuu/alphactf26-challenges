#!/bin/sh
# Builds wiretap_oob_mm_i386.so inside a 32-bit (i386) container. Used by the Dockerfile.
set -e
REHLDS_TAG=${REHLDS_TAG:-3.15.0.896}
METAMOD_TAG=${METAMOD_TAG:-1.3.0.149}
git -c advice.detachedHead=false clone -q --depth 1 -b "$METAMOD_TAG" https://github.com/rehlds/Metamod-R.git /tmp/mm
git -c advice.detachedHead=false clone -q --depth 1 -b "$REHLDS_TAG" https://github.com/rehlds/ReHLDS.git /tmp/rehlds
INC=/tmp/mm/metamod/extra/example/include
# ReHLDS API headers come first: they must match the engine release, not Metamod's bundled copies
g++ -O2 -fPIC -shared -std=gnu++11 -fno-stack-protector -Dlinux -D__linux__ -D__USE_GNU -DNDEBUG -Wno-unused-result -include stdio.h -include string.h \
    -I/tmp/rehlds/rehlds/public/rehlds -I$INC/hlsdk/common -I$INC/hlsdk/dlls -I$INC/hlsdk/engine -I$INC/hlsdk/game_shared \
    -I$INC/hlsdk/pm_shared -I$INC/hlsdk/public -I$INC/metamod \
    "$(dirname "$0")/wiretap_oob.cpp" $INC/hlsdk/public/interface.cpp -ldl \
    -o "${1:-wiretap_oob_mm_i386.so}"
strip -x "${1:-wiretap_oob_mm_i386.so}"
echo "built ${1:-wiretap_oob_mm_i386.so}"
