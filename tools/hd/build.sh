#!/bin/sh
# Makes web/js/hd.wasm, the HD ground's painter, web/js/hdmodels.wasm, that of the things on it, and web/js/hdsimpler.wasm, which
# makes simpler versions of a level's own models, from the game's own source.
# Joins the game's own drawings of bases, turrets, weapons and vehicles too (hd/hd_arms.dat, hd/shapes_*.dat).
#   sh tools/hd/build.sh <the game's repository>      (team-buddies-online, its runtime/ folder with hd_land.cpp)
# Needs clang and lld with the WASI libraries (Debian, Ubuntu: clang lld wasi-libc libc++-18-dev-wasm32
# libc++abi-18-dev-wasm32 libclang-rt-18-dev-wasm32). The results are the same files on every system: they run in the browser.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
RUNTIME=$(cd "$1/runtime" && pwd)
WEB=$HERE/../../web/js
make() { # <file> <source>...
  out=$1; shift
  ${CXX:-clang++} --target=wasm32-wasi -O2 -std=c++17 -fno-exceptions -fno-rtti -fwrapv -fno-strict-aliasing -ffp-contract=off \
    -I"$RUNTIME" -I"$HERE/shim" "$@" \
    -mexec-model=reactor -Wl,--export-dynamic -Wl,--strip-all -Wl,-z,stack-size=1048576 -lwasi-emulated-process-clocks -o "$WEB/$out"
  ls -l "$WEB/$out"
}
make hd.wasm "$HERE/painter.cpp" "$RUNTIME/hd_neon.cpp" "$RUNTIME/hd_net.cpp" "$RUNTIME/hd_tone.cpp" "$RUNTIME/hd_pad_cells.cpp"
make hdmodels.wasm "$HERE/models.cpp" "$HERE/sheets.cpp" "$HERE/buddies.cpp" "$RUNTIME/hd_kept.cpp" "$RUNTIME/hd_tone.cpp" "$RUNTIME/hd_pad_cells.cpp"
make hdsimpler.wasm "$HERE/simpler.cpp" "$RUNTIME/hd_simpler.cpp"
python3 "$HERE/join_drawings.py" "$1/hd" "$WEB/hd_arms.dat"
