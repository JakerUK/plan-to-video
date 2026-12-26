# plan.json

Complete examples, one per format and one tall, are in [`examples/`](../examples). Times are seconds from the start of the video.

## Top level

| Field | Default | Meaning |
|---|---|---|
| `duration` | required | Length of the edit. The last scene must end here. |
| `scenes` | required | In order, with no gaps or overlaps. |
| `format` | `talking-head` | `talking-head`, `faceless` or `demo`. |
| `shape` | `wide` | `wide` is 1920x1080. `tall` is 1080x1920. See [Tall videos](#tall-videos). |
| `style` | `calm-dark` | A file in `styles/`, or a path to your own. |
| `source` | `clip.mp4` for talking head | The recording. For the other formats it is optional: a voiceover, or `null` for silence. |
| `output` | `output.mp4` | |
| `story` | none | Promise and beats that tie script, picture, edit and music together. See [STORY.md](STORY.md). Expected over 30 seconds. |
| `references` | none | Library entries the plan draws on. `review.mjs` asks for at least one. |
| `captions` | `off` | Live captions. `webcam`: only while the speaker fills the screen. `always`: the whole video. `off`: none. |
| `caption_y` | `1248` | Tall only: how far down captions end while the speaker fills the screen. Change it if they cross the face. |
| `transcript` | `transcript.json` | Word timings for the captions. Correct misheard words here. |
| `fps` | `30` | |
| `animation` | from the style | `light`, `medium` or `heavy`. |
| `music` | none | `{file, title, license, source, credit, start, trim}`. Mixed to follow the story. `start` skips into the track; `trim` is louder or quieter in dB. |
| `voice_lufs` | `-14` | Final voice loudness. |
| `face` | `[960, 1080]` | Face x, and the y that zooms hold still. |
| `pip_crop` | `{l:330, r:330, t:230, b:0}` | Pixels trimmed for the webcam box. |
| `sfx` | `organic` | How the effects sound: `organic` (real recordings), `8bit` or `cartoon`. See [SOUND.md](SOUND.md). |
| `sfx_levels` | from the style, else `{click:-41, key:-42, pop:-42, land:-44, swoosh:-43, swoosh-out:-45}` | Mean level in dB, when someone speaks or there is no `music`. Spikes are held at -20 dB whatever you set. |

## Tall videos

`"shape": "tall"` works with every format, layout and style. To make both shapes from one recording, copy the plan, set `shape`, then look at the frames: most plans need shorter text and fewer items, not new scenes.

- **Speaker.** A wide recording is cropped to fill the frame, centred on `face`. With graphics on (`pip`), the speaker fills the frame from y 880 down and graphics go above. `float` scenes always use this arrangement. `face` and `pip_crop` are still measured on the 1920x1080 recording (1080x1920 if it was filmed upright). Set `pip_crop.t` just above the head; `l` and `r` are worked out from `face`.
- **Record for it.** Film upright, or sit back with your eyes in the top third. A close webcam shot fills the whole frame with your face, and its lower half ends up behind the app's caption.
- **Layouts.** `tiles` stack downwards. `side` is ignored: words `behind` you go above your head, so use one or two short words. Words with a `device` go above it.
- **Limits.** Up to 6 `bullets` or `tiles`, 4 with a speaker, 5 bars. `review.mjs` checks this.
- **Screens.** A phone suits this shape. A browser is only a band across the middle, so add words and zoom in early.
- **B-roll.** It is cropped to fill, so film it upright. Above a speaker it shows as 1080x920.

**Clear of app buttons.** Layouts keep text at x 120 to 888 and y 288 to 1248, so there is nothing to set. That is the strictest mix of these margins, in pixels:

| | Top | Right | Bottom | Left | Source |
|---|---|---|---|---|---|
| YouTube Shorts | 288 | 192 | 672 | 48 | [Google](https://services.google.com/fh/files/helpcenter/ytadsafezones.pdf) |
| TikTok | 240 | 120, or 180 from y 840 down | 660 | 120 | [TikTok's templates](https://ads.tiktok.com/help/article/video-ads-specifications?lang=en), as [measured by ManyPixels](https://www.manypixels.co/blog/social-media-design/tiktok-ad-specs) |
| Instagram Reels | 269 | 65 | 672 | 65 | 14%, 6%, 35%, 6%, as [reported by Socialync](https://www.socialync.io/tools/safe-zones/instagram-reels); not confirmed on Meta's own page |

These are the margins for adverts, checked in December 2026. Ordinary posts cover less, but no app publishes figures for them. A zoomed `device`, b-roll and the speaker's face can go outside the box: check those by eye.

## Scene

| Field | Meaning |
|---|---|
| `id` | Lowercase letters, digits and dashes. Unique. |
| `start`, `end` | |
| `mode` | `webcam`, `pip` (default) or `full`. Faceless and demo videos are always `full`. |
| `layout` | See below, or `null`. |
| `title`, `title_at` | For `bullets`, `tiles`, `graph` and `statement`. |
| `transition` | A sound name, such as `swoosh`. |
| `focus` | `[on, off]`: softens the room. Use it when something sits behind the speaker. |
| `camera` | List of `{at, zoom, side, move}`. `side` is where the speaker goes: `left`, `center` or `right`. `move` is `cut`, `snap` or `slide`. Left out, the camera moves away from side text by itself. |
| `broll` | `{need, start, end, required, file, how, block, vars}`. A video or an image; an image gets a slow push. With `file: null` it is missing, and `how` says who gets it: `make`, `record` or `ask`. See [BROLL.md](BROLL.md). |
| `captions` | `true` or `false`, to turn captions on or off for this scene only. |
| `fallback_mode` | Mode to use while the b-roll is missing. |

## Layouts

| Layout | Use | Extra fields |
|---|---|---|
| `bullets` | Short list | item `icon` |
| `tiles` | Steps, or two things compared | scene `connector`: `arrow` or `vs`; item `icon` |
| `graph` | Bars | item `value`; scene `unit`, `note` |
| `statement` | One big line | item `swap` (items share a line), `size: "small"` |
| `behind` | Huge words behind the speaker | item `side`: `left` or `right`; none means centred |
| `float` | Cards around the speaker | item `icon` and `slot`: `lt lm lb rt rm rb` (left/right, top/middle/bottom); or `kind`: `editor` (with `slot`) or `clutter` (with `full_at` and `out`) |
| `title` | Title or end card | item `size: "small"`, or `logo` with an image path |
| `device` | A product screen with a moving camera | scene `device`: `phone`, `browser` or `plain`; see below |

### Device items

Mix these in time order. Points are `[x, y]` on the screen, from 0 to 1.

| Item | Effect |
|---|---|
| `{at, file, enter}` | Shows a screen: an image or a recording. `enter` is `fade`, `slide` or `sheet`. |
| `{at, need}` | A placeholder for a screen you do not have yet. The build lists it. |
| `{at, zoom, to}` | Moves the camera so `to` is in the middle. `zoom: 1` shows the whole device. |
| `{at, tap}` | Marks a tap. |
| `{at, text}` | A line beside the device. With words, the device moves to the right. |

## Item

`at` (appears), `text`, and optionally `out` (leaves), `strike_at` (gets crossed out), `color` (`good`, `bad`, `anchor`) and `sound`: `click`, `key`, `pop`, `land`, `swoosh` or `swoosh-out`.

Icons: `record spark monitor text list check play export film terminal wave clock bolt sliders chat x`
