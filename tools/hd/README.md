# The HD ground (BETA)

`web/js/hd.wasm` is the game's own HD ground painter (`runtime/hd_land.cpp` of team-buddies-online, unchanged), so that a
map looks in the editor as it does in the game. It is program code only: the pictures are painted in the browser from the
player's own disc. The same file runs on Windows, macOS and Linux.

- Built from team-buddies-online, branch `hd-tutto`, commit `6db640169b57a4f64c231ea3299b7368f68616fd`.
- To build it again: `sh tools/hd/build.sh <the game's repository>`, then change the commit above.
- `painter.cpp` is what the page calls (`web/js/hdwork.js`), `shim/thread` stands in for the threads the browser build has
  not got. `web/js/hdground.js` says how the pictures are used.
