// Studies a finished video file: code measures it, the model looks at small sheets of its shots and names them,
// and what was learned is kept as a style. The library gets numbers and notes, never footage, frames or words.
import assert from "node:assert";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { listen } from "./listen.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const save = (f, x) => (mkdirSync(dirname(f), { recursive: true }), writeFileSync(f, `${JSON.stringify(x, null, 2)}\n`));
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70);
const run = (cmd, args) => new Promise((done, fail) => execFile(cmd, args, { maxBuffer: 1 << 28 }, (e, out, err) => (e ? fail(new Error((err || e.message).slice(-600))) : done(out))));

// what a shot can be. Everything after the first three is b-roll: a picture laid over the voice
export const LOOKS = { face: "someone to camera", screen: "a screen recording", both: "a screen with a small face", real: "filmed b-roll", picture: "a photo, page, headline or logo", graphic: "an animated graphic or diagram", text: "mostly words" };
const COVER = ["real", "picture", "graphic", "text"];
const SHEET = 40, ACROSS = 8;
// one short line for each part of the craft, so every style can be compared and followed
export const CRAFT = { hook: "how it starts", pacing: "speed and where it changes", cuts: "how shots join", sfx: "which effects, on what", music: "its job and where it stops", animation: "what moves, how fast, how it settles", text: "words on screen", broll: "what is shown and for how long", colour: "palette and light", camera: "framing and moves" };
const BRIEF = 110; // characters

export const folder = (home, video) => join(home, "studies", `${slug(basename(video).replace(/\.\w+$/, ""))}-${statSync(video).size}`);

// how each shot moves: still, moves all through, or builds (moves, then holds)
export function motion(shots, diffs, rate) {
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  return shots.map(([a, b]) => {
    // the frame at each edge belongs to the cut, not to the movement
    const inside = diffs.slice(Math.ceil(a * rate) + 1, Math.max(Math.ceil(a * rate) + 1, Math.floor(b * rate) - 1)), half = inside.length >> 1;
    if (inside.length < 2) return "short";
    const [first, second] = [mean(inside.slice(0, half)), mean(inside.slice(half))];
    return Math.max(first, second) < 0.35 ? "still" : first > 0.5 && second < first * 0.25 ? "builds" : "moves";
  });
}

// how long the movement in a shot lasts before it settles, from every frame
export function settle(shots, kinds, every, fps) {
  const times = shots.flatMap(([a, b], i) => {
    if (kinds[i] !== "builds") return [];
    const inside = every.slice(Math.ceil(a * fps) + 2, Math.floor(b * fps) - 1), top = Math.max(...inside);
    const moving = inside.flatMap((x, n) => (x >= top * 0.12 ? [n] : []));
    return [(moving.at(-1) - moving[0] + 1) / fps];
  }).sort((x, y) => x - y);
  return times.length ? +times[times.length >> 1].toFixed(2) : null;
}

export async function measure(video, home, transcript) {
  const dir = folder(home, video), t = transcript && json(transcript);
  const m = JSON.parse(await run(process.execPath, [join(ROOT, "measure.mjs"), video, ...(transcript ? ["--transcript", transcript] : []), "--json"]));
  const edges = [0, ...m.cuts.at, m.seconds], shots = edges.slice(1).map((b, i) => [edges[i], b]).filter(([a, b]) => b - a > 0.05);
  const W = 48, H = 27, rate = 6, fps = Math.min(60, m.fps || 30), size = W * H;
  const raw = spawnSync("ffmpeg", ["-v", "error", "-i", video, "-an", "-vf", `fps=${fps},scale=${W}:${H},format=gray`, "-f", "rawvideo", "pipe:1"], { maxBuffer: 2 ** 31 - 1 }).stdout;
  const count = Math.floor(raw.length / size);
  const apart = (f, g) => { let sum = 0; for (let i = 0; i < size; i++) sum += Math.abs(raw[f * size + i] - raw[g * size + i]); return sum / size; };
  const every = Array.from({ length: count }, (_, f) => (f ? apart(f, f - 1) : 0)); // each frame against the one before
  const at = (n) => Math.min(count - 1, Math.round((n * fps) / rate)), diffs = Array.from({ length: Math.floor((count * rate) / fps) }, (_, n) => (n ? apart(at(n), at(n - 1)) : 0));
  const kinds = motion(shots, diffs, rate);
  const facts = { video: basename(video), checked: new Date().toISOString().slice(0, 10), ...m, shots, motion: kinds, frames: count, settles_in: settle(shots, kinds, every, fps) };
  facts.effects = !m.sound ? { trust: "no sound" } : !t ? { trust: "no words yet, so effects cannot be told from speech" } : listen(video, { voice: t.speech ?? t.words.map((w) => [w.start, w.end]), cuts: m.cuts.at, seconds: m.seconds });
  if (t) facts.first_words_at = t.words[0]?.start;
  save(join(dir, "facts.json"), facts);
  return facts;
}

const sheets = (f) => Math.ceil(f.shots.length / SHEET);
export function report(f) {
  const c = f.cuts, e = f.effects, count = (k) => f.motion.filter((x) => x === k).length;
  return [
    `${clock(f.seconds)}, ${f.orientation}, ${f.tags.length}. ${f.words_per_min ? `${f.words_per_min} words a minute.` : "No words measured."}`,
    `Pace: ${c.per_minute} cuts a minute; half the shots under ${c.median_shot}s, longest ${c.longest_shot}s. Cuts a minute in tenths of the video: ${c.curve.join(" ")}`,
    `Movement: ${count("still")} shots still, ${count("builds")} build then hold, ${count("moves")} move all through, ${count("short")} too short to say.${f.settles_in ? ` Movement settles in about ${f.settles_in}s.` : ""}${f.frames ? ` All ${f.frames} frames compared.` : ""}`,
    f.beat?.cuts_on_beat !== undefined ? `Music: about ${f.beat.bpm} beats a minute if it has a steady beat. ${f.beat.cuts_on_beat}% of cuts land on it (${f.beat.by_chance}% would by chance), so it ${f.beat.cuts_on_beat >= Math.max(40, f.beat.by_chance * 2) ? "cuts to the music" : "does not clearly cut to the music"}.` : "",
    f.sound ? `Sound: ${f.sound.loudness_lufs} LUFS; background about ${f.sound.background_below_voice_db} dB under the voice.` : "Sound: none.",
    e.trust === "good"
      ? `Effects, in the ${e.gap_seconds}s between words: ${e.effects.length} (${e.a_minute} a minute): ${["click", "whoosh"].map((k) => `${e.effects.filter((x) => x[1] === k).length} ${k}`).join(", ")}. ${e.cuts_with_a_sound ? `A sound on ${e.cuts_with_a_sound}. ` : ""}First few: ${e.effects.slice(0, 12).map(([t, k]) => `${t}s ${k}`).join(", ") || "none"}. Effects under words are not counted.`
      : `Effects: cannot tell (${e.trust}). Do not describe them unless the person has listened.`,
  ].filter(Boolean).join("\n");
}

export function sheet(video, home, n = 1) {
  const f = json(join(folder(home, video), "facts.json")), from = (n - 1) * SHEET, some = f.shots.slice(from, from + SHEET);
  assert(some.length, `there are ${sheets(f)} sheets`);
  const tile = f.orientation === "vertical" ? 100 : 160;
  // most of the way through, when whatever arrives has arrived
  const inputs = some.flatMap(([a, b]) => ["-ss", Math.max(0, a + (b - a) * 0.7).toFixed(2), "-i", video]);
  const graph = `${some.map((_, i) => `[${i}:v]trim=end_frame=1,scale=${tile}:-2,setsar=1[f${i}]`).join(";")};${some.map((_, i) => `[f${i}]`).join("")}concat=n=${some.length}:v=1,tile=${Math.min(ACROSS, some.length)}x${Math.ceil(some.length / ACROSS)}:padding=4:color=0x444444[o]`;
  const picture = execFileSync("ffmpeg", ["-v", "error", ...inputs, "-filter_complex", graph, "-map", "[o]", "-frames:v", "1", "-q:v", "5", "-f", "mjpeg", "-"], { maxBuffer: 1 << 26 });
  const rows = Array.from({ length: Math.ceil(some.length / ACROSS) }, (_, r) => some.slice(r * ACROSS, (r + 1) * ACROSS).map(([a], i) => `${from + r * ACROSS + i + 1}@${clock(a)}`).join(" "));
  return { image: picture.toString("base64"), text: `Sheet ${n} of ${sheets(f)}. Shots left to right, a row a line:\n${rows.join("\n")}` };
}

// every single frame of one moment, to see how a cut, a move or an effect is really made
export function moment(video, home, t) {
  const file = join(folder(home, video), "facts.json"), f = json(file), fps = Math.min(60, f.fps || 30), start = Math.max(0, t - 0.2);
  assert(t >= 0 && t < f.seconds, `the video is ${f.seconds}s long`);
  const tile = f.orientation === "vertical" ? 100 : 200, across = f.orientation === "vertical" ? 10 : 6, frames = across * 6;
  const picture = execFileSync("ffmpeg", ["-v", "error", "-ss", start.toFixed(3), "-i", video, "-an", "-vf", `fps=${fps},scale=${tile}:-2,setsar=1,tile=${across}x6:padding=4:color=0x444444`, "-frames:v", "1", "-q:v", "5", "-f", "mjpeg", "-"], { maxBuffer: 1 << 26 });
  f.looked = [...new Set([...(f.looked ?? []), +t.toFixed(1)])];
  save(file, f);
  return { image: picture.toString("base64"), text: `Every frame from ${start.toFixed(2)}s, ${(1 / fps).toFixed(3)}s apart, ${across} a row, ${(frames / fps).toFixed(1)}s in all. Moments looked at: ${f.looked.length}.` };
}

// "1-3 8" -> [1, 2, 3, 8]
export const numbers = (s) => String(s).split(/[\s,]+/).filter(Boolean).flatMap((p) => {
  const [, a, b] = p.match(/^(\d+)(?:-(\d+))?$/) ?? [];
  assert(a, `"${p}" is not a shot number or a range like 4-9`);
  return Array.from({ length: Math.max(1, +(b ?? a) - a + 1) }, (_, i) => +a + i);
});

export function name(video, home, looks) {
  const file = join(folder(home, video), "facts.json"), f = json(file), named = (f.looks ??= Array(f.shots.length).fill(null));
  for (const [look, list] of Object.entries(looks)) {
    assert(LOOKS[look], `a look is one of ${Object.keys(LOOKS).join(", ")}`);
    for (const n of numbers(list)) (assert(n >= 1 && n <= named.length, `there is no shot ${n}`), (named[n - 1] = look));
  }
  save(file, f);
  return mix(f);
}

export function mix(f) {
  const left = f.looks.flatMap((l, i) => (l ? [] : [i + 1]));
  if (left.length) return `${f.looks.length - left.length} of ${f.looks.length} shots named. Next unnamed: ${left[0]}.`;
  const time = (test) => f.shots.reduce((n, [a, b], i) => n + (test(f.looks[i], i) ? b - a : 0), 0), share = (t) => Math.round((100 * t) / f.seconds);
  // a run of cover shots is one visit away from the speaker or the screen
  const visits = f.shots.filter((_, i) => COVER.includes(f.looks[i]) && !COVER.includes(f.looks[i - 1])).length, cover = time((l) => COVER.includes(l));
  const first = f.looks.findIndex((l) => COVER.includes(l));
  const moving = (l) => f.looks.flatMap((x, i) => (x === l ? [f.motion[i]] : [])).filter((x) => x !== "short");
  const graphics = moving("graphic");
  return [
    `On screen: ${Object.keys(LOOKS).map((l) => [l, share(time((x) => x === l))]).filter(([, s]) => s).sort((a, b) => b[1] - a[1]).map(([l, s]) => `${l} ${s}%`).join(", ")}.`,
    visits ? `B-roll: ${share(cover)}% of the video, ${visits} visits, about ${(cover / visits).toFixed(1)}s each, one every ${Math.round(f.seconds / visits)}s. First at ${clock(f.shots[first][0])}.` : "B-roll: none.",
    graphics.length ? `Graphics: ${graphics.filter((x) => x === "builds").length} build then hold, ${graphics.filter((x) => x === "moves").length} keep moving, ${graphics.filter((x) => x === "still").length} still.` : "",
  ].filter(Boolean).join("\n");
}

const line = (s) => String(s ?? "").replace(/[\r\n]+/g, " ").trim();
// mine: a private note in their own folder. shared: an entry in the library, new or filled in, which must pass its check.
export function keep(video, home, a) {
  const f = json(join(folder(home, video), "facts.json"));
  assert(f.looks?.every(Boolean), "name every shot first, so the b-roll figures are real");
  assert(a.title && a.creator, "give the title and creator");
  assert((f.looked?.length ?? 0) >= 3, `look at three moments frame by frame first (study with moment): ${f.looked?.length ?? 0} so far`);
  const craft = { ...a.craft };
  if (f.effects.trust !== "good" && !a.person_listened && f.sound) craft.sfx = `Not studied: ${f.effects.trust}`.slice(0, BRIEF);
  for (const [k, what] of Object.entries(CRAFT)) {
    assert(line(craft[k]), `craft.${k} is missing: ${what}. Write "none" if it has none, "not studied" if you cannot tell`);
    assert((craft[k] = line(craft[k])).length <= BRIEF, `craft.${k} is ${craft[k].length} characters: at most ${BRIEF}`);
  }
  assert(!a.url || /^https:\/\/\S+$/.test(a.url), "the link must start with https://");
  const why = (a.why ?? []).map((w) => [w.at, line(w.reason)]);
  for (const [t] of why) assert(t >= 0 && t < f.seconds, `${t}s is outside the video`);
  const n = { ...a.notes };
  if (f.effects.trust !== "good" && !a.person_listened && f.sound) n.sound = `Not studied: ${f.effects.trust}.`;
  if (a.to === "mine") {
    const file = join(home, "library", `liked-${slug(`${a.creator} ${a.title}`)}.md`);
    const text = [
      a.liked_for ? `Liked for: ${line(a.liked_for)}.` : "", n.summary ? line(n.summary) : "", ...Object.entries(craft).map(([k, v]) => `- ${k[0].toUpperCase()}${k.slice(1)}: ${v}`),
      ...report(f).split("\n").slice(1, 2).map((l) => `- ${l}`), ...mix(f).split("\n").map((l) => `- ${l}`),
      why.length ? `- What works: ${why.map(([t, r]) => `${clock(t)} ${r}`).join("; ")}` : "",
      a.borrow?.length ? `- Borrow: ${a.borrow.map(line).join("; ")}` : "", a.avoid?.length ? `- Avoid: ${a.avoid.map(line).join("; ")}` : "",
      "Their saved rules win unless this style is asked for by name. Borrow habits, never copy the video.",
    ].filter(Boolean).join("\n");
    assert(text.length <= 2600, `the note is ${text.length} characters: keep it under 2600`);
    const tags = ["my own personal style liked reference", a.category, f.tags.length, f.orientation, ...Object.values(a.tags ?? {}).flat()].map(line).join(" ");
    const existed = existsSync(file);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `# Style I like: ${line(a.title)} (${line(a.creator)})\ntags: ${tags}\ntypes: ${line(a.category)}\nsource: ${a.url ?? ""}\n\n${text}\n`);
    return `${existed ? "replaced" : "saved"} ${file}`;
  }
  const lib = join(ROOT, "references", "library");
  const known = a.url && readdirSync(lib, { recursive: true }).filter((x) => x.endsWith(".json")).map((x) => join(lib, x)).find((x) => json(x).url === a.url);
  const file = known || join(lib, a.category, `${slug(`${a.creator} ${a.title}`)}.json`), before = existsSync(file) ? readFileSync(file, "utf8") : null, old = before ? JSON.parse(before) : {};
  const entry = {
    ...old, title: old.title ?? a.title, creator: old.creator ?? a.creator, url: a.url ?? old.url ?? null, category: old.category ?? a.category,
    tags: { ...old.tags, ...a.tags, length: [f.tags.length], orientation: [f.orientation] },
    measured: { ...old.measured, seconds: f.seconds, width: f.width, height: f.height, changes_per_min: f.cuts.per_minute, words_per_min: f.words_per_min ?? old.measured?.words_per_min ?? null, loudness_lufs: f.sound?.loudness_lufs ?? null },
    notes: { ...old.notes, ...n }, craft, borrow: a.borrow ?? old.borrow, avoid: a.avoid ?? old.avoid,
    ...(why.length ? { why } : {}), ...(a.picked ? { picked: a.picked } : {}), ...(a.approved ? { approved: new Date().toISOString().slice(0, 10) } : {}),
  };
  save(file, entry);
  try {
    execFileSync(process.execPath, [join(ROOT, "refs.mjs"), "check"], { cwd: ROOT, encoding: "utf8", stdio: "pipe" });
  } catch (e) {
    // put things back: a half filled entry never stays
    if (before) writeFileSync(file, before); else unlinkSync(file);
    throw new Error(`not saved. ${`${e.stdout ?? ""}${e.stderr ?? ""}`.slice(0, 900)}`);
  }
  return `${before ? "filled in" : "added"} ${file}`;
}
