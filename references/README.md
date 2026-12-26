# Reference library

Tagged notes on videos worth learning from. The videos themselves are not here, only links and observations.

```sh
node refs.mjs search "fast educational talking head, dark"
node refs.mjs search "app launch" --category product-demo
node refs.mjs tags
```

Every entry sits in a folder named after its category and has tags in every group, in the same order: length, orientation, pace, purpose, topic, feel, colour, camera, graphics, transitions, sound, hook, structure. It also has measurements, notes, and what to borrow and avoid.

Search understands everyday words: "educational" finds `learning`, and "zoom" finds `push-in`. Those links live in `tags.json`.

## Measuring a video

```sh
node measure.mjs video.mp4 --transcript t.json
node measure.mjs mine.mp4 --like references/library/<category>/<entry>.json
```

It uses ffmpeg to read length, shape, cuts and the pace curve, still pictures, loudness and the matching tags from a local file. The transcript is optional. Add `--json` for agents. `--like` lists how a video differs from a library entry, or from the saved `--json` output of another video.

Cut counts are approximate. Fades and other soft transitions are missed, while animated graphics, zooms on screenshots, scrolling and timelapses can count as cuts. In a hand-checked sample from two edited talking-head videos, about one detected cut in three was animation or movement. Look at frames before writing a claim from the number. The level of background under the voice is an estimate.

To add one, see [CONTRIBUTING.md](../CONTRIBUTING.md). Entries are shared under CC0. The videos belong to their creators, who have not endorsed this project.
