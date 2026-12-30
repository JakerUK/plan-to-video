# Graphics
`edit` `graphics`: full-screen, animated, already in their colours, font and pace. You choose the words and the moment; code
does the design. Give one when words alone would lose the viewer: a number, a list, a comparison, a shortcut.
Every graphic: `kind`, `start`, `end`. `accent: true` on one thing at most. Pin times to words: `"33 five thousand words"`.

| kind | fields | for |
|---|---|---|
| title | text, sub | a question, a name, a section |
| count | value, prefix, unit, sub | one number that counts up |
| list | title, items 1-5 {text, note, at} | points, each `at` the word that names it |
| flow | title, items 2-4 {text, note, at} | how something travels, step to step |
| bars | title, items 2-5 {text, value, at}, unit, sub | sizes side by side; say the source in sub |
| compare | title, items 2 {text, note, at} | this or that |
| keys | title, items 1-4 {text}, down, up, text | a shortcut pressed, then what appears |
| say | text, cut [words], cut_at, becomes, becomes_at | words struck out, then the clean version |
| image | file, text, sub | a logo or a real picture |
| photo | file, spot [across, down], close, centre, down, up, sub | a real photo, filling the frame. With `spot` it starts there, `close` (0.3) of the photo wide, pulls back once from `down` to `up`, then rests; `sub` is a small credit |
| callout | file, items 1-3 {text, note, at, spot [across, down] 0-1, size} | one thing in a picture or screenshot: ringed, enlarged, then named. Sound: `click` at each `at`, quiet `swoosh` 0.4s later |

Example: `{"kind":"list","start":"77 every one of","end":"84 text up","title":"Two jobs","items":[{"text":"Voice into text","at":"78 one"},{"text":"Tidy it up","at":"80 two"}]}`
Rules: each kind has one animation, so used again and again it stops being special. Two to six words a line, never the sentence being spoken. Real screen first: use `shots` if it can be shown.
Three to eight seconds. Do not follow a graphic with another unless they belong together. Never invent a number.
