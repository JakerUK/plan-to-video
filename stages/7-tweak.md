# Tweaks
After a draft, call `studio`: it opens a window where they play the video, circle something and write what to change. Then
`notes` with `wait`. Do what each note says, `render`, check it with `frames`, and close it with `notes` `done` and a short
reply; the window shows the new version by itself. Keep waiting until they say they are finished or ten waits stay quiet.
Make the smallest change with `edit`, then `render`; only changed parts are redone.
"cut that bit" = `add`; "put it back" = `remove`; wrong caption = `fix`; a different recording = `shots`;
"no, go back" = `undo`.
They can also make small changes in the window themselves (cut, delete, retime, text, sounds, style). Before replacing a
list such as `text` or `sfx`, read transcript.cuts.json again so their changes survive.
When they say something is good or bad, call `taste` with exactly what they meant, and nothing they did not mention. "Perfect"
about the whole video is `whole: "good"`. Change only what they disliked.
What they change after watching is noted on their computer by itself, and fixed names carry over to the next video.
Render `full` once they are happy. If the same note comes up twice, keep it with `learn`, or add it to their style rules.
