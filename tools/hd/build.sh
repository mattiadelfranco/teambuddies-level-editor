#!/bin/sh
# Makes web/js/hd.wasm, the HD ground's painter, web/js/hdmodels.wasm, that of the things on it, and web/js/hdsimpler.wasm, which
# makes simpler versions of a level's own models, from the game's own source.
# Takes the teams' colours from the game's table of them too (web/js/teamcolours.js).
# Takes the drawings of the pads of 3 x 3 crates too, for the levels made without a disc (tools/wide_pads.bin).
# Joins the game's own drawings of bases, turrets, weapons and vehicles too (hd/hd_arms.dat, hd/shapes_*.dat).
#   sh tools/hd/build.sh <the game's repository>      (team-buddies-online from 7b01597 on)
# Needs clang and lld with the WASI libraries (Debian, Ubuntu: clang lld wasi-libc libc++-18-dev-wasm32
# libc++abi-18-dev-wasm32 libclang-rt-18-dev-wasm32). The results are the same files on every system: they run in the browser.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
GAME=$(cd "$1" && pwd)
HD=$GAME/game/hd
WEB=$HERE/../../web/js
make() { # <file> <source>...
  out=$1; shift
  ${CXX:-clang++} --target=wasm32-wasi -O2 -std=c++17 -fignore-exceptions -fno-rtti -fwrapv -fno-strict-aliasing -ffp-contract=off \
    -I"$GAME" -I"$GAME/game/recompiled" -I"$HERE/shim" "$@" \
    -mexec-model=reactor -Wl,--export-dynamic -Wl,--strip-all -Wl,-z,stack-size=1048576 -lwasi-emulated-process-clocks -o "$WEB/$out"
  ls -l "$WEB/$out"
}
make hd.wasm "$HERE/painter.cpp" "$HERE/tiles.cpp" "$HD/ground/hd_neon.cpp" "$HD/ground/hd_net.cpp" "$HD/models/hd_tone.cpp" "$GAME"/shared/ground/*.cpp
make hdmodels.wasm "$HERE/models.cpp" "$HERE/tiles.cpp" "$HERE/buddies.cpp" "$GAME/game/data/disc_pictures.cpp" "$HD/models/hd_canvas.cpp" "$HD/models/thing_drawings.cpp" "$HD/models/pad_pictures.cpp" "$HD/models/hd_kept.cpp" "$HD/models/hd_tone.cpp" "$GAME"/shared/ground/*.cpp
make hdsimpler.wasm "$HERE/simpler.cpp" "$HD/models/hd_simpler.cpp"
PROGRAMS=$(mktemp -d)                                    # for this computer
${CXX:-clang++} -std=c++17 -I"$GAME" "$HERE/colours.cpp" -o "$PROGRAMS/colours"
"$PROGRAMS/colours" > "$WEB/teamcolours.js"
${CXX:-clang++} -std=c++17 -I"$GAME" "$HERE/wide_pads.cpp" "$GAME"/shared/ground/*.cpp -o "$PROGRAMS/wide_pads"
"$PROGRAMS/wide_pads" > "$HERE/../wide_pads.bin"
rm -r "$PROGRAMS"
python3 "$HERE/join_drawings.py" "$GAME/hd" "$WEB/hd_arms.dat"
