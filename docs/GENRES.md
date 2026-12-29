# Genres

How each kind of video is usually built, and which ready-made blocks carry it. Block names are in [`references/blocks.json`](../references/blocks.json). Read only the genre you need.

A linked name is a video in the library that shows the point. Everything else is editing judgement, not a finding. The library has no podcast, vlog, list or vertical entry yet, so those sections are all judgement.

**Every genre:** real footage first, blocks second. Change the colours, font and sample text before using a block. Two or three different blocks is plenty for a short video.

## Talking head
- **Under 1 minute:** the claim, one proof, the point again. Face for most of it, one graphic.
- **3 to 5 minutes:** one question, three steps. A graphic for each step, then back to the face.
- **10 minutes or more:** one diagram that grows and returns ([Jeff Su](../references/library/tutorial/jeff-su-ai-agents-clearly-explained.json), [Ali Abdaal](../references/library/tutorial/ali-abdaal-the-skills-behind-financial-freedom.json)).
- **Blocks:** `line-swap`, `chart-story`, `count-up`, `lt-side-rule` for guests. Our own `behind`, `float` and `statement` do most of the work.
- **Pace:** something arrives on the word it shows, then a plain talking shot ([Jeff Su](../references/library/tutorial/jeff-su-the-only-ai-tools-you-need-12-minute-guide.json)). Speech in the library runs from 135 to 280 words a minute.
- **Looks cheap:** zooming on every sentence, words that repeat the speech, stock clips between points.

## Tutorial
- **Under 1 minute:** the finished result, then the one step people miss.
- **3 to 5 minutes:** the result, then the steps on one real example, then the result again.
- **10 minutes or more:** build one real thing the whole way ([Juxtopposed](../references/library/tutorial/juxtopposed-world-s-shortest-ui-ux-design-course.json)). Recap before each harder part.
- **Blocks:** `cursor-zoom-follow`, `browser-device-stage`, `yt-feather-highlight`, `code-highlight`, `code-diff`, `code-terminal-run`.
- **Pace:** push in, then hold still so the screen can be read. Slower for a first lesson: [Fireship](../references/library/commentary/fireship-every-app-on-earth-is-now-open-source-whether-it-likes-it-or.json) is a speed to avoid here.
- **Looks cheap:** a made-up screen, a cursor that never rests, code too small for a phone.

## Documentary or true story
- **Under 1 minute:** one object, photo or line from a document, and why it matters.
- **3 to 5 minutes:** one question. Answer a small one by halfway and open a better one ([Answer in Progress](../references/library/documentary/answer-in-progress-your-city-is-full-of-fake-buildings-here-s-why.json)).
- **10 minutes or more:** chapters, with a wordless gap between them ([Neo](../references/library/documentary/neo-why-dubai-s-man-made-islands-are-still-empty.json)). One moving object can join them ([Cleo Abram](../references/library/documentary/cleo-abram-what-s-hidden-under-antarctica.json)).
- **Blocks:** `inline-highlight`, `vox-annotate`, `before-after-wipe`, `paper-collage-reveal`, `torn-paper-rip`, `world-map`, `grain-overlay`, `fade-through`.
- **Pace:** about 140 to 175 words a minute, slower while a document is on screen ([Johnny Harris](../references/library/documentary/johnny-harris-why-people-think-the-government-killed-jfk.json)).
- **Looks cheap:** a map with sample numbers, a tear at every cut, fake documents, colour everywhere. [LEMMiNO](../references/library/documentary/lemmino-cicada-3301-an-internet-mystery.json) keeps red for the one thing that matters.

## Animated explainer
- **Under 1 minute:** one picture that changes once.
- **3 to 5 minutes:** one diagram that gains a part for each idea.
- **10 minutes or more:** explain one unit fully, then multiply it, and keep each part the same colour ([Branch Education](../references/library/animation/branch-education-how-do-ssds-work-how-does-your-smartphone-store-data.json)).
- **Blocks:** `exploded-stack`, `whiteboard-ink`, `chart-story`, `hw-pipeline`, `cut-the-curve`.
- **Pace:** speech can be quick if the picture changes calmly ([3Blue1Brown](../references/library/animation/3blue1brown-but-what-is-a-neural-network-deep-learning-chapter-1.json)).
- **Looks cheap:** a new picture for every sentence, cards with icons, a hub with glowing lines.

## Product demo and launch
- **Under 1 minute:** one user, one task, one unbroken shot ([Introducing X Numbers](../references/library/product-demo/unknown-introducing-x-numbers.json)).
- **3 to 5 minutes:** the problem, three tasks on the real product, one proof, one next step.
- **10 minutes or more:** a guided tour with chapters. At this length it is a tutorial, so build it like one.
- **Blocks:** `browser-device-stage`, `cursor-zoom-follow`, `parallax-device-dive`, `product-turntable`, `testimonial-proof-card`, `cta-close`.
- **Pace:** half a second of movement, then one to two seconds still (same video).
- **Looks cheap:** every feature shown, grey placeholder screens, a purple glow, invented reviews.

## List or ranking
- **Under 1 minute:** three items, best last.
- **3 to 5 minutes:** five items, each with one picture and one reason.
- **10 minutes or more:** repeat one unit per item so viewers learn the rhythm ([Jeff Su](../references/library/tutorial/jeff-su-the-only-ai-tools-you-need-12-minute-guide.json)), and end on the item with the most feeling ([Every Frame a Painting](../references/library/commentary/every-frame-a-painting-jackie-chan-how-to-do-action-comedy.json)).
- **Blocks:** `parallax-unzoom` to show the whole set, `bar-chart-race` when the order changes over time, `mk-placeholder-grid`, `split-flap-board`.
- **Pace:** the same beat each time, broken once near the end.
- **Looks cheap:** items that could swap places, a loud number card every time, no reason for the order.

## Commentary or news
- **Under 1 minute:** the thing that happened, shown, then one opinion.
- **3 to 5 minutes:** what happened, the best case for the other side, your view.
- **10 minutes or more:** evidence in the order it came out. Keep what is known apart from what is guessed ([LEMMiNO](../references/library/documentary/lemmino-cicada-3301-an-internet-mystery.json)).
- **Blocks:** `x-post`, `reddit-post`, `yt-comment-card`, `inline-highlight`, `yt-vertical-fill`. For comedy: `freeze-frame-dressing`, `hw-scribble-transition`.
- **Pace:** fast is fine if each picture is the real page ([Fireship](../references/library/commentary/fireship-every-app-on-earth-is-now-open-source-whether-it-likes-it-or.json)).
- **Looks cheap:** a red news ticker, invented posts, a siren sound, headlines with no date.

## Podcast or interview clip
- **Under 1 minute:** start on the answer, not the question. One idea, captions on.
- **3 to 5 minutes:** one full exchange, with the question cut to a line.
- **10 minutes or more:** cut between cameras on the listener's reaction, and name each topic.
- **Blocks:** `lt-clean-bar` or `lt-side-rule` once per person, `lt-bold-block` for comedy, the look of `caption-weight-shift`.
- **Pace:** leave pauses in. The thinking is the interest.
- **Looks cheap:** a bouncing sound wave, captions in five colours, a zoom on every word.

## Vlog or travel
- **Under 1 minute:** one place, one surprise, natural sound.
- **3 to 5 minutes:** a small goal, a problem, how it ended.
- **10 minutes or more:** several goals, with a map or a date between places.
- **Blocks:** `split-flap-board`, `world-map`, `hw-title`, `hw-frame`, `whip-pan-cut`, `organic-light-leak-overlay` for one memory.
- **Pace:** quick for travel, long shots on arrival.
- **Looks cheap:** a whip at every cut, handwriting on everything, drone shots with no story.

## Short vertical promo
- **Under 1 minute:** the result in the first second, one benefit, one next step. This is the natural length.
- **3 to 5 minutes, or 10 or more:** do not make a long promo. Cut several shorts, or make a demo.
- **Blocks:** `caption-camera-follow`, `parallax-device-dive`, `line-swap`, `count-up`, `cta-close`, `chat-thread` for comedy.
- **Pace:** a change every one to three seconds, and one still moment for the point.
- **Looks cheap:** a wide video shrunk to fit, text under the app's own buttons, neon captions.

## Gaps
Nothing in the registry is good enough for these, so plan real footage or our own layouts:
- **Documentary:** a scanned page with one line lit, an archive photo with its date and source, a dated timeline, a map of any chosen place or route. The two realistic maps are fixed pictures of one place.
- **Podcast:** two people side by side, and a sound wave made from the real recording. The registry's sound bars do not listen to the sound.
- **Vlog:** a route between places you choose.
- **List:** a plain rank card for a number, a name and a picture.
- **Vertical:** most ready-made vertical scenes are adverts for one app. Everything else needs testing at that shape.
- **Tutorial:** code that takes plain text, and a zoom that follows a real recording.
