#!/bin/sh
# Makes web/js/hd.wasm, the HD ground's painter, from the game's own source.
#   sh tools/hd/build.sh <the game's repository>      (team-buddies-online, its runtime/ folder with hd_land.cpp)
# Needs clang and lld with the WASI libraries (Debian, Ubuntu: clang lld wasi-libc libc++-18-dev-wasm32
# libc++abi-18-dev-wasm32 libclang-rt-18-dev-wasm32). The result is the same file on every system: it runs in the browser.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
RUNTIME=$(cd "$1/runtime" && pwd)
OUT=$HERE/../../web/js/hd.wasm
${CXX:-clang++} --target=wasm32-wasi -O2 -std=c++17 -fno-exceptions -fno-rtti -fwrapv -fno-strict-aliasing -ffp-contract=off \
  -I"$RUNTIME" -I"$HERE/shim" "$HERE/painter.cpp" "$RUNTIME/hd_neon.cpp" "$RUNTIME/hd_net.cpp" "$RUNTIME/hd_tone.cpp" \
  -mexec-model=reactor -Wl,--export-dynamic -Wl,--strip-all -Wl,-z,stack-size=1048576 -lwasi-emulated-process-clocks -o "$OUT"
ls -l "$OUT"
