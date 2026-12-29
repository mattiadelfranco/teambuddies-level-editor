# The HD look (BETA)

A map made for HD looks in the editor as it does in the game, because the game's own code draws it. These files, in `web/js/` but for one:

- `hd.wasm`, the ground: `game/hd/ground/hd_land.cpp` of team-buddies-online, with its colours and what its tiles show from `shared/ground/`.
- `hdmodels.wasm`, the things and the pads: in `game/hd/`, `models/hd_arms.cpp`, `models/thing_drawings.cpp`, `models/pad_pictures.cpp`,
  `buddies/hd_buddy.cpp`; and `game/data/disc_pictures.cpp`, which reads a picture's file.
- `hdsimpler.wasm`: `game/hd/models/hd_simpler.cpp`, which makes simpler versions of a level's own HD models for when they are seen small.
- `hd_arms.dat`, the game repository's `hd/hd_arms.dat` and `hd/shapes_*.dat` in one file: our own drawings of bases, turrets, weapons and barrels, and by
  which of the game's models each is known (a number made from it, nothing of the model itself).
- `tools/wide_pads.bin`, the pictures of a pad for 3 x 3 crates as the game knows them: the game's `shared/ground/tile_drawing`, written by `wide_pads.cpp`.
- `teamcolours.js`, the teams' colours: the game's `shared/team_colours.h`, written by `colours.cpp`. The whole editor takes them from there.

They hold nothing from the game's disc: the pictures and the shapes are made in the browser from the player's own. The same files
run on Windows, macOS and Linux.

Without a disc there are only measures of the models, and of the ground's pictures small drawings of ours (`tools/tb_drawn.py`): the painters
know which ones they stand for and draw the same as from the disc's. Such a map has no other look (`onlyHd`).

- Built from team-buddies-online, pull request 626, commit `59d50de`, `hd_arms.dat` with them. The game's files are taken unchanged. From the same
  commit are `tools/hd_arms.py`, which reads and writes such drawings, and the tools that read a 3D model from a file
  (`tools/hd_arm_obj.py`, `hd_textured_obj.py`, `hd_model_files.py`, `hd_scene_model.py`).
- To build them again: `sh tools/hd/build.sh <the game's repository>`, then change the commit above. It takes the game's files as they are from 59d50de on.
- `tiles.cpp` gives the game's drawing the ground's picture as the page hands it over: the game's own `hd_tiles.cpp` has it from a battle.
- `painter.cpp` is what the page calls for the ground (`web/js/hdwork.js`; `web/js/hdground.js` says how the pictures are used).
- `models.cpp` and `buddies.cpp` are what it calls for things and pads (`web/js/hdmodelwork.js`,
  `web/js/hdmodels.js`): a model of the disc goes in, triangles and pictures come out.
- `simpler.cpp` is what it calls for simpler versions of a model (`web/js/simplerwork.js`, `web/js/simpler.js`). The level's own models
  are read and drawn by the page itself (`web/js/ownmodels.js`), as `game/hd/models/hd_textured.cpp` does it in the game.
- `shim/thread` and `shim/future` stand in for the threads the browser build has not got.
