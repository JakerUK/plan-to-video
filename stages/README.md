# One video, one stage per chat
These guides are served one at a time by the MCP server (`mcp.mjs`, tool `guide`). Each stage reads the file the one
before wrote and writes one small file in the video folder, so it can start in a fresh chat.

idea → `brief.md` · script → `script.md` · storyboard → `plan.json`, approved by them · shots → `shots.md` ·
cut → `transcript.cuts.json` · finish → `final.mp4` · tweak.

The kind of video is a recipe (`recipes/`). A person's look and voice are theirs: the `style` tool, on their computer.
`study.md` is for learning from a video they like. `graphics.md` is the menu of animated graphics, read only when one is needed.
