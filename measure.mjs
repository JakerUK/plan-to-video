// Facts from a local video file, using only ffmpeg and ffprobe.
//   node measure.mjs video.mp4 [--transcript t.json] [--json]
//   node measure.mjs mine.mp4 --like reference.json   (a library entry, or saved --json output)
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

// ffmpeg scene score counted as a cut. Lower counts more animation; 0.2 misses punch-ins on dark pictures.
const SCENE = 0.15;
const APART = 0.25; // seconds; changes closer than this are one cut
const PARTS = 10;
const RATE = 8000; // sound is read at this rate for the level curve
const WINDOW = 0.05;
const SHORT = 90, MID = 480; // seconds, as in refs.mjs
// the pace thresholds are a first guess from the few measured library entries
const PACE = { cuts: [4, 15], words: [140, 190] }; // [slow below, fast from], per minute

const round = (n, d = 1) => (n == null || !Number.isFinite(n) ? null : +n.toFixed(d));
const median = (a) => {
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function run(cmd, args) {
  const r = spawnSync(cmd, args, { maxBuffer: 2 ** 30 });
  if (r.error) throw new Error(`${cmd} did not run: ${r.error.message}. Is ffmpeg installed and on the PATH?`);
  if (r.status) throw new Error(`${cmd} failed: ${r.stderr.toString().trim().split("\n").slice(-3).join("\n")}`);
  return r;
}
const ffmpeg = (file, ...args) => run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, ...args]);

function measure(file, transcript) {
  const probe = JSON.parse(run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]).stdout);
  const v = probe.streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  if (!v) throw new Error(`${file} has no video`);
  const seconds = +probe.format.duration;
  const turned = Math.abs(v.side_data_list?.find((d) => d.rotation)?.rotation ?? 0) % 180 === 90; // phone footage
  const [width, height] = turned ? [v.height, v.width] : [v.width, v.height];
  const [num, den] = v.avg_frame_rate.split("/");
  const parts = (fn) => Array.from({ length: PARTS }, (_, n) => fn((seconds * n) / PARTS, (seconds * (n + 1)) / PARTS));

  const log = ffmpeg(file, "-map", `0:${v.index}`, "-vf", `scale=320:-2,freezedetect=n=-60dB:d=0.5,select='gt(scene,${SCENE})',showinfo`, "-f", "null", "-").stderr.toString();
  const cuts = [];
  for (const [, t] of log.matchAll(/pts_time:([\d.]+)/g)) if (+t - (cuts.at(-1) ?? 0) >= APART) cuts.push(+t);
  const edges = [0, ...cuts, seconds];
  const shots = edges.slice(1).map((end, n) => end - edges[n]);
  // a freeze that runs to the end of the file logs a start and no end
  const starts = [...log.matchAll(/freeze_start: ([\d.]+)/g)].map((m) => +m[1]);
  const ends = [...log.matchAll(/freeze_end: ([\d.]+)/g)].map((m) => +m[1]);
  const still = Math.max(0, ...starts.map((s, n) => (ends[n] ?? seconds) - s));

  const words = transcript ? JSON.parse(readFileSync(transcript, "utf8")).words : null;
  const sound = probe.streams.some((s) => s.codec_type === "audio") ? listen(file, words, parts) : null;
  const cutsPerMin = round((cuts.length / seconds) * 60);
  const wpm = words ? Math.round((words.length / seconds) * 60) : null;

  const vote = (x, [slow, fast]) => (x == null ? 0 : x < slow ? -1 : x >= fast ? 1 : 0);
  const speed = vote(cutsPerMin, PACE.cuts) + vote(wpm, PACE.words);
  return {
    seconds: round(seconds, 2), width, height, fps: round(num / den, 2),
    orientation: width > height ? "horizontal" : width < height ? "vertical" : "square",
    cuts: {
      count: cuts.length, per_minute: cutsPerMin,
      average_shot: round(seconds / shots.length, 2), median_shot: round(median(shots), 2), longest_shot: round(Math.max(...shots), 2),
      longest_still: round(still, 2),
      still_percent: Math.round((100 * starts.reduce((n, s, i) => n + (ends[i] ?? seconds) - s, 0)) / seconds),
      curve: parts((a, b) => round((cuts.filter((t) => t >= a && t < b).length / (b - a)) * 60)),
      at: cuts.map((t) => round(t, 2)),
    },
    words_per_min: wpm,
    sound,
    tags: {
      length: seconds <= SHORT ? "short-form" : seconds <= MID ? "mid-form" : "long-form",
      orientation: width > height ? "horizontal" : width < height ? "vertical" : "square",
      pace: speed > 0 ? "fast" : speed < 0 ? "slow" : "steady",
    },
    thresholds: { "short-form": `up to ${SHORT}s`, "mid-form": `up to ${MID}s`, pace: PACE, scene: SCENE },
  };
}

function listen(file, words, parts) {
  const log = ffmpeg(file, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-").stderr.toString();
  const summary = log.slice(log.lastIndexOf("Summary"));
  const read = (re) => round(parseFloat(summary.match(re)?.[1]));
  const lufs = read(/I:\s+(-?[\d.]+)/);

  const pcm = ffmpeg(file, "-map", "0:a:0", "-ac", "1", "-ar", `${RATE}`, "-f", "s16le", "pipe:1").stdout;
  const size = RATE * WINDOW;
  const power = [];
  for (let n = 0; n + size <= pcm.length / 2; n += size) {
    let sum = 0;
    for (let i = n; i < n + size; i++) sum += (pcm.readInt16LE(i * 2) / 32768) ** 2;
    power.push(sum / size);
  }
  const db = (p) => 10 * Math.log10(Math.max(p, 1e-9)); // -90 dB is digital silence
  const between = (a, b) => power.slice(Math.ceil(a / WINDOW), Math.floor(b / WINDOW));
  return {
    loudness_lufs: lufs == null || lufs <= -70 ? null : lufs, // ebur128 says -70 for silence
    true_peak_db: read(/Peak:\s+(-?[\d.]+)/),
    loudness_range: read(/LRA:\s+(-?[\d.]+)/),
    curve_db: parts((a, b) => {
      const p = between(a, b);
      return p.length ? round(db(p.reduce((x, y) => x + y) / p.length)) : null;
    }),
    background_below_voice_db: words ? gap(words, between, db) : "unknown",
  };
}

// An estimate: how loud the gaps between words are, against the words. Music that ducks will read high here,
// and breaths and sound effects in the gaps count as background.
function gap(words, between, db) {
  const speech = [], quiet = [];
  let gaps = 0;
  words.forEach((w, n) => {
    speech.push(...between(w.start, w.end));
    const next = words[n + 1];
    // word timings are loose, so stay 0.1s clear of each word
    const g = next ? between(w.end + 0.1, next.start - 0.1) : [];
    if (g.length >= 3) gaps++, quiet.push(...g);
  });
  return gaps < 5 || !speech.length ? "unknown" : round(db(median(speech)) - db(median(quiet)));
}

// --- compare ---
function differences(mine, file) {
  const ref = JSON.parse(readFileSync(file, "utf8"));
  const entry = ref.measured; // a library entry, else saved --json output
  const theirs = entry
    ? { seconds: entry.seconds, cuts: entry.changes_per_min, words: entry.words_per_min, lufs: entry.loudness_lufs, orientation: ref.tags?.orientation?.[0] }
    : { seconds: ref.seconds, cuts: ref.cuts.per_minute, words: ref.words_per_min, lufs: ref.sound?.loudness_lufs, orientation: ref.orientation, lra: ref.sound?.loudness_range, under: ref.sound?.background_below_voice_db };
  const ours = { seconds: mine.seconds, cuts: mine.cuts.per_minute, words: mine.words_per_min, lufs: mine.sound?.loudness_lufs, orientation: mine.orientation, lra: mine.sound?.loudness_range, under: mine.sound?.background_below_voice_db };
  const out = [], missing = [];
  const both = (key, label) => {
    const ok = typeof ours[key] === "number" && typeof theirs[key] === "number";
    if (!ok) missing.push(label);
    return ok;
  };
  const times = (a, b) => (b ? `${round(a / b)} times as` : "far more");
  if (theirs.orientation && theirs.orientation !== ours.orientation) out.push(`yours is ${ours.orientation}, your reference is ${theirs.orientation}`);
  if (both("seconds", "length") && Math.max(ours.seconds / theirs.seconds, theirs.seconds / ours.seconds) >= 2) out.push(`yours is ${ours.seconds}s long, your reference ${theirs.seconds}s`);
  if (both("cuts", "cuts") && Math.abs(ours.cuts - theirs.cuts) >= 2) {
    if (ours.cuts >= theirs.cuts * 1.5) out.push(`cuts ${times(ours.cuts, theirs.cuts)} often as your reference (${ours.cuts} against ${theirs.cuts} a minute)`);
    else if (theirs.cuts >= ours.cuts * 1.5) out.push(`your reference cuts ${times(theirs.cuts, ours.cuts)} often as yours (${theirs.cuts} against ${ours.cuts} a minute)`);
  }
  const apart = (key, label, by, say) => {
    if (both(key, label) && Math.abs(ours[key] - theirs[key]) >= by) out.push(say(round(Math.abs(ours[key] - theirs[key])), ours[key] > theirs[key]));
  };
  apart("words", "words a minute", 25, (d, more) => `${d} words a minute ${more ? "faster" : "slower"} than your reference`);
  apart("lufs", "loudness", 2, (d, more) => `${d} LU ${more ? "louder" : "quieter"} than your reference`);
  apart("lra", "loudness range", 5, (d, more) => `loudness swings ${more ? "more" : "less"} than your reference, by ${d} LU`);
  apart("under", "background under voice", 6, (d, more) => `background sits ${d} dB ${more ? "further below" : "closer to"} the voice than in your reference (estimate)`);
  return { differences: out, not_compared: missing, ...(entry && { note: "library entries count visual changes their own way, so read the cut difference as rough" }) };
}

const CAVEAT = "Cuts come from ffmpeg scene detection: fades and other soft transitions are missed, and fast moving graphics or footage can count as cuts.";

function summary(m) {
  const c = m.cuts, s = m.sound, list = (a) => a.map((x) => x ?? "-").join(" ");
  return [
    `${m.seconds}s, ${m.width}x${m.height} (${m.orientation}), ${m.fps} fps`,
    `Cuts: ${c.count} (${c.per_minute} a minute). Shot length: average ${c.average_shot}s, median ${c.median_shot}s, longest ${c.longest_shot}s. Longest still picture: ${c.longest_still}s. Frozen for ${c.still_percent}% of the video`,
    `Cuts a minute, in ${PARTS} parts: ${list(c.curve)}`,
    s ? `Sound: ${s.loudness_lufs ?? "-"} LUFS, true peak ${s.true_peak_db ?? "-"} dB, range ${s.loudness_range ?? "-"} LU` : "Sound: none",
    s && `Level in dB, in ${PARTS} parts: ${list(s.curve_db)}`,
    s && `Background below voice (estimate): ${s.background_below_voice_db === "unknown" ? "unknown" : `${s.background_below_voice_db} dB`}`,
    m.words_per_min != null && `Words a minute: ${m.words_per_min}`,
    `Tags: length ${m.tags.length}, orientation ${m.tags.orientation}, pace ${m.tags.pace} (a suggestion)`,
    `  short-form up to ${SHORT}s, mid-form up to ${MID}s. Pace: slow below ${PACE.cuts[0]} cuts or ${PACE.words[0]} words a minute, fast from ${PACE.cuts[1]} or ${PACE.words[1]}; the two are weighed together`,
    CAVEAT,
  ].filter(Boolean).join("\n");
}

const { positionals: [video], values: opt } = parseArgs({ allowPositionals: true, options: { transcript: { type: "string" }, like: { type: "string" }, json: { type: "boolean" } } });
if (!video) console.log("Use: node measure.mjs video.mp4 [--transcript t.json] [--like reference.json] [--json]");
else {
  const m = measure(video, opt.transcript);
  const like = opt.like && differences(m, opt.like);
  if (opt.json) console.log(JSON.stringify(like ? { ...m, like } : m, null, 2));
  else if (like)
    console.log([
      ...(like.differences.length ? like.differences.map((d) => `- ${d}`) : ["No difference that matters."]),
      like.not_compared.length && `Not compared (a number is missing): ${like.not_compared.join(", ")}`,
      like.note,
      CAVEAT,
    ].filter(Boolean).join("\n"));
  else console.log(summary(m));
}
