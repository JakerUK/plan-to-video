# B-roll

`node broll.mjs plan.json` lists every picture the plan still needs, how long it runs, and how to get it. Real footage beats animation when it can show the thing itself.

| `how` | Use for | What happens |
|---|---|---|
| `make` | Ideas, numbers, maps, comparisons | An animation is rendered to a clip |
| `record` | Software, websites, anything on a screen | The user's screen is recorded |
| `ask` | People, places, objects, their own work | The user gets a request with the exact length |

## Make
Name a ready-made block and its values:

```json
"broll": { "need": "Hours saved, as bars", "block": "chart-story", "vars": { "data": "4, 9, 22", "labels": "Before, Week 1, Week 4" }, "start": 4, "end": 9, "file": null }
```

`node broll.mjs make plan.json` downloads each block, fills it in and renders it. Blocks and their cautions are in `references/blocks.json`; the values a block takes are at the top of its file. Blocks marked `source-edit` need their file in `broll/<scene>/` edited, then `node broll.mjs make <scene>`. Most blocks take the film's colours and font by themselves, so leave out any `accent` value. Replace all sample data: a block's own figures are not true. Look at a frame before using it. In a tall plan the block is rendered at the size of the space it fills; only blocks tagged `vertical` are expected to adapt.

For something no block does, write `broll/<name>/index.html` as a HyperFrames page and run the same command with its name.

## Record
`node broll.mjs record app-open 6` counts down from five, then records the main screen without sound. On Windows, `--window "Title"` records one window only. On a Mac, allow screen recording for your terminal first. Move slowly, do one thing, and rest the mouse for a second at both ends.

## Ask
Say what to film, how long, which way up, and one line on why it helps. If they cannot, use the next best thing in the "order of choice" in [QUALITY.md](QUALITY.md).
