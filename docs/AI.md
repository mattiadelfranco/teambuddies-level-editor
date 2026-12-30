# Create with AI

On the page it is **With AI** in the **Generate** section. **Random**, beside it, makes maps without any AI: see [LEVELGEN.md](LEVELGEN.md#random-maps-in-the-editor).

An AI invents a map: the idea, the shape of the ground, where teams fight and over what. It writes a plan
([LEVELGEN.md](LEVELGEN.md)), `tools/levelgen/` draws it with the game's own pictures and says what is wrong, and the AI
looks at the result from above and corrects it until it is good. Two ways in, the same commands underneath.

| | In the editor | In an AI app |
|---|---|---|
| Who | anyone with a Claude API key (paid to Anthropic, by use) | anyone with Claude, ChatGPT, Grok Build, Antigravity, GitHub Copilot, LM Studio or another app that takes local MCP servers |
| Where | the **AI** section, a box beside the map | the app's own chat |
| Code | `tb_aichat.py` | `tb_mcp.py`, set up by `tb_aiconnect.py` |

`tb_ai.py` has the commands (`start_level`, `draw_level`, `change_level`, `look_closer`, `read_level`, `save_level`), what
the AI is told, and the maps it tried go to the shelf (`tb_shelf.py`: `DATA/ai-maps/`, the last 60, the random ones too). `tb_aidesk.py` is the part in the
open editor: with `tb_mapdesk.py` it puts a finished map in place of the one being edited, keeps the one before (Bring back the map
before), and refuses while the page has changes that are not saved.

## What to put on the map

The ticks (turrets to climb on, automatic turrets, vehicles, launch pads, power-ups, items on the ground, 3 × 3 pads) are kept in
`DATA/ai-specials.json`. The AI is asked for the ticked ones and to leave out the others unless the player's words ask for
them. A random map has ticks of its own. What the PC port must be able to do:

- automatic turrets belong to the team of the nearest base. The game leaves team 1's base out of that, so before PROTO 32
  one beside it is another team's and fires at the player;
- vehicles by name and named items need the PC port that places them (PROTO 32); an older one shows a baby tank;
- 3 × 3 pads need the European disc and a PC port that knows `pad_size`; their tick is off until the player sets it;
- the crates' own tank, turrets to climb on, launch pads and power-ups work from 0.15.0.

"Map size" is kept beside the ticks (`"size"`: 64, 96 or 120 tiles a side). It is the player's choice, not the AI's: the
commands write it into every plan, tell the AI how big the map is and how to fill it (more places of the same measures,
never larger ones: districts of about 30 tiles, a crate zone in each, vehicles and launch pads for the long ways), and
list the empty stretches of a drawing. A map that is changed keeps its size.
Up to 12 teams (Death Match and Domination; 4 in Capture and Bomb Ball) are asked for in words: for more than 8 the AI is told
to have the player pick a larger size first. A map bigger
than 64 x 64 plays only in a PC port that knows bigger maps (PROTO 34).

"Graphics" (`"graphics"`: `"sd"` or `"hd"`) is the player's choice too: it goes into the map's manifest
(docs/TBMAP_FORMAT.md) and changes nothing of what the AI draws. A map that is changed keeps its own.

## Where things go

- The API key: `DATA/ai-key.json`, readable by the user alone. It goes to `api.anthropic.com` and nowhere else; the page
  only gets its last four letters.
- What the player writes and pictures of maps, drawn with the game's own art, go to Anthropic (or to the maker of the AI app
  used). The editor says so.
- The open editor's address and a key made at each start: `DATA/ai-editor.json`, readable by the user alone. With it
  `tb_mcp.py` may ask two things, which map is open and to take a map; a web page can't use it.
- `tb_aiconnect.py` changes one entry, `team-buddies`, of the settings of the app the player picks, and keeps the file as it
  was beside it: Claude's `claude_desktop_config.json`, `~/.codex/config.toml` (ChatGPT's desktop app and Codex),
  `~/.cursor/mcp.json` (Grok Build, once Cursor), `~/.gemini/config/mcp_config.json` (Antigravity),
  `~/.copilot/mcp-config.json` (VS Code and the Copilot CLI), `~/.lmstudio/mcp.json`. The apps move these: check them when
  one stops finding the editor.

An app has one entry, for one editor, and a computer may have two (two versions of the game side by side), so the page compares the
app's entry with its own (`command`, script, `--data`, `--maps`). Another one is named with its version and its game's folder, and is
replaced only when the player presses the button. An app takes up a new entry, or an updated editor, only when it is opened again:
`--app` in the entry says which app it is, `tb_mcp.py` writes the version it started in `DATA/ai-apps/<app>.json`, and the page asks for
the app to be opened again until that is its own. A `tb_mcp.py` whose editor was updated meanwhile refuses `start_level`, and the AI
is told to say which editor it works with.

If the model declines a request, the API may answer with another Claude model (`fallbacks`). Prices in `tb_aichat.py` are
those of December 2026: the amount shown is worked out from each answer's token counts.

## Trying it without a key

`TB_AI_URL=http://127.0.0.1:<port>/` sends the box's requests to a server of yours (`tools/tests/test_ai.py` has one).
`python3 tools/tb_mcp.py` speaks MCP on standard input and output, one JSON message a line.
