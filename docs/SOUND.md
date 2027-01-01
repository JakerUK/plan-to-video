# Music and sound effects

Find some with `node sound.mjs "calm tutorial"`. Where each cue goes comes from the story: see [STORY.md](STORY.md).

## What successful videos use
Credits in 30 videos that far outperformed their own channels (December 2026):
- **Licensed libraries lead.** Epidemic Sound is credited in 5, Artlist in 3 and Musicbed in 2.
- **Many premium channels have their own music.** 3Blue1Brown, Johnny Harris, Cleo Abram, LEMMiNO and Posy use a composer or write it themselves. It is part of why they are recognisable.
- **Free music appears too.** Nerdwriter1 used a Kevin MacLeod track with percussion only.
- Several videos credit nothing, so this undercounts.

## Can I use it?
| Mark | Meaning |
|---|---|
| `credit` | Free, if you paste the credit line in your description. |
| `subscription` | You need an account with that library. |
| `ask` | Well known, but not free. Get permission first. |

**CC BY-SA** also asks that adaptations are shared under the same licence, and people disagree on whether a video counts. LEMMiNO says credit is all he asks. For anyone else, check with the artist if it matters.

Licences change, and "no copyright" in a title proves nothing. Check the link again before you publish. This is not legal advice.

## Levels
Set the voice first, at about -14 LUFS for the finished video. Then set everything else by how far it sits **below the voice**. These are starting points: trust your ears, on phone speakers too.

| Music | Below the voice | When |
|---|---|---|
| `low` | 24 dB | Explaining |
| `build` | 20 dB | Rising towards something |
| `full` | 18 dB | A payoff with someone speaking |
| `full`, nobody speaking | 6 to 10 dB | Let it play |
| `silence` | off | The turn |

- 20 dB is the W3C's test for [speech that is easy to follow](https://www.w3.org/WAI/WCAG22/Techniques/general/G56.html). Two talking-head references measured here sit about 16 to 17 dB below.
- Fade over about half a second. Stop dead only for a turn.
- If you notice the music while someone explains something, it is too loud.

Effects have their own `below_voice` in the catalogue, from 14 dB for a joke that stands alone to 34 dB for room tone. If two effects could mark a moment, use neither or the quieter one.

The catalogue was built from artists' own descriptions, credits and licence pages, not by listening. Play a track before you choose it.

## The build mixes it for you
Add `music` to the plan with its file, title, licence and source. The build measures the track and follows the story's `music` cues: the levels above under a voice, or about -17.5, -15 and -13 LUFS for `low`, `build` and `full` when nobody speaks. It fades between beats and stops dead for `silence`. Each effect is then set 3 to 7 dB under the music around it, spikes included. Cut on the beat: `node recipes.mjs "..." --bpm 124` places the story on the bars.

## Effect styles
Set `"sfx"` in the plan. Every style has the same six sounds, so switching changes nothing else.

| Style | What it is |
|---|---|
| `organic` | Real recordings: a laptop keyboard, a mouse, a trackpad, real whooshes. The default. |
| `8bit` | Retro game blips |
| `cartoon` | Bubble pops, squeaks and zips |

| Sound | For |
|---|---|
| `key` | One key press |
| `click` | A button pressed |
| `pop` | Something small appears |
| `land` | A result or text arrives |
| `swoosh`, `swoosh-out` | Something opens, and closes |

- **Real means recorded.** Sounds rebuilt in code still sound artificial, even good ones. If the library has none that fits, offer a few on the real moment. A new sound joins only after the person has heard it and said yes.
- **Type like a person.** About 8 to 12 uneven key presses a second. Deleting a word is one held key. Pasted text is one `land`, not typing.
- **Judge loudness by spikes, not averages.** A click can have a quiet average and still jump out. The build holds spikes down.
- **With music and no voice,** effects sit 3 to 8 dB under the music at that moment. A quiet intro needs quieter effects.

To add a style, get a yes on every sound first, then add a set to `sounds.json` with all six sounds. `npm test` checks it.

## Choosing music
- **Under talking:** steady, few changes, no lead tune and no singing.
- **For feeling:** let it play where nobody speaks. A great track under constant talking is wasted.
- **Match the cut to the beat** at two or three key moments, not everywhere.
- **Avoid the obvious.** A famous comedy track tells people the joke before you do.
- **Two or three tracks from one world** suit a long video better than six unrelated ones.
