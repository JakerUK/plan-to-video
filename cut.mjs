// Tighten a raw talking recording before the edit is planned. It proposes; you review; then it cuts. docs/CUT.md
//   node cut.mjs recording.mp4 [transcript.json] [--pace calm|medium|tight] [--cuts file.json]
//   node cut.mjs apply transcript.cuts.json
import assert from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// [shortest silence worth cutting, pause left in its place], seconds. Calm is the default: over-cut speech feels hectic.
export const PACES = { calm: [1.2, 0.7], medium: [0.8, 0.45], tight: [0.5, 0.25] };
const FILLER = /^(u+m+|u+h+|uhm+|e+r+m*|a+h+|h+m+|mm+)$/;
const CUE = /^(scratch that|start (that )?(over|again)|let me (start|say|try|do) (that |this )?(over|again))/;
const norm = (w) => w.word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
const r2 = (t) => Math.round(t * 100) / 100;

// Whisper stretches a word over the pause beside it. Pull its edges back to where there is sound.
export const tighten = (words, silences) =>
  words.map((w) => {
    let { start, end } = w;
    for (const [a, b] of silences) {
      if (a <= start + 0.05 && b > start && b < end) start = b;
      if (b >= end - 0.05 && a < end && a > start) end = a;
    }
    return { ...w, start, end };
  });

export function propose({ words: raw, silences, duration, pace = "calm", noises = [] }) {
  assert(PACES[pace], `pace must be one of ${Object.keys(PACES).join(", ")}`);
  const [min, leave] = PACES[pace];
  const words = tighten(raw, silences);
  const said = words.map(norm);
  const cuts = [], maybe = [];
  const add = (list, start, end, reason, from, to, note) =>
    end - start > 0.05 && list.push({ start: r2(start), end: r2(end), reason, words: words.slice(from, to).map((w) => w.word).join(" "), note });
  // where a word really begins: just before the sound does, if there is a pause there
  const onset = (i) => {
    if (i >= words.length) return duration;
    const t = words[i].start;
    const s = silences.find(([a, b]) => t >= a - 0.15 && t <= b + 0.15);
    return s ? Math.max(s[0], s[1] - 0.08) : t;
  };

  // silence: the audio says it is quiet, and no word is hiding in it
  for (const [a, b] of silences) {
    if (b - a < min) continue;
    const first = a < 0.05, last = b > duration - 0.05;
    const start = first ? 0 : a + (last ? leave : leave / 2);
    const end = last ? duration : b - leave / 2;
    const hidden = words.findIndex((w) => w.start >= a + 0.05 && w.end <= b - 0.05);
    if (hidden < 0) add(cuts, start, end, "silence", 0, 0);
    else add(maybe, start, end, "silence", hidden, hidden + 1, "a word is inside this quiet part: it may be soft speech");
  }
  for (let i = 1; i < words.length; i++) {
    const a = words[i - 1].end, b = words[i].start;
    if (b - a >= min && !silences.some(([s, e]) => s < b && e > a))
      add(maybe, a + leave / 2, b - leave / 2, "silence", i - 1, i + 1, "no words here, but not quiet: a breath, a laugh or noise");
  }

  // a spoken correction with no repeated sentence: only ever a suggestion
  const cues = said.map((_, k) => said.slice(k, k + 6).join(" ").match(CUE)?.[0].split(" ").length ?? 0);
  cues.forEach((length, k) => {
    if (!length) return;
    const from = k > 0 && /^(sorry|no|actually|wait)$/.test(said[k - 1]) ? k - 1 : k;
    const next = k + length;
    let start = from;
    for (let o = 0; o < 4 && start === from; o++)
      for (let m = 1; m <= 4; m++)
        if (said[next + o] && said[next + o] === said[from - m] && from - m - o >= 0) { start = from - m - o; break; }
    add(maybe, onset(start), onset(next), "retake", start, next, "spoken correction: check what it replaces");
  });

  // retake: a few words come again soon after. The later take is kept.
  // ponytail: exact word matching misses reworded restarts; the reviewing agent reads the transcript for those
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j <= Math.min(i + 30, words.length - 1); j++) {
      let n = 0;
      while (n < j - i && said[i + n] && said[i + n] === said[j + n]) n++;
      const left = j - i - n; // words of the first take that the second does not repeat
      if (!(n >= 3 && left <= 12 && new Set(said.slice(i, i + n)).size > 1) && !(left === 0 && n >= 1)) continue;
      const stumble = left === 1 && said[j + n]?.startsWith(said[i + n]); // "we can ed, we can edit"
      const cued = cues.slice(i, j).some(Boolean);
      const finished = /[.?!]$/.test(words[j - 1].word);
      const sure = n >= 3 && (left === 0 || stumble || cued) && (cued || !finished);
      add(sure ? cuts : maybe, onset(i), onset(j), "retake", i, j, sure ? undefined : "these words come twice: a retake, or said twice on purpose?");
      i = j - 1;
      break;
    }
  }

  // filler: cut only when a pause lets the join go unheard
  for (let i = 0; i < words.length; i++) {
    const two = `${said[i]} ${said[i + 1]}`;
    if (FILLER.test(said[i])) {
      const free = silences.some(([a, b]) => Math.abs(b - words[i].start) < 0.15 || Math.abs(a - words[i].end) < 0.15);
      add(free ? cuts : maybe, onset(i), Math.max(words[i].end, onset(i + 1)), "filler", i, i + 1, free ? undefined : "no pause beside it: the cut may be heard");
    } else if (two === "you know" || two === "i mean") add(maybe, onset(i), onset(i + 2), "filler", i, i + 2, "often meant: listen first");
  }

  // a voice with no word: often an um the transcript dropped, sometimes a laugh or a soft word, so never cut unasked
  for (const [a, b] of noises) add(maybe, a, b, "sound", 0, 0, "a sound with no word: probably an um");

  // a whole sentence said again much later, even if a word or two changed: the usual way a take is redone
  const sentences = [];
  words.forEach((w, i) => {
    if (!i || /[.?!]$/.test(words[i - 1].word) || w.start - words[i - 1].end > 1) sentences.push({ from: i, to: i });
    sentences.at(-1).to = i + 1;
  });
  for (const s of sentences) s.set = new Set(said.slice(s.from, s.to).filter(Boolean));
  sentences.forEach((s, i) => {
    if (s.to - s.from < 5 || cuts.some((c) => words[s.from].start >= c.start - 0.1 && words[s.from].start < c.end)) return;
    const later = sentences.slice(i + 1).findLast((l) => {
      if (l.to - l.from < 5 || words[l.from].start - words[s.from].start > 240) return false;
      const both = [...s.set].filter((w) => l.set.has(w)).length;
      return (2 * both) / (s.set.size + l.set.size) >= 0.75;
    });
    if (!later) return;
    const start = onset(s.from), end = onset(s.to);
    // a whole sentence is a cleaner cut than a run of matching words that starts halfway through it
    for (let k = maybe.length - 1; k >= 0; k--) if (maybe[k].reason === "retake" && maybe[k].start < end && maybe[k].end > start) maybe.splice(k, 1);
    add(maybe, start, end, "retake", s.from, s.to, "this sentence comes again later: normally the last take is kept");
    if (maybe.at(-1)?.start === r2(start)) maybe.at(-1).again = r2(words[later.from].start);
  });

  const byTime = (x, y) => x.start - y.start;
  return { cuts: cuts.sort(byTime), maybe: maybe.sort(byTime) };
}

// The parts that stay, on whole frames so picture and sound keep the same length.
export function keeps(cuts, duration, fps, speed = []) {
  const frame = (t) => Math.round(t * fps) / fps;
  const out = [];
  let at = 0;
  for (const c of [...cuts].sort((a, b) => a.start - b.start)) {
    assert(c.end > c.start && c.start >= 0, `bad cut ${c.start}-${c.end}`);
    if (frame(c.start) > at) out.push([at, frame(c.start)]);
    at = Math.max(at, frame(c.end));
  }
  if (frame(duration) > at) out.push([at, frame(duration)]);
  assert(out.length, "the cuts would remove the whole recording");
  if (!speed.length) return out;
  // a sped or slowed stretch becomes its own part, carrying its rate as a third number
  return out.flatMap(([a, b]) => {
    const edges = [a, ...speed.flatMap((s) => [frame(s.start), frame(s.end)]).filter((t) => t > a && t < b).sort((x, y) => x - y), b];
    return edges.slice(1).flatMap((end, i) => {
      const from = edges[i], rate = speed.find((s) => frame(s.start) <= from && frame(s.end) >= end)?.rate ?? 1;
      // the rate is nudged so the part lasts whole frames: otherwise sound slips against the picture, more with every part
      return end > from ? [rate === 1 ? [from, end] : [from, end, ((end - from) * fps) / Math.max(1, Math.round(((end - from) * fps) / rate))]] : [];
    });
  });
}

// old time -> new time. A time inside a removed part lands on the join.
export const retime = (kept) => (t) => kept.reduce((sum, [a, b, rate = 1]) => sum + Math.min(Math.max(t - a, 0), b - a) / rate, 0);

export function remap(words, cuts, kept) {
  const to = retime(kept);
  const spoken = cuts.filter((c) => c.reason !== "silence" && c.reason !== "sound"); // removing a pause never removes a word
  return words.flatMap((w) => {
    const mid = (w.start + w.end) / 2;
    if (spoken.some((c) => mid >= c.start && mid < c.end)) return [];
    const start = to(w.start);
    return [{ ...w, start: r2(start), end: r2(Math.max(to(w.end), start + 0.05)) }];
  });
}

const ffmpeg = (args) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
  assert(r.status === 0, `ffmpeg failed:\n${(r.stderr ?? String(r.error)).slice(-2000)}`);
  return r.stderr;
};

export function probe(file) {
  const out = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,avg_frame_rate:format=duration", "-of", "json", file], { encoding: "utf8" }));
  const video = out.streams.find((s) => s.codec_type === "video");
  assert(out.streams.some((s) => s.codec_type === "audio"), `${file} has no sound`);
  const [n, d] = (video?.avg_frame_rate ?? "0/0").split("/").map(Number);
  const fps = n / d;
  return { duration: +out.format.duration, fps: video && (fps >= 1 && fps <= 120 ? fps : 30) };
}

// quiet = well below how loud this recording is, so a soft microphone and a hot one both work
export function silence(file, noise) {
  if (noise === undefined) {
    const mean = +ffmpeg(["-i", file, "-vn", "-af", "volumedetect", "-f", "null", "-"]).match(/mean_volume: (-?[\d.]+)/)[1];
    noise = Math.round(Math.min(-30, Math.max(-55, mean - 18)));
  }
  const log = ffmpeg(["-i", file, "-vn", "-af", `aresample=async=1:first_pts=0,silencedetect=noise=${noise}dB:d=0.2`, "-f", "null", "-"]);
  const starts = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, +m[1]));
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  return { noise, silences: starts.map((a, i) => [a, ends[i] ?? probe(file).duration]) };
}

// The gaps between stretches of voice, when the transcript has them; loudness otherwise.
export const gaps = (speech, duration) =>
  [[0, 0], ...speech, [duration, duration]].slice(1).map((s, i, all) => [i ? all[i - 1][1] : 0, s[0]]).filter(([a, b]) => b - a >= 0.2);
const quiet = (source, t, duration, noise) => (t.speech ? { noise, silences: gaps(t.speech, duration) } : silence(source, noise));

// Always a new file. 10 ms fades at each join stop clicks.
export function render(source, output, kept, fps) {
  const parts = kept.map(([a, b], i) => {
    const length = (b - a).toFixed(6);
    const span = `start=${a.toFixed(6)}:end=${b.toFixed(6)}`;
    const v = fps ? `[v${i}]trim=${span},setpts=PTS-STARTPTS[V${i}];` : "";
    return `${v}[a${i}]atrim=${span},asetpts=PTS-STARTPTS,afade=t=in:d=0.01,afade=t=out:st=${(length - 0.01).toFixed(6)}:d=0.01[A${i}];`;
  });
  const n = kept.length;
  const pads = (k) => kept.map((_, i) => `[${k}${i}]`).join("");
  const graph = [
    fps ? `[0:v:0]fps=${fps}:start_time=0,split=${n}${pads("v")};` : "",
    `[0:a:0]aresample=async=1:first_pts=0,asplit=${n}${pads("a")};`,
    ...parts,
    kept.map((_, i) => (fps ? `[V${i}]` : "") + `[A${i}]`).join(""),
    `concat=n=${n}:v=${fps ? 1 : 0}:a=1${fps ? "[v]" : ""}[a]`,
  ].join("\n");
  const dir = mkdtempSync(join(tmpdir(), "cut-"));
  try {
    writeFileSync(join(dir, "graph.txt"), graph); // from a file: many cuts overflow a Windows command line
    const picture = fps ? ["-map", "[v]", "-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p"] : [];
    const sound = extname(output) === ".wav" ? [] : ["-c:a", "aac", "-b:a", "256k"];
    const run = (flag) => ffmpeg(["-v", "error", "-y", "-i", source, flag, join(dir, "graph.txt"), ...picture, "-map", "[a]", ...sound, output]);
    const old = +execFileSync("ffmpeg", ["-version"], { encoding: "utf8" }).match(/version n?(\d+)/)?.[1] < 7;
    run(old ? "-filter_complex_script" : "-/filter_complex");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const save = (f, data) => writeFileSync(f, JSON.stringify(data, null, 1));
const same = (a, b) => resolve(a) === resolve(b) || (existsSync(a) && existsSync(b) && statSync(a).ino === statSync(b).ino && statSync(a).dev === statSync(b).dev);
const total = (list) => r2(list.reduce((s, [a, b]) => s + b - a, 0));

function plan(source, transcript, pace, file) {
  const t = json(transcript);
  const { words } = t;
  const { duration, fps } = probe(source);
  const { noise, silences } = quiet(source, t, duration);
  const found = propose({ words, silences, duration, pace, noises: t.noises });
  const out = (name) => join(dirname(file), name).replaceAll("\\", "/");
  const name = basename(source, extname(source));
  save(file, {
    source, transcript, output: out(`${name}.cut${fps ? ".mp4" : ".wav"}`), transcript_out: out(`${basename(transcript, ".json")}.cut.json`),
    pace, noise_db: noise, ...found,
  });
  for (const [label, list] of Object.entries(found))
    for (const c of list) console.log(`${label.padEnd(5)} ${c.start.toFixed(2).padStart(7)}-${c.end.toFixed(2).padEnd(7)} ${c.reason.padEnd(7)} ${c.words}`);
  const gone = duration - total(keeps(found.cuts, duration, fps || 100));
  console.log(`\n${found.cuts.length} cuts (${gone.toFixed(1)}s of ${duration.toFixed(1)}s), ${found.maybe.length} maybe. Nothing has been changed.\nReview ${file}, then: node cut.mjs apply ${file}`);
}

function apply(file) {
  const c = json(file);
  for (const out of [c.output, c.transcript_out])
    assert(![c.source, c.transcript, file].some((f) => same(out, f)), `${out} would overwrite an input: change it in ${file}`);
  const t = json(c.transcript);
  const { duration, fps } = probe(c.source);
  const kept = keeps(c.cuts, duration, fps || 100);
  render(c.source, c.output, kept, fps);
  const words = tighten(t.words, quiet(c.source, t, duration, c.noise_db).silences);
  const segments = (t.segments ?? []).flatMap((s) => {
    const inside = words.filter((w) => (w.start + w.end) / 2 >= s.start && (w.start + w.end) / 2 < s.end);
    const left = remap(inside, c.cuts, kept);
    return left.length ? [{ start: left[0].start, end: left.at(-1).end, text: left.map((w) => w.word).join(" ") }] : [];
  });
  save(c.transcript_out, { ...t, source: c.output, duration: total(kept), speech: undefined, segments, words: remap(words, c.cuts, kept) });
  console.log(`${c.output}: ${total(kept)}s (was ${r2(duration)}s), ${kept.length - 1} joins\n${c.transcript_out}: use it as the plan's transcript, with "source" set to the new video`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const i = args.indexOf(name);
    return i < 0 ? fallback : args.splice(i, 2)[1];
  };
  const pace = option("--pace", "calm");
  const file = option("--cuts");
  const [first, second = "transcript.json"] = args;
  assert(first, "usage: node cut.mjs recording.mp4 [transcript.json] [--pace calm|medium|tight] [--cuts file.json]\n       node cut.mjs apply transcript.cuts.json");
  if (first === "apply") apply(args[1] ?? "transcript.cuts.json");
  else plan(first, second, pace, file ?? second.replace(/(\.json)?$/, ".cuts.json"));
}
