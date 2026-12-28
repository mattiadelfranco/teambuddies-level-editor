# The HD look (BETA)

A map made for HD looks in the editor as it does in the game, because the game's own code draws it. Three files in `web/js/`:

- `hd.wasm`, the ground: `runtime/hd_land.cpp` of team-buddies-online.
- `hdmodels.wasm`, the things and the pads: `runtime/hd_model.cpp`, `hd_buddy.cpp` and `hd_sheets.h`.
- `hd_arms.dat`, a copy of the game repository's `hd/hd_arms.dat`: our own drawings of bases, turrets, weapons and barrels, and by
  which of the game's models each is known (a number made from it, nothing of the model itself).

They hold nothing from the game's disc: the pictures and the shapes are made in the browser from the player's own. The same files
run on Windows, macOS and Linux.

- Built from team-buddies-online, `main`, commit `24d0071`. The game's files are taken unchanged.
  `hd_arms.dat`, with `tools/hd_arms.py` and `tools/hd_arm_obj.py` that read and write such drawings, is from commit `17acb4f`, and `tools/hd_textured_obj.py` with them.
  In `hdmodels.wasm` the buddies are newer, from commit `5ed9bb1`: its `runtime/hd_buddy_shapes.inc`, and `rest_of()` of its
  `runtime/hd_buddy.cpp`. The rest of that commit's `runtime/` needs more than `shim/` has.
- To build them again: `sh tools/hd/build.sh <the game's repository>`, then change the commit above.
- `painter.cpp` is what the page calls for the ground (`web/js/hdwork.js`; `web/js/hdground.js` says how the pictures are used).
- `models.cpp`, `sheets.cpp` and `buddies.cpp` are what it calls for things and pads (`web/js/hdmodelwork.js`,
  `web/js/hdmodels.js`): a model of the disc goes in, triangles and pictures come out.
- `shim/thread` stands in for the threads the browser build has not got.

What the game does not redraw keeps its original look here too: animals, some of the special units, the stealth bomber, the
training target, the plaque, and the pads of 3 x 3 crates.
