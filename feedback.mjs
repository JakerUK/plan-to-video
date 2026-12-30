// The feedback loop, with no manual audit: code checks every render, and what the person changes after watching is
// noted. All of it stays in their own folder.
//   feedback.jsonl  what was undone, accepted, missed or fixed (kinds and counts, never their words)
//   names.json      misheard words they fixed, applied to every later transcript
//   scores.json     library notes used in videos that passed or failed: nudges the search order
// ponytail: counting, not training a model; YouTube retention is the next signal, once there are views to read
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gaps, keeps, retime, tighten } from "./cut.mjs";
import { lines } from "./draft.mjs";

const json = (f, fallback) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : fallback);

export function note(home, events) {
  if (!events.length) return;
  mkdirSync(home, { recursive: true });
  appendFileSync(join(home, "feedback.jsonl"), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
}

export function rename(home, words, fixes = []) {
  const file = join(home, "names.json");
  const names = json(file, {});
  for (const { from, to } of fixes) names[from.toLowerCase()] = to;
  if (fixes.length) (mkdirSync(home, { recursive: true }), writeFileSync(file, JSON.stringify(names, null, 1)));
  let changed = 0;
  for (const w of words) {
    const bare = w.word.replace(/[.,?!]+$/, "");
    const to = Object.hasOwn(names, bare.toLowerCase()) && names[bare.toLowerCase()];
    if (to && to !== bare) (w.word = to + w.word.slice(bare.length)), changed++;
  }
  return changed;
}

export function score(home, notes, good) {
  const file = join(home, "scores.json");
  const scores = json(file, {});
  for (const n of notes) scores[n] = (scores[n] ?? 0) + (good ? 1 : -1);
  mkdirSync(home, { recursive: true });
  writeFileSync(file, JSON.stringify(scores, null, 1));
}

// pure checks on the edit itself
export function faults(cuts, words, speech, duration, most = 42) {
  const out = [];
  const exact = speech ? tighten(words, gaps(speech, duration)) : words;
  // a cut made in measured silence is safe even where Whisper stretched a word across it
  for (const c of cuts.filter((c) => c.reason !== "silence"))
    for (const t of [c.start, c.end]) {
      const w = exact.find((w) => t > w.start + 0.08 && t < w.end - 0.08);
      if (w) out.push(`cut at ${t}s falls inside the word "${w.word}"`);
    }
  const gone = (w) => cuts.some((c) => (w.start + w.end) / 2 >= c.start && (w.start + w.end) / 2 < c.end);
  for (const l of lines(exact.filter((w) => !gone(w)), most)) {
    if (l.text.length > most + 6) out.push(`caption too long at ${l.start}s: ${l.text}`);
    if (l.end - l.start < 0.2) out.push(`caption flashes by at ${l.start}s: ${l.text}`);
  }
  return out;
}

// words need long enough on screen to be read, once the cuts have shortened things
export function readable(c, duration, fps = 30) {
  const to = retime(keeps(c.cuts, duration, fps, c.speed)), out = [];
  const words = (s) => String(s ?? "").split(/\s+/).filter(Boolean).length;
  for (const x of [...(c.graphics ?? []), ...(c.text ?? [])]) {
    const name = x.title ?? x.text ?? x.kind, long = to(x.end) - to(x.start);
    const total = [x.title, x.text, x.sub, x.becomes, ...(x.items ?? []).flatMap((i) => [i.text, i.note])].reduce((n, s) => n + words(s), 0);
    const need = 0.8 + total * 0.25;
    if (long < need) out.push(`"${name}" is up for ${long.toFixed(1)}s and needs about ${need.toFixed(1)}s to read`);
    const last = Math.max(...(x.items ?? []).map((i) => i.at ?? 0), 0);
    if (last && to(x.end) - to(last) < 0.8) out.push(`"${name}": the last item appears just before it goes`);
  }
  for (const s of c.shots ?? []) if (to(s.end) - to(s.start) < 1) out.push(`${s.file} shows for under a second at ${s.start}s`);
  return out;
}

const tool = (cmd, args) => spawnSync(cmd, ["-hide_banner", ...args], { encoding: "utf8", maxBuffer: 1 << 26 });

export function check(dir, output, full) {
  const c = json(join(dir, "transcript.cuts.json"));
  const t = json(join(dir, c.transcript), null) ?? json(c.transcript);
  const out = [...faults(c.cuts, t.words, t.speech, t.duration, c.shape === "tall" ? 24 : 42), ...readable(c, t.duration)];
  const d = tool("ffprobe", ["-v", "error", "-show_entries", "stream=duration:format=duration", "-of", "json", output]).stdout;
  const [a, b] = JSON.parse(d).streams.map((s) => +s.duration);
  if (Math.abs(a - b) > 0.2) out.push(`picture and sound differ by ${Math.abs(a - b).toFixed(2)}s`);
  const log = tool("ffmpeg", ["-nostats", "-i", output, "-vf", "blackdetect=d=0.5:pix_th=0.03", "-af", "ebur128", "-f", "null", "-"]).stderr;
  for (const [, at, long] of log.matchAll(/black_start:([\d.]+).*?black_duration:([\d.]+)/g)) out.push(`black picture at ${at}s for ${long}s`);
  const loud = +log.match(/Integrated loudness:\s+I:\s+(-?[\d.]+)/)?.[1];
  if (full && Math.abs(loud + 14) > 1.5) out.push(`loudness is ${loud} LUFS, wanted about -14`);
  return out;
}
