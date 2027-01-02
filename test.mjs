// npm test: styles are valid, examples build a valid plan, and the library is complete and findable.
import assert from "node:assert";
import { Readable } from "node:stream";
import { planChange, upload } from "./planning.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { keeps, probe, propose, remap, render, retime, silence } from "./cut.mjs";
import { review, RULES } from "./review.mjs";
import { check as checkSound, effects, families, find, music } from "./sound.mjs";
import { missing, page, screen } from "./broll.mjs";
import { draft, recipes } from "./recipes.mjs";
import { outliers } from "./outliers.mjs";
import { cues, effectVolume, musicGain, reviewStory, RULES as STORY, timeline } from "./story.mjs";
import { captionLines, captions, fit, layouts, scene, SHAPES, useShape, useStyle } from "./templates.mjs";
// the tests keep their own home: without this they write their made-up edits into the person's real library
process.env.PLAN_TO_VIDEO_HOME = mkdtempSync(join(tmpdir(), "home-"));

const node = (...a) => execFileSync(process.execPath, a, { encoding: "utf8" });
const json = (f) => JSON.parse(readFileSync(f, "utf8"));

const styles = readdirSync("styles").map((f) => json(`styles/${f}`));
for (const s of styles) {
  useStyle(s);
  assert(s.description && s.rules?.length, "a style needs a description and rules");
}
assert.throws(() => useStyle({ ...styles[0], colors: { ...styles[0].colors, ink: styles[0].colors.card } }), /hard to read/);

for (const f of readdirSync("examples").filter((f) => f.endsWith(".json"))) {
  node("build.mjs", `examples/${f}`, "--check");
  assert.deepEqual(review(json(`examples/${f}`)), [], `${f} must pass the quality gate`);
}

// tall: the same scenes fit a tall frame, and changing back leaves nothing behind
const { safe } = SHAPES.tall;
const wideScene = scene(json("examples/faceless.json").scenes[4], "light");
useShape("tall");
for (const f of readdirSync("examples").filter((f) => f.endsWith(".json"))) for (const s of json(`examples/${f}`).scenes.filter((s) => s.layout)) {
  const html = scene({ mode: "full", ...s, items: s.items.map((i) => ({ ...i, src: i.file })) }, "light"); // the build fills in src
  assert(html.includes('data-width="1080" data-height="1920"') && !/NaN|undefined/.test(html), `${f} ${s.id} in tall`);
}
for (const words of ["Tally", "You are not too busy", "Internationalisation"]) {
  const { size, lines } = fit(words, safe.w, 210);
  assert(lines.join(" ") === words && lines.every((l) => l.length * size * 0.58 <= safe.w), words);
}
assert.deepEqual(fit("You are not too busy", safe.w, 210).lines, ["You are", "not too", "busy"]);
assert(captions([], 1).includes(`bottom:${1920 - safe.y - safe.h}px`));
useShape("wide");
assert.equal(scene(json("examples/faceless.json").scenes[4], "light"), wideScene);

// story: a sound one passes, a bad one trips every rule
const good = json("examples/script/story.json");
assert.deepEqual(reviewStory(good), []);
assert.equal(cues(timeline(good))[0].at, 0);
const beat = (role, more) => ({ role, energy: 3, music: "low", shows: "x", seconds: 40, ...more });
const dull = [beat("context", { asks: ["why"], shows: "" }), beat("step", { seconds: 200 }), beat("step"), beat("nope", { answers: ["who"] })];
const wrong = { duration: 30, scenes: [{ start: 0, items: [{ at: 1 }, { at: 2 }] }], story: { beats: [beat("hook", { start: 0, energy: 1 }), beat("step", { start: 10 }), beat("payoff", { start: 20, energy: 5 })] } };
const broken = new Set([...reviewStory({ beats: dull }), ...reviewStory(wrong)].map((f) => f.rule));
assert.deepEqual(Object.keys(STORY).filter((rule) => !broken.has(rule)), []);

// one deliberately bad video must trip every rule
const word = (at, text, more) => ({ at, text, ...more });
const slop = {
  duration: 40, story: { beats: [beat("step")] }, references: ["nope/nothing"], format: "faceless",
  scenes: [
    { id: "a", start: 0, end: 2, layout: "bullets", items: [word(0, "this is a whole sentence nobody will read", { sound: "click", color: "good" }), word(1.7, "Gone", { sound: "click", color: "good" }), word(1, "Banana", { sound: "click", color: "good" })] },
    { id: "b", start: 2, end: 4, layout: "bullets", items: [word(2, "x")], camera: [2.2, 2.6, 3].map((at) => ({ at, zoom: 1, move: "cut" })) },
    { id: "c", start: 4, end: 6, layout: "bullets", items: [word(4, "x")] },
    { id: "d", start: 6, end: 30, layout: "graph", items: [word(6, "x", { value: 1 })] },
    { id: "e", start: 30, end: 40, layout: null, items: Array.from({ length: 9 }, () => ({ at: 30, sound: "click" })) },
  ],
};
const crammed = { id: "f", start: 40, end: 44, layout: "bullets", items: Array.from({ length: 7 }, () => word(40, "x")) };
const threaded = (thread, becomes) => RULES["no thread"]({ format: "demo", story: { thread, beats: [{ role: "hook" }, { role: "step", becomes }] } }).length;
assert.deepEqual([threaded("", "x"), threaded("the popup", ""), threaded("the popup", "it unfolds")], [1, 1, 0]);
const tripped = new Set([...review({ ...slop, shape: "tall", scenes: [...slop.scenes, crammed] }), ...review(slop, [{ word: "banana", start: 0.1 }]), ...review({ ...slop, references: [], story: undefined }), ...review({ ...slop, format: "demo", story: { promise: "x", beats: [{ role: "hook" }] } })].map((f) => f.rule));
assert.deepEqual(Object.keys(RULES).filter((rule) => !tripped.has(rule)), []);

// effects: every style has the same sounds, so a plan can switch style without changing anything else
const sfx = json("sounds.json");
for (const [name, set] of Object.entries(sfx)) {
  assert.deepEqual(Object.keys(set).sort(), Object.keys(sfx.organic).sort(), `${name} is missing a sound`);
  for (const s of Object.values(set).flat()) assert(existsSync(s.file) && s.license.startsWith("CC0") && s.source && s.title && s.author, s.file);
}

// sound: complete, free tracks come before ones that need permission, and nothing is lost to a plain word
assert.deepEqual(checkSound(), []);
assert.equal(find("funny vlog", music)[0].use, "credit");
assert.deepEqual(families([{ name: "swoosh-01" }, { name: "pop" }, { name: "swoosh-02" }]).map((x) => [x.name, x.more]), [["swoosh-01", 1], ["pop", 0]]);
assert(find("documentary", effects).length > 3);

// recipes: every one gives a story that passes review, at every length and energy
for (const r of recipes) {
  assert(json("references/tags.json").category[r.category] && r.do.length && r.avoid.length && r.needs.length, r.id);
  if (Array.isArray(r.based_on)) for (const id of r.based_on) assert(existsSync(`references/library/${id}.json`), `${r.id}: no reference ${id}`);
  for (const n of [...r.seconds, 23]) for (const e of ["calm", "", "energetic"]) {
    const { plan } = draft(`${e} ${r.match[0]} ${n} seconds`);
    plan.story.promise = "x";
    assert.deepEqual(reviewStory(plan).filter((f) => f.rule !== "no turn" && f.rule !== "long section"), [], `${r.id} ${n}s`);
  }
}
const asked = draft("create a simple product demo for a saas product with a lot of energy and animations with organic sounds");
assert.deepEqual([asked.recipe.id, asked.want.energy, asked.want.sfx, asked.want.said], ["saas-launch", "high", "organic", ["energy", "sfx"]]);
assert.equal(draft("30 second trailer for my open source cli").recipe.id, "developer-tool");
assert.equal(draft("lively demo of my free open source voice app for Windows").recipe.id, "saas-launch"); // open source alone is not a coding tool
assert.equal(draft("something nice"), null);
for (const w of ["short", "reel", "TikTok", "vertical", "9:16"]) for (const r of recipes) {
  const { shape, duration } = draft(`${w} ${r.match[0]}`).plan;
  assert(shape === "tall" && duration < 60, `${w} ${r.id}`);
}
assert.equal(draft("saas demo").plan.shape, "wide");

// music: 24 dB under a voice, off at a turn, and effects are set against it when nobody speaks
const song = [{ start: 0, music: "low" }, { start: 5, music: "silence" }, { start: 8, music: "full" }];
const gainAt = (t, voice) => new Function("t", "clip", `return ${musicGain(song, voice)}`)(t, (x, a, b) => Math.min(b, Math.max(a, x)));
const inDb = (g) => Math.round(20 * Math.log10(g));
assert.deepEqual([inDb(gainAt(2, -14)), inDb(gainAt(9, -14)), inDb(gainAt(9, null))], [-38, -32, -13]);
assert(gainAt(6, -14) < 1e-5);
const soft = effectVolume("click", { rms: -20, peak: -1 }, { rms: -30, peak: -5 }), sharp = effectVolume("click", { rms: -20, peak: -1 }, { rms: -20, peak: -15 });
assert.deepEqual([inDb(soft), inDb(sharp)], [-13, -20]); // 3 dB under the music, unless a spike would poke through

// b-roll: the shot list has what is missing and how to get it
const shots = missing({ scenes: [{ id: "a", end: 4, broll: { need: "the app opening", how: "record", start: 1, end: 3, file: null } }, { id: "b", end: 8, items: [{ at: 5, need: "a map" }, { at: 6, file: "x.png" }] }] });
assert.deepEqual(shots.map((s) => [s.name, s.how, s.seconds]), [["a", "record", 2], ["b-1", "ask", 3]]);
const shot = (plan) => missing({ shape: "tall", scenes: [{ id: "a", end: 4, broll: { need: "x", block: "b", start: 1, end: 3 } }], ...plan })[0];
assert.deepEqual([shot({}).h, shot({ format: "faceless" }).h, shot({ shape: "wide" }).h], [920, 1920, 1080]);
assert(page(shot({}), styles[0], "b.html").includes('data-width="1080" data-height="920"'));
assert(["win32", "darwin", "linux"].every((os) => screen(os).includes("-i")));

// blocks: every entry is complete, uses known tags and is listed once, and the genre guide names only listed blocks
const tags = json("references/tags.json");
const blocks = json("references/blocks.json");
const known = { genres: { ...tags.category, ...tags.structure, ...tags.length }, feel: tags.feel, orientation: tags.orientation };
assert.equal(new Set(blocks.map((b) => b.name)).size, blocks.length, "a block is listed twice");
for (const b of blocks) {
  for (const k of ["name", "job", "caution"]) assert(b[k], `${b.name}: ${k} is missing`);
  for (const [k, group] of Object.entries(known)) assert(b[k]?.length && b[k].every((t) => t in group), `${b.name}: ${k} needs known tags`);
  for (const [layout, how] of Object.entries(b.ours)) assert(layouts[layout] && ["replaces", "complements"].includes(how), `${b.name}: unknown layout in ours`);
  assert(["block", "component"].includes(b.type) && Array.isArray(b.needs) && ["motion", "frames", "still", "read"].includes(b.judged), `${b.name}: type, needs or judged is wrong`);
}
const named = [...readFileSync("docs/GENRES.md", "utf8").matchAll(/`([a-z0-9]+(?:-[a-z0-9]+)+)`/g)].map((m) => m[1]);
assert.deepEqual(named.filter((n) => !blocks.some((b) => b.name === n)), []);

// outliers are judged against their neighbours, so steady growth is not a hit
const views = Array.from({ length: 40 }, (_, n) => ({ views: 1000 * (40 - n) }));
assert(outliers(views).every((v) => v.times < 3));
views[20] = { views: 200000, hit: true };
assert(outliers(views)[0].hit);

// captions: break at sentences, long pauses, scene changes and long lines; hidden where the view says so
const say = (text, gap = 0.3) => text.split(" ").map((word, n) => ({ word, start: n * gap, end: n * gap + 0.2 }));
const text = (l) => l.words.map((w) => w.word).join(" ");
assert.deepEqual(captionLines(say("One two. Three four"), () => "full").map(text), ["One two.", "Three four"]);
assert.deepEqual(captionLines(say("a b c d"), (t) => (t < 0.5 ? "webcam" : null)).map(text), ["a b"]);
assert(captionLines(say("many words that go on and on until the line has to break somewhere"), () => "full").every((l) => text(l).length <= 40));

// rough cut: a restarted sentence loses its first take, a pause shrinks, parallel phrases and corrections are only suggested
const spoken = (text, from) => text.split(" ").map((word, n) => ({ word, start: from + n * 0.3, end: from + n * 0.3 + 0.3 }));
const talk = [...spoken("today we will look", 0), ...spoken("today we will look at pauses.", 2), ...spoken("I want to eat apples", 6), ...spoken("I want to eat pears", 7.5), ...spoken("it ships Monday morning scratch that Friday morning", 9)];
const found = propose({ words: talk, silences: [[1.2, 2], [3.8, 6]], duration: 11.4 });
assert.deepEqual(found.cuts.map((c) => [c.reason, c.start, c.end]), [["retake", 0, 1.92], ["silence", 4.15, 5.65]]);
assert.deepEqual(found.maybe.map((c) => c.words), ["I want to eat apples", "Monday morning scratch that"]);
const kept = keeps(found.cuts, 11.4, 30);
const left = remap(talk, found.cuts, kept);
assert.deepEqual(left.slice(0, 2).map((w) => w.word), ["today", "we"]);
assert.equal(left.length, talk.length - 4);
assert(Math.abs(left[0].start - 0.08) < 0.05 && left.every((w, n) => w.end > w.start && (!n || w.start >= left[n - 1].start)));

// with ffmpeg: a flash and a beep that start together must still start together after cutting
if (!spawnSync("ffmpeg", ["-version"]).error) {
  const dir = mkdtempSync(join(tmpdir(), "cut-test-"));
  try {
    const src = join(dir, "in.mp4"), out = join(dir, "out.mp4");
    const on = "between(t,1,1.2)+between(t,5,5.2)";
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=black:s=64x36:r=30:d=7", "-f", "lavfi", "-i", "sine=sample_rate=48000:d=7",
      "-vf", `drawbox=color=white:t=fill:enable='${on}'`, "-af", `volume='${on}':eval=frame`, "-c:v", "libx264", "-c:a", "aac", src]);
    render(src, out, keeps([{ start: 2.01, end: 4.02 }], 7, 30), 30);
    const flashes = [...spawnSync("ffmpeg", ["-i", out, "-vf", "blackdetect=d=0.05:pix_th=0.5", "-an", "-f", "null", "-"], { encoding: "utf8" }).stderr.matchAll(/black_end:([\d.]+)/g)].map((m) => +m[1]);
    const beeps = silence(out, -30).silences.map(([, end]) => end);
    for (const [n, at] of [1, 3].entries()) assert(Math.abs(flashes[n] - at) < 0.05 && Math.abs(beeps[n] - at) < 0.05, `out of sync: flash ${flashes[n]}, beep ${beeps[n]}, expected ${at}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// measure: a made clip with cuts at 2s and 4s, and a tone that is loud under each "word" and 20 dB down between
const tmp = mkdtempSync(join(tmpdir(), "measure-"));
try {
  const clip = join(tmp, "clip.mkv"), said = join(tmp, "t.json"), ref = join(tmp, "ref.json");
  const colour = (c) => ["-f", "lavfi", "-i", `color=${c}:s=320x180:r=25:d=2`];
  const tone = "aevalsrc='sin(2*PI*1000*t)*if(lt(mod(t,1),0.5),0.1,0.01)':d=6";
  execFileSync("ffmpeg", ["-v", "error", ...colour("black"), ...colour("white"), ...colour("gray"), "-f", "lavfi", "-i", tone, "-filter_complex", "[0][1][2]concat=n=3", "-c:v", "mpeg4", "-c:a", "pcm_s16le", clip]);
  writeFileSync(said, JSON.stringify({ words: Array.from({ length: 6 }, (_, n) => ({ word: "go", start: n, end: n + 0.5 })) }));
  const m = JSON.parse(node("measure.mjs", clip, "--transcript", said, "--json"));
  assert.deepEqual(m.cuts.at, [2, 4]);
  assert.equal(m.cuts.median_shot, 2);
  assert(Math.abs(m.sound.true_peak_db + 20) < 0.5, `peak ${m.sound.true_peak_db}`);
  assert(Math.abs(m.sound.background_below_voice_db - 20) < 1, `gap ${m.sound.background_below_voice_db}`);
  assert.deepEqual([m.tags.length, m.tags.orientation], ["short-form", "horizontal"]);
  writeFileSync(ref, JSON.stringify({ tags: { orientation: ["vertical"] }, measured: { seconds: 6, changes_per_min: 10, words_per_min: null, loudness_lufs: null } }));
  const { like } = JSON.parse(node("measure.mjs", clip, "--like", ref, "--json"));
  assert(like.differences.some((d) => d.startsWith("cuts 2 times as often")), like.differences.join());
  assert(like.differences.some((d) => d.includes("vertical")));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

node("refs.mjs", "check");
const top = (q) => JSON.parse(node("refs.mjs", "search", q, "--json"))[0]?.id ?? "";
assert.match(top("sleek app launch on black"), /^product-demo\//);
assert.match(top("educational talking head about AI, dark"), /jeff-su/);
assert.match(top("warm fast paced business lesson"), /ali-abdaal/);
assert.equal(top("zzzz"), "");
assert.match(node("refs.mjs", "brief", "sleek app launch on black"), /BORROW\n- Push in/);
assert(node("refs.mjs", "brief", "energetic saas product demo").split(/\s+/).length < 900, "the brief must stay about one page");
console.log("all good");

// draft.mjs: caption lines break on sentences and length, and a part only holds its own words and shots
{
  const { lines, part } = await import("./draft.mjs");
  const { gaps } = await import("./cut.mjs");
  const w = (word, start) => ({ word, start, end: start + 0.3 });
  assert.deepStrictEqual(lines([w("Hi.", 0), w("This", 0.4), w("works", 0.8)]).map((l) => l.text), ["Hi.", "This works"]);
  const p = part([10, 15], [w("out", 2), w("in", 11)], { shots: [{ file: "b.mp4", start: 8, end: 12, in: 1 }] });
  assert.deepStrictEqual(p.captions.map((l) => [l.text, l.start]), [["in", 1]]);
  assert.deepStrictEqual(p.shots, [{ file: "b.mp4", start: 0, end: 2, from: 3 }]);
  assert.deepStrictEqual(gaps([[1, 2], [2.05, 3]], 5), [[0, 1], [3, 5]]);
  console.log("draft: ok");
}

// mcp.mjs: the protocol answers, files stay inside the video folder, search finds the right note
{
  const { handle, inside, TOOLS } = await import("./mcp.mjs");
  const { search } = await import("./library.mjs");
  assert.equal((await handle({ id: 1, method: "tools/list" })).result.tools.length, Object.keys(TOOLS).length);
  assert.throws(() => inside("video", "../secret.md"), /outside/);
  assert.throws(() => inside("video", "a.exe"), /only/);
  assert((await handle({ id: 2, method: "tools/call", params: { name: "constructor" } })).result.isError);
  assert.equal(search("opening hook", ".", "nowhere")[0].title, "The first fifteen seconds");
  const { lacking } = await import("./library.mjs");
  const good = { reach: { views: 30, usual: 10 }, measured: { changes_per_min: 9 }, notes: { sound: "Soft music under the voice" }, tags: { sound: ["quiet-music"] }, why: [[1, "a"], [2, "b"]], approved: "2026-01-01" };
  assert.deepEqual(lacking(good), []);
  assert.deepEqual(lacking({ ...good, reach: { views: 1e7, usual: 9e6 } }), ["outside proof"], "views alone are not proof");
  assert.deepEqual(lacking({ ...good, approved: undefined }), ["nobody has approved it"]);
  assert(search("documentary investigation dark cinematic", ".", "nowhere").some((n) => n.category === "documentary"), "styles are findable");
  assert(search("", ".", "nowhere", { category: "tutorial" }).every((n) => n.category === "tutorial"), "browse by category");
  const raw = (...a) => search(...a).some((n) => n.look === "raw-canvas");
  assert(raw("make it raw canvas style", ".", "nowhere") && !raw("dark true story documentary in black and red", ".", "nowhere") && !raw("", ".", "nowhere", { category: "documentary", limit: 99 }), "a look kept for asking shows only when named");
  assert(search("fast documentary", ".", "nowhere").filter((n) => n.style).every((n) => n.proven || n.text.startsWith("NOT PROVEN YET")), "unproven styles say so");
  console.log("mcp: ok");
}

// study.mjs and listen.mjs: a sound between words is found and one under a word is not, shots move or hold, b-roll adds up
{
  const { sudden } = await import("./listen.mjs");
  const { mix, motion, numbers } = await import("./study.mjs");
  const db = new Float32Array(400).fill(-80);
  db.set([-70, -50, -30, -30, -45, -60], 200);
  assert.deepEqual(sudden(db).map((h) => h.kind), ["click"]);
  assert(Math.abs(sudden(db)[0].at - 1) < 0.03);
  assert.deepEqual(motion([[0, 2], [2, 4], [4, 6]], [...Array(12).fill(0), 9, 5, 5, 5, 5, 5, 0, 0, 0, 0, 0, 0, 9, ...Array(11).fill(3)], 6), ["still", "builds", "moves"]);
  assert.deepEqual(numbers("1-3 8"), [1, 2, 3, 8]);
  assert.throws(() => numbers("one"), /not a shot number/);
  const facts = { seconds: 10, shots: [[0, 4], [4, 5], [5, 6], [6, 10]], looks: ["face", "picture", "real", "face"], motion: ["still", "still", "moves", "still"] };
  assert.match(mix(facts), /B-roll: 20% of the video, 1 visits, about 2.0s each/);
  assert.match(mix({ ...facts, looks: ["face", null, null, null] }), /1 of 4 shots named/);
  const { settle, CRAFT } = await import("./study.mjs");
  assert.equal(settle([[0, 2]], ["builds"], [0, 0, 0, 5, 5, 5, 5, ...Array(13).fill(0)], 10), 0.4);
  assert.equal(Object.keys(CRAFT).length, 10);
  console.log("study: ok");
}

// effects: each has a name, a job and a known group, and the one they used last time is no longer first
{
  const { effects, spent } = await import("./library.mjs"), { groups } = json("references/effects.json"), home = mkdtempSync(join(tmpdir(), "fx-")), names = new Set();
  for (const f of readdirSync("references/library", { recursive: true }).filter((f) => f.endsWith(".json"))) for (const e of json(join("references/library", f)).effects ?? []) {
    assert(e.name && e.does && e.groups.every((g) => groups[g]) && !names.has(e.name), `${f}: ${e.name}`);
    names.add(e.name);
  }
  const first = () => effects(["broken-signal"], ".", home)[0].list[0].name, before = first();
  spent([before, "none"], ".", home);
  assert.notEqual(first(), before);
  assert.equal(effects(["travel-through"], ".", home, "rug")[0].list[0].near, 1);
  assert(effects(Object.keys(groups), ".", home).every((g) => g.list.length));
  console.log("effects: ok");
}

// taste: small steps, kept by kind of video, shared a little; favourites first, disliked ones go, and something new still gets in
{
  const { learn, rank, sayTaste, soundKey, weight, weights } = await import("./taste.mjs"), home = mkdtempSync(join(tmpdir(), "taste-"));
  const say = (x) => learn(home, { kind: "documentary", ...x });
  say({ liked: ["effect:a"] });
  const once = weight(weights(home), "effect:a", "documentary");
  assert(once > 0.3 && once < 0.6 && weight(weights(home), "effect:a", "tutorial") > 0 && weight(weights(home), "effect:a", "tutorial") < once);
  say({ disliked: ["effect:a"] });
  assert(Math.abs(weight(weights(home), "effect:a", "documentary")) < 0.2, "one bad word does not undo a good one by much");
  for (let i = 0; i < 3; i++) say({ liked: ["effect:b"], disliked: ["effect:c"] });
  say({ good: true, rest: ["effect:b", "effect:c", "effect:d"], disliked: ["effect:c"] });
  const all = weights(home), d = weight(all, "effect:d", "documentary"), list = ["c", "b", "e", "f", "g", "h"].map((name) => ({ name }));
  assert(d > 0.1 && d < 0.2, "the whole video shares a little credit");
  const order = (past) => rank(list, { key: (x) => `effect:${x.name}`, past }, all, "documentary").map((x) => x.name);
  assert.equal(order(() => 0)[0], "b");
  assert(!order(() => 0).includes("c"), "disliked again and again: no longer offered");
  assert.notEqual(order((x) => (x.name === "b" ? 200 : 0))[0], "b");
  const loved = { any: Object.fromEntries(["a", "b", "c", "d", "e"].map((x) => [`effect:${x}`, 0.5])) };
  assert.equal(rank(["a", "b", "c", "d", "e", "new"].map((name) => ({ name })), { key: (x) => `effect:${x.name}` }, loved)[3].name, "new");
  assert.equal(soundKey("photo-on-desk-3"), "sound:photo-on-desk");
  assert.match(sayTaste(home, "documentary"), /They like in documentary videos: effect b .*Less of: effect c/);
  rmSync(home, { recursive: true, force: true });
  console.log("taste: ok");
}

// stock: only what anyone may use, and sharp enough
{
  const { commons, free } = await import("./stock.mjs");
  assert(["Public domain", "CC0", "CC BY 4.0", "CC BY-SA 3.0"].every(free) && !["CC BY-NC 2.0", "CC BY-ND 4.0", "Fair use", ""].some(free));
  const p = (pageid, mime, width, licence) => ({ pageid, index: pageid, title: `File:Room ${pageid}.jpg`, imageinfo: [{ mime, width, url: "u", extmetadata: { LicenseShortName: { value: licence }, Artist: { value: "<a href='x'>Ann</a>" } } }] });
  const got = commons({ query: { pages: { a: p(2, "image/jpeg", 3000, "CC0"), b: p(1, "image/jpeg", 400, "CC0"), c: p(3, "image/jpeg", 3000, "Fair use"), d: p(4, "image/svg+xml", 3000, "CC0") } } });
  assert.deepEqual(got.map((x) => [x.id, x.by]), [["commons:2", "Ann"]]);
  const { ass, credits } = await import("./draft.mjs");
  const owed = credits([{ file: "broll/a.jpg", start: 1, end: 3 }, { file: "broll/b.mp4", start: 3, end: 5 }], '- broll/a.jpg: "Aisle, by night" by Ann Lee, CC BY-SA 2.0, https://x\n- broll/b.mp4: "Old" by Prelinger Archives, Public domain, https://y\n');
  assert.deepEqual(owed, [{ text: "Ann Lee, CC BY-SA 2.0", start: 1, end: 3, place: "credit" }]);
  assert(/\\an3\\pos\(1884,1052\).*Ann Lee/.test(ass([], undefined, owed)), "credits sit bottom right");
  console.log("stock: ok");
}

// plan.mjs: a plan is whole, exact and inside the guardrails, and nothing is edited without a yes to that very plan
{
  const { amounts, approve, brief, drift, gate, isApproved, limits, problems, save, taste } = await import("./plan.mjs");
  for (const c of Object.keys(json("references/tags.json").category)) assert.match(brief(c), /Guardrails for/, c);
  const beat = (start, end, x = {}) => ({ start, end, say: "Look at this", picture: "screen", show: "the Export button, cropped", text: "none", motion: "still", move: "none", sound: "none", music: "none", out: "cut", why: "proves it works", ...x });
  const plan = { category: "commentary", goal: "try it", sections: [{ name: "Hook", start: 0, end: 6, job: "show the result" }], beats: [beat(0, 3), beat(3, 6)] };
  assert.deepEqual(problems(plan), []);
  const wrong = (x) => problems({ ...plan, ...x }).join();
  assert.match(wrong({ beats: [beat(0, 3), beat(4, 6)] }), /starts at 4s/);
  assert.match(wrong({ beats: [beat(0, 3, { sound: "" }), beat(3, 6)] }), /sound is empty/);
  assert.match(wrong({ beats: [beat(0, 3, { show: "some b-roll" }), beat(3, 6)] }), /too vague/);
  assert.match(wrong({ beats: [beat(0, 3, { text: "one two three four five six seven" }), beat(3, 6)] }), /7 words on screen/);
  assert.match(wrong({ beats: [beat(0, 6)] }), /hook has to land/);
  // less is more: repeats and crowding are shown to be judged, never refused
  assert.deepEqual(problems({ ...plan, beats: [beat(0, 3, { move: "Page flight", big: "the reveal" }), beat(3, 6, { move: "page flight" })] }), [], "a principle, not a block");
  assert.match(wrong({ beats: [beat(0, 3, { move: "page flight", big: "it looks cool" }), beat(3, 6)] }), /too vague/);
  assert.doesNotMatch(wrong({ beats: [beat(0, 3), beat(3, 40, { picture: "face" })] }), /changes of picture/, "calm is allowed");
  const said = taste({ beats: [beat(0, 2, { move: "page zoom" }), beat(2, 4, { move: "flight", big: "the reveal" }), beat(4, 6, { move: "page zoom" }), beat(6, 8, { move: "none" })] }).join("\n");
  assert.match(said, /0:02 flight, because the reveal[^]*"page zoom" 2 times, at 0:00, 0:04[^]*No calm next to: 0:02 flight[^]*Calm for 25%/);
  // the middle is the default, and a person can go up or down
  assert.match(brief("podcast"), /Just right[^]*- zooms: a quick jump/);
  assert.match(brief("podcast", { amount: { zooms: "lot" } }), /- zooms: they want a lot[^]*- sounds: one on each/);
  for (const [n, say] of [[4, "low side"], [30, "middle"], [58, "high side"]]) assert.match(taste({ category: "commentary", beats: Array.from({ length: n }, (_, i) => beat((i * 120) / n, ((i + 1) * 120) / n)) }).join(), new RegExp(`Cuts: \\d+ a minute, (on|in) the ${say}`));
  assert.match(brief("podcast"), /Opening: Fast in nine/);
  const paced = (...at) => taste({ beats: at.map((t, i) => beat(t, at[i + 1] ?? 40)) }).join();
  assert.match(paced(0, 10, 20, 30), /no quicker than the rest/);
  assert.doesNotMatch(paced(0, 2, 4, 6, 8, 20, 30), /no quicker/);
  assert(limits("podcast", { amount: "lot" }).pace[1] > limits("podcast").pace[1]);
  assert.deepEqual(amounts("lot", { zooms: "little" }).zooms, "little");
  assert.throws(() => amounts({ zooms: "tons" }), /amount is/);
  assert.match(drift(plan, { graphics: [1, 2, 3].map(() => ({ kind: "list" })) }, 6).join(), /same "list" graphic 3 times/);
  assert.equal(limits("podcast", { limits: { hold: 30 } }).hold, 30, "their own limits win");
  assert.match(drift({ ...plan, beats: [beat(0, 6, { picture: "graphic" })] }, { sfx: [1, 2, 3], shots: [], graphics: [] }, 6).join(), /3 sound effects.*edit has none/);
  const dir = mkdtempSync(join(tmpdir(), "plan-"));
  assert.throws(() => gate(dir), /Plan first/);
  assert.match(save(dir, { ...plan, title: "<b>" }), /Wait for a yes/);
  assert(readFileSync(join(dir, "storyboard.html"), "utf8").includes("&lt;b&gt;"));
  assert.throws(() => gate(dir), /not approved/);
  approve(dir);
  gate(dir);
  save(dir, { ...plan, goal: "something else" });
  assert(!isApproved(dir), "a changed plan needs a new yes");
  rmSync(dir, { recursive: true, force: true });
  console.log("plan: ok");
}

// feedback.mjs: a clipped word is caught, and a fixed name is remembered
{
  const { faults, rename } = await import("./feedback.mjs");
  const words = [{ word: "hello", start: 1, end: 2 }];
  assert.match(faults([{ start: 1.5, end: 3 }], words, null, 5)[0], /inside the word/);
  assert.deepStrictEqual(faults([{ start: 3, end: 4 }], words, null, 5), []);
  const home = mkdtempSync(join(tmpdir(), "fb-"));
  const heard = [{ word: "Wisper." }];
  rename(home, heard, [{ from: "wisper", to: "Wispr" }]);
  assert.equal(heard[0].word, "Wispr.");
  assert.equal(rename(home, [{ word: "wisper" }]), 1);
  rmSync(home, { recursive: true, force: true });
  console.log("feedback: ok");
}

// draft.mjs: text holds across a join without fading twice, grades take numbers only
{
  const { part, grade, sound, cues, tune } = await import("./draft.mjs");
  const p = part([10, 15], [], { text: [{ text: "Hi", start: 8, end: 12 }] });
  assert.deepStrictEqual([p.text[0].fadeIn, p.text[0].start], [0, 0]);
  assert.equal(grade({ gamma: "1,movie=x" }), "");
  assert.throws(() => grade("neon"));
  assert.throws(() => sound("nope"), /Included: click/);
  // their own pack: the hit lands on the moment, silence is skipped, a cut-out moment takes its sound with it
  const was = process.env.PLAN_TO_VIDEO_HOME, dir = process.env.PLAN_TO_VIDEO_HOME = mkdtempSync(join(tmpdir(), "sfx-"));
  mkdirSync(join(dir, "sfx"));
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "aevalsrc='if(gte(t,2.5),sin(6283*t),0)':s=48000:d=3", join(dir, "sfx", "rise.wav")]);
  writeFileSync(join(dir, "sfx", "sfx.json"), JSON.stringify({ sounds: [{ file: "rise.wav", name: "dark-riser", kind: "riser", group: "motion", feel: ["cinematic"], energy: 3, when: "Build into a reveal", trim: 0.5, hit_s: 2, length_s: 2.5, gain_db: -6 }, { file: "x.wav", name: "pop" }] }));
  const kept = [[0, 4], [5, 9]], to = retime(kept);
  assert.deepEqual(cues([{ name: "dark-riser", at: 6 }, { name: "pop", at: 4.5 }, { name: "dark-riser", at: 1, volume: 1 }], kept, to).map((x) => [x.at, x.trim, x.volume]), [[3, 0.5, 0.2255], [0, 1.5, 0.5012]]);
  assert.throws(() => sound("riser"), /Close: dark-riser/);
  assert.match(sound("pop").file, /assets/);
  // their songs go by name, and one without its audio says so
  mkdirSync(join(dir, "music"));
  writeFileSync(join(dir, "music", "a.wav"), "");
  writeFileSync(join(dir, "music", "music.json"), JSON.stringify({ tracks: [{ name: "here", file: "a.wav", credit: "By A" }, { name: "not-yet" }] }));
  assert.deepEqual(tune("here", dir, dir), { file: join(dir, "music", "a.wav"), lufs: -38, credit: "By A" });
  assert.throws(() => tune("not-yet", dir, dir), /no audio file yet/);
  // rendered: the beep starts at 5s in the finished video although the riser began before the join, and no picture is redrawn
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=s=160x90:r=30:d=9", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-shortest", join(dir, "take.mp4")]);
  writeFileSync(join(dir, "words.json"), JSON.stringify({ words: [] }));
  const draw = (sfx) => (writeFileSync(join(dir, "cuts.json"), JSON.stringify({ source: "take.mp4", transcript: "words.json", cuts: [{ start: 4, end: 5 }], music: "none", sfx })), execFileSync(process.execPath, [join(import.meta.dirname, "draft.mjs"), "cuts.json"], { cwd: dir, encoding: "utf8" }));
  draw([]);
  assert.match(draw([{ name: "dark-riser", at: 6 }]), /2 parts, 0 rendered, 2 reused/);
  const wave = execFileSync("ffmpeg", ["-v", "error", "-i", join(dir, "draft.mp4"), "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], { maxBuffer: 1 << 26 });
  const first = Array.from({ length: wave.length / 2 }, (_, i) => Math.abs(wave.readInt16LE(i * 2))).findIndex((v) => v > 1000) / 8000;
  assert(Math.abs(first - 5) < 0.03, `the hit landed at ${first}`);
  if (was === undefined) delete process.env.PLAN_TO_VIDEO_HOME; else process.env.PLAN_TO_VIDEO_HOME = was;
  rmSync(dir, { recursive: true, force: true });
  console.log("edit extras: ok");
}

// a style mix: a genre as the base, borrowed parts, liked details; private notes stay private and nothing unknown gets in
{
  const { direction, genres, saveMix } = await import("./mix.mjs");
  const home = mkdtempSync(join(tmpdir(), "mix-"));
  mkdirSync(join(home, "library"));
  writeFileSync(join(home, "library", "liked-fast.md"), "# My fast one\n\nBursts, then holds.");
  const list = genres(home), doc = list.find((g) => g.id === "documentary");
  assert(doc.videos >= 3 && doc.styles.every((s) => s.videos >= 3 || s.id === "documentary/raw-canvas") && list.at(-1).mine);
  assert(!JSON.stringify(genres(join(home, "none"))).includes("My fast one"));
  const text = direction(saveMix(home, { base: "documentary", borrow: [{ part: "sound", from: "animation" }, { part: "pacing", from: "mine/liked-fast" }], likes: [{ note: "numbers count up" }] }, home), home);
  assert(/Never rebuild one video/.test(text) && /Bursts, then holds/.test(text) && /numbers count up/.test(text) && !/^pacing:/m.test(text));
  assert(text.length < 4000, `${text.length} characters is too much to hand over`);
  for (const bad of [{ base: "nope" }, { base: "../../x" }, { base: "documentary", borrow: [{ part: "all", from: "animation" }] }]) assert.throws(() => saveMix(home, bad, home));
  rmSync(home, { recursive: true, force: true });
  console.log("mix: ok");
}

// a style with its own templates: found, explained and run through the MCP, and only what is inside it can run
{
  const { command, guide, kit, page } = await import("./kits.mjs");
  const { genres, saveMix, direction } = await import("./mix.mjs");
  const { search } = await import("./library.mjs");
  const home = mkdtempSync(join(tmpdir(), "kit-")), dir = join(home, "styles", "wall");
  mkdirSync(join(dir, "kit"), { recursive: true });
  writeFileSync(join(home, "out.mjs"), "");
  writeFileSync(join(dir, "kit", "GUIDE.md"), "---\nname: wall\n---\nRun DO plan.");
  writeFileSync(join(dir, "kit", "make.mjs"), "console.log(process.cwd(), ...process.argv.slice(2))");
  writeFileSync(join(dir, "style.json"), JSON.stringify({ name: "Paper wall", about: "A speaker in front of papers.", genre: "Documentary", category: "documentary", needs: "a filmed interview.", parts: ["paper wall"], guide: "kit/GUIDE.md", run: "kit/make.mjs" }));
  const k = kit(home, "wall"), [cmd, args] = command(k, ["plan", "a b; exit"], "python");
  assert.match(execFileSync(cmd, args, { cwd: home, encoding: "utf8" }), /plan a b; exit/);
  assert(/real templates/.test(guide(k)) && /Run DO plan/.test(guide(k)) && !/name: wall/.test(guide(k)));
  for (const bad of ["kit/../../../out.mjs", "kit/GUIDE.md", "kit/none.mjs"]) assert.throws(() => command(k, [bad], "python"));
  assert.throws(() => page(k, "../../out.mjs"), /outside/);
  assert.throws(() => kit(home, "../wall"), /no style called/);
  assert.equal(genres(home).find((g) => g.id === "mine/wall").genre, "Documentary");
  assert.match(direction(saveMix(home, { base: "mine/wall" }, home), home), /in_style with id "wall"/);
  assert.equal(search("paper wall", fileURLToPath(new URL(".", import.meta.url)), home)[0].title, "Paper wall");
  rmSync(home, { recursive: true, force: true });
  console.log("kits: ok");
}

// quoted words become a cut that ends where the kept speech begins
{
  const { find } = await import("./mcp.mjs");
  const w = ["so", "that's", "So,", "that's", "eight"].map((word, i) => ({ word, start: i, end: i + 0.5 }));
  assert.deepStrictEqual(find(w, { words: "so that's", near: 0 }), { start: 0, end: 1.92, words: "so that's" });
  assert.throws(() => find(w, { words: "nine", near: 0 }), /not in/);
  console.log("drop: ok");
}

// graphics fill in a person's style, refuse what will not fit, and b-roll plays on through a cut in the voice
{
  const { valid, theme, page, dust } = await import("./graphics.mjs");
  const { lines, part, windowBox } = await import("./draft.mjs");
  const { propose, retime } = await import("./cut.mjs");
  const { when } = await import("./mcp.mjs");
  const { readable } = await import("./feedback.mjs");
  assert.throws(() => valid({ kind: "list", items: [] }), /1 to 5 items/);
  assert.throws(() => valid({ kind: "title", text: "x".repeat(80) }), /shorter/);
  // a photo fills the frame from its first close view to its last, and never shows past its own edge
  assert.throws(() => valid({ kind: "photo", file: "a.png", spot: [2, 0] }), /spot/);
  const photo = page([{ kind: "photo", src: "a.png", ratio: 1.25, length: 6, spot: [0.95, 0.4], close: 0.2 }], theme({}, tmpdir())).html;
  const [, px, py, pz] = photo.match(/translate\((-?[\d.]+)px,(-?[\d.]+)px\) scale\(([\d.]+)\)/).map(Number);
  assert(pz === 5 && px >= 1920 - 1920 * pz && px <= 0 && py <= 0 && py >= 1080 - 1536 * pz);
  assert.throws(() => valid({ kind: "callout", file: "a.png", items: [{ text: "Export", spot: [2, 0] }] }), /spot/);
  // grain goes over animations, but behind the window round a recording; two in a row differ, and a new one leaves the far ones as they were
  const cards = ["a", "b", "c", "d", "e", "f"].map((text) => ({ kind: "title", text, length: 2 })), grainy = dust([...cards, { kind: "window", length: 2 }], "grain", "nowhere");
  assert(grainy.slice(0, 6).every((g, i, all) => g.dust && (!i || g.dust.pick !== all[i - 1].dust.pick)));
  const framed = page([{ ...grainy[6], title: "", box: { x: 300, y: 200, w: 900, h: 500 } }], theme({}, "nowhere")).html;
  assert(framed.indexOf('class="clip dust"') < framed.indexOf('class="win"'));
  assert.deepEqual(dust([{ kind: "title", text: "new", length: 2 }, ...cards], "grain", "nowhere").at(-1), grainy[5]);
  assert.match(page(grainy.slice(0, 1), theme({}, "nowhere")).html, /class="clip dust"/);
  assert.throws(() => dust(cards, "lost", "nowhere"), /no overlay called lost/);
  const S = theme({ colors: { anchor: "#A64DFF" }, background: "dots" }, "nowhere");
  const { html, frames } = page([{ kind: "title", text: "<script>", length: 60 }], S);
  assert(html.includes("&lt;script&gt;") && html.includes("#A64DFF"));
  const ring = (shape) => page([{ kind: "callout", src: "a.png", length: 6, items: [{ text: "One", spot: [0.9, 0.5] }, { text: "Two", spot: [0.8, 0.5] }] }], S, shape).html.match(/class="name"[^>]*top:([\d.]+)px/g).map((x) => +x.match(/top:([\d.]+)/)[1]);
  assert(Math.abs(ring("wide")[1] - ring("wide")[0]) >= 200, "names never sit on top of each other");
  assert(frames[0] < 200, "a still graphic is drawn once and looped, not drawn for a minute");
  const kept = [[0, 10], [20, 30]];
  const after = part([20, 30], [], { shots: [{ file: "b.mp4", start: 5, end: 25, in: 1 }] }, retime(kept)).shots[0];
  assert.deepStrictEqual([after.start, after.end, after.from], [0, 5, 6]);
  const box = windowBox(16 / 9, "wide");
  assert(Math.abs(box.w / box.h - 16 / 9) < 0.01);
  const w = (text, at) => text.split(" ").map((word, i) => ({ word, start: at + i * 0.3, end: at + i * 0.3 + 0.25 }));
  const short = lines(w("Here is the first try at it now", 0), 24).map((l) => l.text);
  assert.equal(short.length, 2);
  assert(Math.abs(short[0].length - short[1].length) < 8, "caption lines are balanced");
  const words = [...w("We built this one for you.", 1), ...w("Something else is said in here today.", 60), ...w("And we built this one for you.", 90)];
  assert.equal(propose({ words, silences: [], duration: 100 }).maybe.find((m) => m.again)?.again, 90);
  assert.equal(when(words, "60 said in here"), 60.85);
  assert.throws(() => when(words, "soon"), /not a time/);
  assert.match(readable({ cuts: [], graphics: [{ kind: "title", text: "six words that take some time", start: 1, end: 2 }] }, 10)[0], /to read/);
  console.log("graphics: ok");
}

// studio.mjs: a note lands on the right second of the recording and the right layer, reaches the AI once, and strangers stay out
{
  const { layers } = await import("./draft.mjs");
  const { add, fresh, notes, open } = await import("./studio.mjs");
  const dir = mkdtempSync(join(tmpdir(), "studio-")), kept = [[1, 3], [6, 10]];
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=s=320x180:r=30:d=6", "-f", "lavfi", "-i", "sine=d=6", join(dir, "draft.mp4")]);
  const made = layers({ graphics: [{ kind: "title", text: "Hello", start: 2, end: 7 }], music: "calm.mp3" }, [{ word: "Hi.", start: 1, end: 1.5 }], kept);
  assert.deepEqual(made.layers.graphics, [{ label: "Hello", start: 1, end: 3 }]);
  assert.equal(made.layers.music[0].end, 6);
  // the window works its timeline out from the edit
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=s=320x180:r=30:d=10", "-f", "lavfi", "-i", "sine=d=10", "-shortest", join(dir, "take.mp4")]);
  writeFileSync(join(dir, "transcript.json"), JSON.stringify({ source: "take.mp4", duration: 10, words: [{ word: "Hi.", start: 1, end: 1.5 }] }));
  writeFileSync(join(dir, "transcript.cuts.json"), JSON.stringify({ source: "take.mp4", transcript: "transcript.json", cuts: [{ start: 0, end: 1 }, { start: 3, end: 6 }], maybe: [], graphics: [{ kind: "title", text: "Hello", start: 2, end: 7 }] }));
  const url = await open(dir, false), post = (headers, to = url) => fetch(`${to}notes`, { method: "POST", headers, body: JSON.stringify({ at: 2.5, layer: "graphics", item: 0, area: [0.1, 0.1, 0.5, 0.5], text: "bigger" }) });
  assert.equal((await post({ origin: "https://example.com" })).status, 403);
  assert.equal((await post({}, url.replace(/\/\w+\/$/, "/guess/"))).status, 403);
  assert.equal(fresh(dir).length, 0);
  const sent = await post({});
  assert.equal(sent.status, 200, await sent.text());
  const got = await notes(dir, { wait: true });
  assert.match(got.text, /6.5s in the recording.*graphics\[0\] "Hello".*bigger/);
  assert.equal(got.images.length, 1);
  assert.match(await notes(dir, { done: [{ id: 1, reply: "Done" }] }), /No new notes/);
  assert.throws(() => add(dir, { at: 1, text: " " }), /empty/);
  // the live view plays the recording itself, by number: nothing outside the edit can be asked for
  const view = await (await fetch(`${url}scene`)).json();
  assert.deepEqual([view.seconds, view.spans.length, view.source], [6, 2, "clip/0"]);
  assert.equal((await fetch(url + view.source, { headers: { range: "bytes=0-9" } })).headers.get("content-length"), "10");
  assert.equal((await fetch(`${url}clip/99`)).status, 400);
  rmSync(dir, { recursive: true, force: true });
  console.log("studio: ok");
}

// tweak.mjs: a button press becomes the right edit, and an imported style keeps only safe settings
{
  const { change, clean } = await import("./tweak.mjs");
  const c = { graphics: [{ kind: "count", start: 6, end: 9, items: [{ at: 7 }] }] };
  assert.deepEqual(change(c, [[0, 1], [3, 10]], { op: "move", layer: "graphics", item: 0, at: 2 }).graphics[0], { kind: "count", start: 4, end: 7, items: [{ at: 5 }] });
  assert.deepEqual(change(c, [[0, 10]], { op: "delete", layer: "graphics", item: 0 }), { graphics: [] });
  assert.throws(() => change(c, [[0, 10]], { op: "delete", layer: "text", item: 0 }), /gone/);
  assert.deepEqual(clean({ colors: { ink: "#ffffff", bad: "url(x)" }, font: "<script>", weight: 700 }), { colors: { ink: "#ffffff" }, weight: 700 });
  assert.deepEqual(change({ text: [{ text: "a", start: 1, end: 3 }] }, [[0, 10]], { op: "duplicate", layer: "text", item: 0 }).text[1], { text: "a", start: 3, end: 5 });
  assert.deepEqual(change({ hidden: ["text"] }, [[0, 10]], { op: "hide", layer: "sfx", on: true }), { hidden: ["text", "sfx"] });
  assert.deepEqual(change({ text: [{ text: "a", start: 1, end: 3 }] }, [[0, 10]], { op: "adjust", layer: "text", item: 0, set: { scale: 500, x: 0, opacity: "1;drop" } }).text[0].adjust, { scale: 200 });
  assert.deepEqual(change({ shots: [{ file: "a.mp4", start: 1, end: 3 }] }, [[0, 10]], { op: "adjust", layer: "shots", item: 0, set: { cropL: 25, cropB: 99 } }).shots[0].adjust, { cropL: 25, cropB: 90 });
  assert.deepEqual(change({ frames: [{ start: 0, end: 6, adjust: { scale: 115 } }] }, [[0, 10]], { op: "adjust", layer: "camera", from: 2, until: 4, reset: true }).frames.map((f) => [f.start, f.end]), [[0, 2], [4, 6]]);
  console.log("tweak: ok");
}

// fill.mjs: the parts chosen for a close look never overlap, and always hold an ordinary stretch
{
  const { choose, spread, entries, standout } = await import("./fill.mjs");
  assert.deepEqual(entries('<title>Short videos</title><entry><yt:videoId>5QdymRpOLtI</yt:videoId><title>Dogs &amp; cats</title><author><name>nature video</name></author><media:statistics views="70"/></entry>'), [{ id: "5QdymRpOLtI", title: "Dogs & cats", creator: "nature video", views: 70 }]);
  assert.deepEqual(standout([{ id: "a", views: 5 }, { id: "b", views: 90 }, { id: "c", views: 6 }]).map((e) => [e.id, e.usual]), [["b", 6], ["c", 6], ["a", 6]]);
  assert.deepEqual(spread({ seconds: 58 }), [{ kind: "the whole video", from: 0, to: 58 }]);
  for (const [seconds, effects] of [[320, ""], [4627, ""], [1522, "popup at 0:34, timer at 1:00, name tags at 1:10, a map at 14:02, wrong at 99:59"]]) {
    const all = spread({ seconds, effects });
    assert.deepEqual([all[0].from, all[0].to], [0, 30], "the opening is always in");
    assert.equal(all.reduce((sum, c) => sum + c.to - c.from, 0), 180);
    assert.ok(all.every((c, i) => c.to <= seconds && (!i || c.from >= all[i - 1].to)), "moments stay inside the video and do not overlap");
    if (effects) assert.ok(all.some((c) => c.from === 837) && all.some((c) => c.from === 30), "the moments the look named come first");
  }
  assert.deepEqual(choose({ seconds: 90, best: [], plain: 10 }), [{ kind: "the whole video", from: 0, to: 90 }]);
  assert.deepEqual(choose({ seconds: 600, best: [{ at: 40 }, { at: 200 }, { at: 400 }], plain: 300 }, "intro").map((c) => c.to - c.from), [60, 20, 20, 20]);
  const parts = choose({ seconds: 842, best: [{ at: 20 }, { at: 200 }, { at: 210 }, { at: 840 }], plain: 205 }).sort((a, b) => a.from - b.from);
  assert.equal(parts.length, 4);
  assert(parts.every((p, i) => p.to <= 842 && (!i || p.from >= parts[i - 1].to)));
  assert(parts.some((p) => p.kind === "an ordinary stretch"));
  console.log("fill: ok");
}
// the planning side of the window: only its own block of brief.md changes, and footage never lands on another file
{
  const dir = mkdtempSync(join(tmpdir(), "planning-"));
  writeFileSync(join(dir, "brief.md"), "# Brief\nwritten by the AI\n");
  planChange(dir, { op: "brief", brief: { what: "a demo" } });
  planChange(dir, { op: "brief", brief: { viewer: "beginners" } });
  const md = readFileSync(join(dir, "brief.md"), "utf8");
  assert(md.includes("written by the AI") && md.includes("a demo") && md.split("studio window: start").length === 2);
  assert.equal((await upload(dir, "../take.mp4", Readable.from("a"))).name, "_take.mp4");
  assert.equal((await upload(dir, "../take.mp4", Readable.from("b"))).name, "_take 2.mp4");
  await assert.rejects(upload(dir, "final.mp4", Readable.from("c")));
  rmSync(dir, { recursive: true, force: true });
  console.log("planning: ok");
}
// speed and transitions: times after a 2x stretch move with it, a transition keeps the length and redoes two parts only
{
  const { layers } = await import("./draft.mjs");
  const { original } = await import("./studio.mjs");
  const kept = keeps([{ start: 4, end: 5 }, { start: 8, end: 9 }], 12, 30, [{ start: 0, end: 4, rate: 2 }]);
  assert.deepEqual(kept, [[0, 4, 2], [5, 8], [9, 12]]);
  const made = layers({ sfx: [{ name: "pop", at: 6 }] }, [{ word: "Hi.", start: 6, end: 6.5 }], kept);
  assert.equal(made.layers.sfx[0].start, 3);
  assert.equal(made.layers.captions[0].start, 3);
  assert.equal(original(kept, 3), 6);

  const dir = mkdtempSync(join(tmpdir(), "move-"));
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=12", "-f", "lavfi", "-i", "sine=d=12", join(dir, "take.mp4")]);
  writeFileSync(join(dir, "words.json"), JSON.stringify({ words: [] }));
  const list = { source: "take.mp4", transcript: "words.json", cuts: [{ start: 4, end: 5 }, { start: 8, end: 9 }], music: "none" };
  const run = (more) => {
    writeFileSync(join(dir, "cuts.json"), JSON.stringify({ ...list, ...more }));
    const out = execFileSync(process.execPath, [join(import.meta.dirname, "draft.mjs"), "cuts.json"], { cwd: dir, env: { ...process.env, PLAN_TO_VIDEO_HOME: dir }, encoding: "utf8" });
    return { out, long: probe(join(dir, "draft.mp4")).duration };
  };
  const plain = run({});
  for (const kind of ["dissolve", "zoom", "swipe", "shake"]) {
    const done = run({ transitions: [{ at: 4, kind }] });
    assert.match(done.out, /3 parts, 2 rendered, 1 reused/, kind);
    assert(Math.abs(done.long - plain.long) < 0.05, `${kind} changed the length`);
  }
  assert(Math.abs(run({ speed: [{ start: 0, end: 4, rate: 2 }] }).long - (plain.long - 2)) < 0.1);
  rmSync(dir, { recursive: true, force: true });
  console.log("speed and transitions: ok");
}
// speed parts keep lips and sound together, a picked style leaves their own choices, a cut put back drops its transition
{
  const { tweak } = await import("./tweak.mjs");
  const { edit } = await import("./mcp.mjs");
  const dir = mkdtempSync(join(tmpdir(), "sync-")), home = process.env.PLAN_TO_VIDEO_HOME;
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=black:s=160x90:r=30:d=20,drawbox=c=white:t=fill:enable='lt(mod(t,2),0.2)'", "-f", "lavfi", "-i", "aevalsrc='if(lt(mod(t,2),0.2),sin(6283*t),0)':s=48000:d=20", join(dir, "take.mp4")]);
  writeFileSync(join(dir, "words.json"), JSON.stringify({ duration: 20, words: [] }));
  const speed = Array.from({ length: 9 }, (_, i) => ({ start: 2 * i + 0.4, end: 2 * i + 1.37, rate: 1.3 }));
  writeFileSync(join(dir, "transcript.cuts.json"), JSON.stringify({ source: "take.mp4", transcript: "words.json", cuts: [], maybe: [], music: "none", speed }));
  execFileSync(process.execPath, [join(import.meta.dirname, "draft.mjs"), "transcript.cuts.json"], { cwd: dir, env: { ...process.env, PLAN_TO_VIDEO_HOME: dir } });
  const read = (args) => execFileSync("ffmpeg", ["-v", "error", "-i", join(dir, "draft.mp4"), ...args, "-"], { maxBuffer: 1 << 28 });
  const bright = read(["-vf", "scale=1:1,format=gray", "-f", "rawvideo"]), wave = read(["-vn", "-ac", "1", "-ar", "8000", "-f", "s16le"]);
  const rises = (on, n, step) => Array.from({ length: n }, (_, i) => i).filter((i) => on(i) && !on(i - 1)).map((i) => i * step);
  const flashes = rises((i) => i >= 0 && bright[i] > 128, bright.length, 1 / 30);
  const loud = (i) => i >= 0 && Array.from({ length: 80 }, (_, j) => i * 80 + j).some((j) => j * 2 < wave.length && Math.abs(wave.readInt16LE(j * 2)) > 4000);
  const beeps = rises(loud, Math.floor(wave.length / 160), 0.01);
  assert.equal(beeps.length, flashes.length);
  const worst = Math.max(...flashes.map((t, i) => Math.abs(t - beeps[i] - (flashes[0] - beeps[0]))));
  assert(worst < 0.012, `sound slips ${Math.round(worst * 1000)} ms against the picture`);

  process.env.PLAN_TO_VIDEO_HOME = dir;
  writeFileSync(join(dir, "style.json"), JSON.stringify({ colors: { ground: "#000000" }, rules: ["no zooms"], captionFont: "Geist", music: "mine.mp3", screen: "window" }));
  writeFileSync(join(dir, "transcript.cuts.json"), JSON.stringify({ source: "take.mp4", transcript: "words.json", cuts: [{ start: 4, end: 5 }], maybe: [], transitions: [{ at: 4, kind: "zoom" }] }));
  edit(dir, { remove: [0] });
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "transcript.cuts.json"), "utf8")).transitions, []);
  rmSync(join(dir, "transcript.cuts.json"));
  await tweak(dir, { op: "style", name: "warm-paper" });
  await tweak(dir, { op: "style", name: "calm-dark" });
  const now = JSON.parse(readFileSync(join(dir, "style.json"), "utf8"));
  assert.deepEqual([now.rules, now.captionFont, now.music, now.screen], [["no zooms"], "Geist", "mine.mp3", "window"]);
  assert.notEqual(now.colors.ground, "#000000");
  assert.equal(JSON.parse(readFileSync(join(dir, "style.original.json"), "utf8")).colors.ground, "#000000");
  if (home === undefined) delete process.env.PLAN_TO_VIDEO_HOME;
  else process.env.PLAN_TO_VIDEO_HOME = home;
  rmSync(dir, { recursive: true, force: true });
  console.log("sync, style and leftovers: ok");
}
// text edited by hand: a subtitle line, its look, a title and a graphic's words all reach the files the renderer draws, and undo
{
  const { change } = await import("./tweak.mjs");
  const { ass, respell } = await import("./draft.mjs");
  const { edit } = await import("./mcp.mjs");
  const dir = mkdtempSync(join(tmpdir(), "words-")), heard = [{ word: "Helo", start: 1, end: 1.4 }, { word: "there.", start: 1.5, end: 2 }];
  assert.deepEqual(respell(heard, [{ start: 0.9, end: 2.1, text: "Hello there." }]).map((w) => w.word), ["Hello", "there."]);
  assert.equal(respell(heard, [{ start: 0.9, end: 2.1, text: "Hello" }]).length, 1);
  const drawn = ass([{ start: 0, end: 1, text: "Hi" }], { font: "Arial", colour: "&H00FFFFFF" }, [{ text: "T", colour: "#112233", font: "Impact", start: 0, end: 1 }], "wide", { size: 150, colour: "#FF0000", place: "top" });
  assert.match(drawn, /Style: Cap,Arial,87,&H000000FF,.*,8,80,80,44,1/);
  assert.match(drawn, /\\c&H00332211&\\fnImpact/);
  const c = { source: "a.mp4", transcript: "words.json", cuts: [], maybe: [], text: [{ text: "Old", start: 1, end: 2 }], graphics: [{ kind: "list", title: "A", items: [{ text: "one" }], start: 3, end: 5 }] };
  const kept = [[0, 10]];
  assert.deepEqual(change(c, kept, { op: "set", layer: "text", item: 0, text: "New", look: { colour: "#112233", place: "middle" } }).text[0], { text: "New", start: 1, end: 2, colour: "#112233", place: "middle" });
  const g = change(c, kept, { op: "set", layer: "graphics", item: 0, words: { title: "B", items: ["two"] }, look: { size: 140 } }).graphics[0];
  assert.deepEqual([g.title, g.items[0].text, g.size], ["B", "two", 140]);
  writeFileSync(join(dir, "words.json"), JSON.stringify({ duration: 10, words: heard }));
  writeFileSync(join(dir, "transcript.cuts.json"), JSON.stringify(c));
  const said = () => JSON.parse(readFileSync(join(dir, "words.json"), "utf8")).words[0].word;
  edit(dir, { fix: [{ from: "Helo", to: "Hello" }] });
  assert.equal(said(), "Hello");
  edit(dir, { undo: true });
  assert.equal(said(), "Helo");
  rmSync(dir, { recursive: true, force: true });
  console.log("text by hand: ok");
}
// the studio page's script parses: one name declared twice left every control on the page dead
{
  const { Script } = await import("node:vm");
  new Script(`(async () => {${readFileSync(join(import.meta.dirname, "studio.html"), "utf8").match(/<script[^>]*>([\s\S]*)<\/script>/)[1]}\n})`);
  console.log("studio page parses: ok");
}
