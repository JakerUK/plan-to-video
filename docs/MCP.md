# How the MCP server fits together
For whoever works on it next. `mcp.mjs` is the way in; everything else is a small script it calls.

```
their AI  ->  mcp.mjs  ->  transcribe.py   words and where a voice is heard (Whisper, on this computer)
                           cut.mjs         proposes cuts, never makes them
                           graphics.mjs    kind + words -> animated clip in their style (HyperFrames)
                           draft.mjs       cut list -> video, one cached file per kept part (FFmpeg)
                           frames.mjs      contact sheet, so the AI sees its work
                           plan.mjs        the plan: checks it against references/guardrails.json, draws storyboard.html, locks the edit
                           study.mjs       measures a video they like, keeps what was learned as a style
                           beats.py        does it cut to the music (librosa)
                           listen.mjs      finds sound effects between the words
                           feedback.mjs    checks every render, notes what the person changes
                           taste.mjs       weights: what they like, for each kind of video, and the order things are offered in
                           studio.mjs      the window beside the chat (studio.html): plays the render, shows its layers, takes notes
                           kits.mjs        their own styles with real templates: hands over the guide, runs the kit's scripts, shows its pictures
                           library.mjs     searches styles and notes, returns four at most: theirs first, unproven ones marked
~/.plan-to-video/          style.json, voice.md, fonts/, music/, overlays/, library/, styles/<id>/ (style.json, kit/, preview.mp4, poster.jpg), weights.json: theirs, never in the repository
<video folder>/transcript.cuts.json        the whole edit: cuts, shots, graphics, text, sfx, music, shape
```

## Decisions
- **The model writes words and moments, code does design.** A graphic is about 40 tokens. Hand-written HTML is thousands.
- **Times are in the original recording**, so changing a cut moves nothing. A time can be the words said there.
- **B-roll and graphics run in finished-video time**: a cut in the voice does not make the picture jump.
- **No yes, no edit.** `edit` and `render` refuse until the plan is approved; a changed plan needs a new yes. Videos drafted
  before plans existed carry on. Their own `limits` in style.json beat the category's, which beat everyone's.
- **Draw once.** Graphics are cached by content; the ones that changed share one browser render. When a graphic stops
  moving, the rest is a loop, so a long hold costs nothing.
- **Nothing waits past 45 seconds.** Long tools answer STILL WORKING and carry on; the same call picks the result up.
- **The window only takes notes.** They wait in `<video folder>/notes.json` for whichever AI calls `notes`; every other tool
  mentions them too. It listens on 127.0.0.1 behind a secret address, and closes with the chat. No app can be woken by MCP
  alone, so `notes` with `wait` is how a note arrives by itself.
- **No AI service of its own.** The person's AI subscription is the only model. No keys.
- Taste belongs in `style.json` (`animation`, `background`, `screen`, `music`, `rules`), not in code.

## Style keys the server reads
`colors`, `font`, `captionFont`, `graphicFont`, `weight`, `radius`, `animation` light|medium|heavy (light only fades),
`background` plain|dots, `screen` full|window (how recordings are shown), `grade`, `music` {file, lufs, credit}, `overlay` (grain or dirt on the animations only, never on footage, subtitles or words over a video: `grain`, or a folder of see-through pictures in `<home>/overlays/`), `rules`, `limits` (any key from references/guardrails.json, such as {"hold": 20}),
`amount` little|right|lot, or by part, such as {"zooms": "lot"} (right is the default; a video's mix.json wins).

## Checking it
`npm test` is quick and needs no video. `npm run smoke` runs the server on a made-up ten second clip and leaves two pictures.

## Not done yet
- Sound effects under words or over drums are not found; the study says so instead of guessing.
- `docs/`, `build.mjs` and the `make-video` skill are the older route with cutouts and 3D; product demos still live there.
- Demo and launch films through the MCP: a moving camera on a screen recording, music-led timing.
- The studio window: turning a layer on and off (the render is one flat picture), styles, likes and dislikes.
- Judging delivery. Only repeated words are found; which take is better is the person's call.
- YouTube retention as a signal. Real token and time figures for a whole video.
- Before publishing: remove `examples/flat-youtube/`, which holds one person's video.
