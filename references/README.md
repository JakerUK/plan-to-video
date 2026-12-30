# Reference library

Tagged notes on videos worth learning from. The videos themselves are not here, only links and observations.

```sh
node refs.mjs search "fast educational talking head, dark"
node refs.mjs search "app launch" --category product-demo
node refs.mjs tags
```

Sorted by form (short is three minutes or less), then category (the folder), then `style` (`styles.json`: a style is named once three videos share it). Tags are the elements inside a video. Every entry has tags in every group, in the same order: length, orientation, voice, pace, purpose, topic, feel, colour, camera, graphics, transitions, sound, hook, structure. It also has measurements, notes, and what to borrow and avoid.

Search understands everyday words: "educational" finds `learning`, and "zoom" finds `push-in`. Those links live in `tags.json`.

## Proven or not

Views show reach, not craft. The MCP search marks a video as not proven until it has all four, checked by `lacking` in `library.mjs`:

1. **Outside proof:** `reach` of 3 times its channel's usual, or `picked`, a link to an editing award or a respected editor's praise. Ignore views that were probably paid for.
2. **Studied:** pace measured and sound listened to.
3. **Reasons with times:** `why`, two or more `[seconds, "what works here"]`. `replayed` holds YouTube's most replayed moments: a place to look, not proof. Sponsors and jokes spike too, and Shorts do not show it.
4. **A yes:** `approved`, the date a person said yes, or `trusted`, the date `fill.mjs` checked it alone.

Judge short and long videos separately.

## It fills itself

`fill.mjs` runs each night on GitHub (`.github/workflows/fill.yml`) with a Gemini key. It reads award lists, and Gemini watches the public YouTube link: nothing is downloaded. One model takes notes, a different one goes to each timed claim, and claims it cannot see are dropped. Fewer than three left, or no agreement about the sound, and the video stays out. A person answers yes or no to the first batch. It goes on alone only once its own judgement matches theirs (`ALONE` in `fill.mjs`, off for now). Cuts a minute are read from up to three one-minute stretches, so treat them as rough. Styles are learned one at a time: `groups.json` holds the group being built, and more videos and Shorts for it come only from the makers' own channel lists. `queue.json` is what is waiting, and why something was left out.

## Measuring a video

```sh
node measure.mjs video.mp4 --transcript t.json
node measure.mjs mine.mp4 --like references/library/<category>/<entry>.json
```

It uses ffmpeg to read length, shape, cuts and the pace curve, still pictures, loudness and the matching tags from a local file. The transcript is optional. Add `--json` for agents. `--like` lists how a video differs from a library entry, or from the saved `--json` output of another video.

Cut counts are approximate. Fades and other soft transitions are missed, while animated graphics, zooms on screenshots, scrolling and timelapses can count as cuts. In a hand-checked sample from two edited talking-head videos, about one detected cut in three was animation or movement. Look at frames before writing a claim from the number. The level of background under the voice is an estimate.

To add one, see [CONTRIBUTING.md](../CONTRIBUTING.md). Entries are shared under CC0. The videos belong to their creators, who have not endorsed this project.

## Ready-made visuals

[`blocks.json`](blocks.json) is a shortlist of 58 items from the 452 in the HyperFrames registry (0.10.68). Which suit which video is in [GENRES.md](../docs/GENRES.md). `genres`, `feel` and `orientation` use the tags above.

| Field | Meaning |
|---|---|
| `ours` | Our layout it `replaces` or `complements`. Empty if we have nothing like it. |
| `orientation` | `vertical` means the source sizes itself to its box. Nobody has rendered it that way yet. |
| `needs` | `data`, `images`, `footage` or a 3D `model` from you. `slots`: your content goes in as HTML. `source-edit`: the content or colours are changed in the file, not with variables. `web-font` and `network`: fetches a font or map data while rendering. `webgl`: draws with the GPU. |
| `judged` | `motion`: closely spaced frames of the preview, through the move. `frames`: six moments across the preview, so the easing is unchecked. `still`: one picture. `read`: description only. |

The registry is Apache-2.0. Keep its licence notes with any item you copy into a public project. Almost every item also loads GSAP from a CDN, under GSAP's own free licence.
