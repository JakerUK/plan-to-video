# Rough cut

Tighten a raw recording before planning the edit. Skip it if the recording is already clean.

```
python transcribe.py raw.mp4 transcript.json
node cut.mjs raw.mp4 transcript.json        # proposes: transcript.cuts.json, changes nothing
node cut.mjs apply transcript.cuts.json     # writes raw.cut.mp4 and transcript.cut.json
```

Then point the plan's `source` at the new video and `transcript` at the new transcript.

## Review the list first
Only what is in `cuts` is removed. `maybe` is never cut.

- Delete an entry from `cuts` to keep it. Move one from `maybe` to `cuts` to remove it. Edit `start` and `end` (seconds in the original) freely.
- `silence`: a long quiet gap, shortened and not removed. `retake`: a sentence started again, the later take kept. `filler`: "um", "uh".
- Read the whole transcript too. A restart in different words is not detected: add it by hand.
- Show the user the list before applying. After applying, watch the joins.
- Proposing again replaces the list, so copy it first if you have edited it.

## Pace
`--pace calm` (default) shortens pauses over 1.2s to 0.7s. `medium`: over 0.8s to 0.45s. `tight`: over 0.5s to 0.25s.

## Limits
- Needs ffmpeg and a recording with sound. The output is re-encoded H.264 at a constant frame rate; the source is never changed.
- A cut while the speaker stays in frame is a visible jump. Cover it in the plan with a zoom change or an overlay.
- Whisper often leaves "um" out of the transcript, and then it cannot be listed.
- Loud background noise or music hides the pauses.
