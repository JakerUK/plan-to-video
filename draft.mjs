// Watch an edit before rendering it for real. Each kept part is its own cached file,
// so a tweak to the cut list, a caption word or a shot redoes only the parts it touches.
//   node draft.mjs transcript.cuts.json [--full]        -> draft.mp4 (480p, captions burned in), or final.mp4 at source size
// Screen recordings go in the cut list; times are in the ORIGINAL recording, the voice keeps playing:
//   "shots": [{ "file": "broll/b01.mp4", "start": 12.4, "end": 20, "in": 0, "frame": "window" | "full", "title": "example.com", "crop": [0, 0, 1, 0.95], "hide": [[0.4, 0.2, 0.3, 0.1]] }]
//   "graphics": [{ "kind": "list", "start": 20, "end": 28, ... }]   animated, full screen, in the person's style: graphics.mjs
//   "music": { "file": "calm.mp3", "lufs": -38, "credit": "" } or "none"      loops quietly under the whole video
//   "shape": "wide" | "tall", "face": 0.5                  tall crops the camera around the face (0 left, 1 right)
//   "text":  [{ "text": "Free to use", "start": 3, "end": 6, "place": "top" | "middle", "accent": false }]   fades and rises in
//   "sfx":   [{ "name": "pop", "at": 3, "volume": 0.25, "seconds": 4 }]   sounds.json, or their own pack in <home>/sfx; the hit lands on "at"
//   "grade": "clean" | "bright" | "warm" | "cool" | "none" or { "brightness", "contrast", "saturation", "gamma", "lut" }
//   "adjust" on any text, graphic or shot: { "scale": 100, "x": 0, "y": 0, "rotate": 0, "opacity": 100, "fadeIn": 0, "fadeOut": 0 }
//   and on pictures "cropL", "cropT", "cropR", "cropB": percent trimmed off that side
//   "speed": [{ "start": 3, "end": 6, "rate": 2 }]        that stretch plays faster or slower, voice pitch kept
//   "transitions": [{ "at": 7.1, "kind": "dissolve" | "zoom" | "swipe" | "shake", "seconds": 0.3 }]   on a cut: picture only, length unchanged
//   "frames": [{ "start": 3, "end": 6, "adjust": { "scale": 115 } }]   the same for the camera over that stretch
//   "overlay": "dust" or "none"                           sheets in <home>/overlays/<name>/ over everything but the subtitles; "clean": true on a shot keeps it off
import assert from "node:assert";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { keeps, probe, retime } from "./cut.mjs";
import { FRAME, graphics, dress } from "./graphics.mjs";

// one line of subtitle at a time: a sentence, or the words between two pauses. A long one is shared out evenly over
// as few lines as fit, so a line never ends up as one lonely word.
export function lines(words, most = 42) {
  const groups = [];
  for (let w of words) {
    w = { ...w, word: w.word.replace(/^i(?=$|'|[.,?!])/, "I") }; // Whisper sometimes drops the capital
    const last = groups.at(-1);
    if (last && w.start - last.at(-1).end < 0.6 && !/[.?!]$/.test(last.at(-1).word)) last.push(w);
    else groups.push([w]);
  }
  const wrap = (group, limit) => {
    const out = [];
    for (const w of group) {
      const last = out.at(-1);
      if (last && `${last.text} ${w.word}`.length <= limit) (last.text += ` ${w.word}`), (last.end = w.end);
      else out.push({ start: w.start, end: w.end, text: w.word });
    }
    return out;
  };
  return groups.flatMap((g) => {
    const fewest = wrap(g, most).length;
    let limit = Math.ceil(g.reduce((n, w) => n + w.word.length + 1, -1) / fewest);
    while (limit < most && wrap(g, limit).length > fewest) limit++;
    return wrap(g, limit);
  });
}

const stamp = (t) => {
  const c = Math.round(Math.max(t, 0) * 100);
  return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, "0")}:${String(Math.floor(c / 100) % 60).padStart(2, "0")}.${String(c % 100).padStart(2, "0")}`;
};

// subtitle files write colours backwards
const bgr = (hex) => `&H00${hex.slice(5)}${hex.slice(3, 5)}${hex.slice(1, 3)}`;
// lines of subtitles rewritten by hand, over what was heard: { start, end, text } in recording time
export const respell = (words, edits = []) => edits.reduce((list, e) => {
  const old = list.filter((w) => (w.start + w.end) / 2 >= e.start && (w.start + w.end) / 2 < e.end), now = String(e.text).split(/\s+/).filter(Boolean);
  if (!old.length) return list;
  const from = old[0].start, each = (old.at(-1).end - from) / now.length, at = list.indexOf(old[0]);
  const next = now.map((word, i) => (now.length === old.length ? { ...old[i], word } : { ...old[0], word, start: from + i * each, end: from + (i + 1) * each }));
  return [...list.slice(0, at), ...next, ...list.slice(at + old.length)];
}, words);

// the person's caption look, from their own style file: { "captionFont": "Geist", "colors": { "ink": "#EDEDF0" } }
export function look(home = process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video")) {
  const file = join(home, "style.json");
  const s = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const hex = s.captionColor?.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  const accent = s.colors?.anchor?.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  return { all: s, screen: s.screen, music: s.music, grade: s.grade, accent: accent ? bgr(accent[0]) : "&H00FF4DA6", font: String(s.captionFont ?? s.font ?? "Arial").replace(/[,\r\n]/g, ""), colour: hex ? bgr(hex[0]) : "&H00FFFFFF" };
}

// how a clip is placed: percent, pixels of the full-size frame, degrees, seconds. Only these numbers reach the filters.
export const ADJUST = { scale: [10, 200, 100], x: [-960, 960, 0], y: [-960, 960, 0], rotate: [-180, 180, 0], opacity: [0, 100, 100], fadeIn: [0, 3, 0], fadeOut: [0, 3, 0], cropL: [0, 90, 0], cropT: [0, 90, 0], cropR: [0, 90, 0], cropB: [0, 90, 0] };
export function tidy(adjust) {
  const out = Object.entries(ADJUST).flatMap(([k, [low, high, usual]]) => {
    const v = adjust?.[k];
    const n = Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : usual;
    return n === usual ? [] : [[k, n]];
  });
  return out.length ? Object.fromEntries(out) : undefined;
}

// text on screen: flat fade and a short rise, never a zoom
const PLACES = { wide: { top: [960, 190], middle: [960, 520], bottom: [960, 860] }, tall: { top: [540, 420], middle: [540, 860], bottom: [540, 1400] } };
const title = (t, accent, shape) => {
  if (t.place === "credit") return `Dialogue: 1,${stamp(t.start)},${stamp(t.end)},Title,,0,0,0,,{\\an3\\pos(${FRAME[shape].w - 36},${FRAME[shape].h - 28})\\fs26\\b0\\bord2}${String(t.text).replace(/[{}\\]/g, "")}\n`;
  const at = PLACES[shape][t.place] ?? PLACES[shape].top, a = t.adjust ?? {};
  const x = at[0] + (a.x ?? 0), y = at[1] + (a.y ?? 0);
  const placed = `${a.scale ? `\\fscx${a.scale}\\fscy${a.scale}` : ""}${a.rotate ? `\\frz${-a.rotate}` : ""}${a.opacity === undefined ? "" : `\\alpha&H${Math.round(255 * (1 - a.opacity / 100)).toString(16).padStart(2, "0").toUpperCase()}&`}`;
  const words = String(t.text).replace(/[{}\\]/g, "").replace(/\r?\n/g, "\\N");
  return `Dialogue: 1,${stamp(t.start)},${stamp(t.end)},Title,,0,0,0,,{\\an5\\move(${x},${y + 30},${x},${y},0,250)${placed}\\fad(${t.fadeIn ?? 250},${t.fadeOut ?? 150})${t.colour ? `\\c${bgr(t.colour)}&` : t.accent ? `\\c${accent}&` : ""}${t.font ? `\\fn${t.font}` : ""}}${words}\n`;
};

export const ass = (list, { font, colour, accent } = { font: "Arial", colour: "&H00FFFFFF", accent: "&H00FF4DA6" }, text = [], shape = "wide", subs = {}, cap = subs.colour ? bgr(subs.colour) : colour) => `[Script Info]
ScriptType: v4.00+
PlayResX: ${FRAME[shape].w}
PlayResY: ${FRAME[shape].h}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,${subs.font ?? font},${Math.round(0.58 * (subs.size ?? 100))},${cap},${cap},&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,4,1,${{ top: 8, middle: 5 }[subs.place] ?? 2},${shape === "tall" ? `90,150,${subs.place === "top" ? 220 : 470}` : "80,80,44"},1
Style: Title,${font},92,${colour},${colour},&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,4,2,5,80,80,44,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
` + list.map((l) => `Dialogue: 0,${stamp(l.start)},${stamp(l.end)},Cap,,0,0,0,,${l.text.replace(/[{}\\]/g, "")}\n`).join("") + text.map((t) => title(t, accent, shape)).join("");

// picture correction for the camera only; screen recordings keep their true colours. Numbers only reach the filter.
const GRADES = { none: {}, clean: { contrast: 1.06, saturation: 1.08, gamma: 1.08 }, bright: { brightness: 0.02, contrast: 1.05, saturation: 1.1, gamma: 1.3 }, warm: { saturation: 1.08, gamma: 1.1, warmth: 0.05 }, cool: { saturation: 1.02, gamma: 1.08, warmth: -0.05 } };
export function grade(g = "none") {
  const v = typeof g === "string" ? GRADES[g] : g;
  assert(v, `grade is one of ${Object.keys(GRADES).join(", ")}, or an object`);
  const out = [];
  if (v.lut) out.push(`lut3d=${basename(String(v.lut)).replace(/[^\w.-]/g, "")}`);
  const eq = ["brightness", "contrast", "saturation", "gamma"].filter((k) => Number.isFinite(v[k])).map((k) => `${k}=${v[k]}`);
  if (eq.length) out.push(`eq=${eq.join(":")}`);
  if (Number.isFinite(v.warmth)) out.push(`colorbalance=rm=${v.warmth}:bm=${-v.warmth}`);
  return out.join(",");
}

// what one kept part [a, b] shows, in its own time. `to` turns a time in the recording into a time in the finished video,
// so a screen recording or a graphic plays straight through the cuts made in the voice above it.
// how each transition is drawn: ffmpeg's own, and a shake is a plain cut that rattles
export const TRANSITIONS = { dissolve: "fade", zoom: "zoomin", swipe: "slideleft", shake: "fade" };
// the transitions touching kept part i: half of each sits on either side of its cut
export function joins(kept, i, transitions = []) {
  const at = (j) => {
    const [, end] = kept[j] ?? [], [start] = kept[j + 1] ?? [];
    if (end === undefined || start === undefined || start - end < 0.001) return;
    const t = transitions.find((x) => x.at >= end - 0.05 && x.at <= start + 0.05);
    if (!t) return;
    const length = ([a, b, r = 1]) => (b - a) / r;
    return { kind: t.kind, seconds: +Math.min(t.seconds ?? 0.3, length(kept[j]), length(kept[j + 1])).toFixed(3), from: end, to: start, fromRate: kept[j][2] ?? 1, toRate: kept[j + 1][2] ?? 1 };
  };
  const before = at(i - 1), after = at(i);
  return before || after ? { join: { before, after } } : {};
}

// whoever must be named for a picture is named bottom right while it shows: the maker and licence `broll` wrote down
export function credits(shots, written) {
  const owed = new Map([...written.matchAll(/^- (\S+): ".*" by (.+), (CC BY[^,]*), http/gm)].map(([, file, by, licence]) => [file, `${by}, ${licence}`]));
  return shots.filter((s) => s.credit || owed.has(s.file)).map((s) => ({ text: s.credit ?? owed.get(s.file), start: s.start, end: s.end, place: "credit" }));
}

// dirt, grain or paper laid over the picture, under the subtitles: see-through pictures in <home>/overlays/<name>/
export function sheets(name, home) {
  if (!name || name === "none") return [];
  const dir = join(home, "overlays", basename(String(name))), list = existsSync(dir) ? readdirSync(dir).filter((f) => PICTURE.test(f)).sort() : [];
  assert(list.length, `no overlay called ${name}: put see-through pictures in ${dir}`);
  return list.map((f) => join(dir, f));
}
// one sheet stays still for a whole shot, and the next shot gets another (or the same one flipped). Picked by what the shot
// is, not its number, so adding a shot redraws only its neighbours. `shots` are in finished-video time; `clean` ones get none
export function dirt(shots, total, count) {
  const edges = [...new Set([0, total, ...shots.flatMap((s) => [s.start, s.end])])].filter((t) => t >= 0 && t <= total).sort((a, b) => a - b), out = [];
  edges.slice(1).forEach((end, i) => {
    const start = edges[i], on = shots.findLast((s) => s.start <= start && s.end > start), last = out.at(-1), key = on ? on.key : `camera after ${last?.on ? last.key : ""}`;
    if (last && last.on === on && (on || !last.on)) return void (last.end = end);
    let pick = createHash("sha1").update(key).digest().readUInt16BE() % (count * 4);
    const near = out.slice(-Math.min(3, count - 1) || out.length).map((d) => d.pick % count); // not a sheet just seen
    while (near.includes(pick % count)) pick = (pick + 1) % (count * 4);
    if (pick === last?.pick) pick = (pick + 1) % (count * 4);
    out.push({ start, end, key, on, pick });
  });
  return out.filter((d) => !d.on?.clean).map(({ start, end, pick }) => ({ start, end, sheet: pick % count, flip: Math.floor(pick / count) }));
}

export function part([a, b], words, { shots = [], text = [], graphics = [], frames = [], most } = {}, to = (t) => t) {
  const clip = (s, e) => ({ start: to(Math.max(s, a)) - to(a), end: to(Math.min(e, b)) - to(a) });
  const played = (s) => +(to(Math.max(a, s.start)) - to(s.start)).toFixed(4);
  const here = (list) => list.filter((s) => s.start < b && s.end > a);
  // an adjusted clip also needs to know where in itself this part is, so a fade runs once across the cuts
  const placed = (s) => { const adjust = tidy(s.adjust); return adjust ? { adjust, played: played(s), length: +(to(s.end) - to(s.start)).toFixed(4) } : {}; };
  const words_on = (t) => {
    const adjust = tidy(t.adjust);
    return { text: t.text, ...dress(t), place: t.place, accent: t.accent, ...(adjust ? { adjust, ...(adjust.fadeIn ? { fadeIn: adjust.fadeIn * 1000 } : {}), ...(adjust.fadeOut ? { fadeOut: adjust.fadeOut * 1000 } : {}) } : {}), ...clip(t.start, t.end), ...(t.start < a ? { fadeIn: 0 } : {}), ...(t.end > b ? { fadeOut: 0 } : {}) };
  };
  return {
    // text carried over a join does not fade again
    text: here(text).map(words_on),
    ...(here(frames).some((f) => tidy(f.adjust)) ? { frames: here(frames).filter((f) => tidy(f.adjust)).map((f) => ({ ...clip(f.start, f.end), ...placed(f) })) } : {}),
    captions: lines(words.filter((w) => (w.start + w.end) / 2 >= a && (w.start + w.end) / 2 < b), most).map((l) => ({ ...l, ...clip(l.start, l.end) })),
    // a graphic covers a shot, so it comes last
    shots: [
      ...here(shots).map((s) => ({ file: s.file, ...clip(s.start, s.end), from: +((s.in ?? 0) + played(s)).toFixed(4), ...(s.back ? { back: s.back, played: played(s), box: s.box } : {}), ...(s.crop ? { crop: s.crop } : {}), ...(s.hide ? { hide: s.hide } : {}), ...(s.zoom ? { zoom: s.zoom, zoomAt: s.zoomAt } : {}), ...placed(s) })),
      ...here(graphics).map((g) => ({ file: g.file, ...clip(g.start, g.end), from: played(g), ...placed(g) })),
    ],
  };
}

// zooms as plain stretches of [scale, across, down] to move between, in finished-video time, for what each is on
// ("camera" or a shot's number). The export and the live view both follow these. Zooms that touch go straight on
export function ramps(zooms = [], to = (t) => t, rest = [0.5, 0.4]) {
  const out = {};
  const list = zooms.map((z) => ({ ...z, on: String(z.on ?? "camera"), from: to(z.start), till: to(z.end) })).filter((z) => z.till - z.from > 0.05).sort((a, b) => a.from - b.from);
  list.forEach((z, i) => {
    const same = (x) => x.on === z.on, before = list.slice(0, i).findLast(same), after = list.slice(i + 1).find(same);
    const goal = [z.scale / 100, ...(z.at ?? rest)];
    const back = before && z.from - before.till < 0.05 ? [before.scale / 100, ...(before.at ?? rest)] : [1, goal[1], goal[2]];
    let into = z.in ?? 0, out_ = after && after.from - z.till < 0.05 ? 0 : (z.out ?? 0);
    const squeeze = Math.min(1, (z.till - z.from) / (into + out_ || 1));
    (into *= squeeze), (out_ *= squeeze);
    const stretch = (start, end, a, b) => end - start > 1e-3 && (out[z.on] ??= []).push({ start: +start.toFixed(4), end: +end.toFixed(4), a, b });
    stretch(z.from, z.from + into, back, goal);
    stretch(z.from + into, z.till - out_, goal, goal);
    stretch(z.till - out_, z.till, goal, [1, goal[1], goal[2]]);
  });
  return out;
}

// the same stretches as an ffmpeg filter, for a stream whose first frame is at `base` seconds of the finished video
function zoomed(list, base, fps) {
  const t = `(${base.toFixed(4)}+(on-1)/${fps})`;
  const sum = (c, rest) => list.reduce((all, r) => {
    const p = `clip((${t}-${r.start})/${(r.end - r.start).toFixed(4)},0,1)`;
    return `${all}+gte(${t},${(r.start - 0.001).toFixed(4)})*lt(${t},${(r.end - 0.001).toFixed(4)})*(${(r.a[c] - rest).toFixed(4)}+${(r.b[c] - r.a[c]).toFixed(4)}*${p}*${p}*(3-2*${p}))`;
  }, String(rest));
  // the part of the picture that fills the frame
  const set = `st(0,${sum(0, 1)});st(1,${sum(1, 0)});st(2,${sum(2, 0)});`, left = "ld(1)*W*(1-1/ld(0))", top = "ld(2)*H*(1-1/ld(0))";
  const corner = (name, value) => `${name}='${set}${value}'`;
  return `perspective=${[["x0", left], ["y0", top], ["x1", `${left}+W/ld(0)`], ["y1", top], ["x2", left], ["y2", `${top}+H/ld(0)`], ["x3", `${left}+W/ld(0)`], ["y3", `${top}+H/ld(0)`]].map(([n, v]) => corner(n, v)).join(":")}:sense=source:eval=frame`;
}
// where the zooms rest when none is given: on the face
const restOn = (edit, shape) => [shape === "tall" ? 0.5 : Math.min(1, Math.max(0, Number(edit.face ?? 0.5))), 0.4];

// everything on screen and in the ear as named clips, in finished-video time, for the studio window
export function layers(edit, words, kept) {
  const zooms = (edit.zooms ?? []);
  const to = retime(kept), clip = (label, from, until) => ({ label: String(label), start: +to(from).toFixed(3), end: +to(until).toFixed(3) });
  const said = ([a, b]) => words.filter((w) => w.start < b && w.end > a).slice(0, 6).map((w) => w.word).join(" ");
  const music = edit.music?.file ?? edit.music;
  return { kept, layers: {
    captions: kept.flatMap((k) => part(k, words, { most: edit.shape === "tall" ? 24 : 42 }, to).captions.map((c) => ({ label: String(c.text), start: +(to(k[0]) + c.start).toFixed(3), end: +(to(k[0]) + c.end).toFixed(3) }))),
    text: (edit.text ?? []).map((t) => clip(t.text, t.start, t.end)),
    graphics: (edit.graphics ?? []).map((g) => clip(g.title ?? g.text ?? g.sub ?? g.kind, g.start, g.end)),
    zooms: zooms.map((z) => clip(`Zoom ${z.scale}%`, z.start, z.end)),
    shots: (edit.shots ?? []).map((s) => clip(s.title || basename(s.file), s.start, s.end)),
    // a split only divides the clip on the timeline, so one piece can be picked and removed
    camera: kept.flatMap(([a, b]) => { const at = [a, ...(edit.splits ?? []).filter((t) => t > a + 0.05 && t < b - 0.05).sort((x, y) => x - y), b]; return at.slice(1).map((end, i) => ({ ...clip(said([at[i], end]) || "pause", at[i], end), from: at[i], until: end })); }),
    sfx: (edit.sfx ?? []).map((x) => ({ ...clip(x.name, x.at, x.at), end: +(to(x.at) + 0.3).toFixed(3) })),
    music: music && music !== "none" ? [clip(basename(music), kept[0][0], kept.at(-1)[1])] : [],
  } };
}

// the space a screen recording gets inside its window: as large as fits, never clipped
export function windowBox(ratio, shape) {
  const [x, y, w, h] = shape === "tall" ? [70, 330, 940, 1000] : [242, 112, 1436, 808];
  const even = (n) => Math.floor(n / 2) * 2;
  const bw = even(Math.min(w, h * ratio)), bh = even(Math.min(h, w / ratio));
  return { x: even(x + (w - bw) / 2), y: even(y + (h - bh) / 2), w: bw, h: bh };
}
const rect = (r, what) => (assert(Array.isArray(r) && r.length === 4 && r.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) && r[2] > 0 && r[3] > 0 && r[0] + r[2] <= 1.001 && r[1] + r[3] <= 1.001, `${what} is [left, top, width, height], each from 0 to 1`), r);
const PICTURE = /\.(png|jpe?g|webp)$/i;

const HERE = dirname(fileURLToPath(import.meta.url));
// the sounds that come with the project, then the person's own pack: <home>/sfx/sfx.json beside its audio, never shared
export function sounds(home = process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video")) {
  const list = Object.entries(JSON.parse(readFileSync(join(HERE, "sounds.json"), "utf8")).organic).map(([name, [x]]) => ({ name, group: "included", file: join(HERE, x.file), trim: x.trim ?? 0, hit: 0, gain: 0, volume: 0.25 }));
  const pack = join(home, "sfx", "sfx.json");
  if (!existsSync(pack)) return list;
  const { sounds: own, licence } = JSON.parse(readFileSync(pack, "utf8")), num = (v) => (Number.isFinite(v) ? v : 0);
  return [...list, ...own.filter((x) => !list.some((y) => y.name === x.name)).map((x) => ({
    name: x.name, group: x.group, file: join(home, "sfx", basename(x.file)), trim: num(x.trim), hit: num(x.hit_s), gain: num(x.gain_db), seconds: num(x.length_s),
    volume: 0.15 + 0.1 * (x.energy ?? 1), // every sound in a pack is levelled, so a bigger one starts a little louder
    kind: x.kind, feel: x.feel, when: x.when, licence: x.licence ?? licence,
  }))];
}
// their own songs, labelled in their words: <home>/music/music.json. One without its audio yet can be found, not used
export function songs(home) {
  const list = join(home, "music", "music.json");
  return existsSync(list) ? JSON.parse(readFileSync(list, "utf8")).tracks.map((t) => ({ ...t, path: t.file && [join(home, "music", basename(t.file))].find(existsSync) })) : [];
}
export function sound(name) {
  const list = sounds(), found = list.find((x) => x.name === name);
  const near = list.filter((x) => String(name).split("-").some((w) => w.length > 2 && x.name.includes(w))).slice(0, 8);
  assert(found, `no sound called ${name}. ${near.length ? `Close: ${near.map((x) => x.name).join(", ")}` : `Included: ${list.filter((x) => x.group === "included").map((x) => x.name).join(", ")}`}`);
  return found;
}
// effects are laid over the finished voice, so a long one plays on through the cuts and changing one redraws no picture.
// One whose moment was cut out goes with it.
export const cues = (sfx, kept, to) => sfx.filter((x) => kept.some(([a, b]) => x.at >= a && x.at < b)).map((x) => {
  const s = sound(x.name), start = to(x.at) - s.hit;
  return { file: s.file, at: +Math.max(0, start).toFixed(3), trim: +(s.trim + Math.max(0, -start)).toFixed(3), volume: +(Number(x.volume ?? s.volume) * 10 ** (s.gain / 20)).toFixed(4), ...(x.seconds > 0 ? { seconds: Number(x.seconds) } : {}) };
});
// quiet music under everything: { file, lufs, credit }, a file name, or "none". A name is looked for beside the video, then in <home>/music, as a file or as one of their songs
export function tune(m, dir, home) {
  if (!m || m === "none") return null;
  const t = typeof m === "string" ? { file: m } : m;
  const own = songs(home).find((x) => x.name === t.file);
  const file = [resolve(dir, t.file), join(home, "music", basename(t.file))].find(existsSync) ?? own?.path;
  assert(file, own ? `"${own.name}" has no audio file yet: ask them for it` : `no such music: ${t.file}`);
  const lufs = Number(t.lufs ?? -38);
  assert(lufs <= -20 && lufs >= -60, "music lufs goes from -60 (barely there) to -20; the voice is at -14");
  return { file, lufs, credit: t.credit ?? own?.credit };
}
// reads the whole track, so once for each file: the live view asks after every change
const loudness = (file) => once(file, "loudness", () => {
  const log = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-t", "240", "-i", file, "-vn", "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const value = +log.slice(log.lastIndexOf("Summary")).match(/I:\s+(-?[\d.]+)/)?.[1];
  assert(Number.isFinite(value) && value > -69, `no usable sound in ${file}`);
  return value;
});
// the graphics card encodes several times faster, where there is one
const nvenc = () => !spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=s=256x256:d=0.1", "-c:v", "h264_nvenc", "-f", "null", "-"]).status;
const ffmpeg = (args, cwd, timeout = 0) => new Promise((done, fail) => execFile("ffmpeg", args, { cwd, maxBuffer: 1 << 26, timeout, killSignal: "SIGKILL" }, (e, _, err) => (e ? fail(Object.assign(new Error(err.slice(-1500) || "the renderer stopped responding"), { stalled: e.killed })) : done())));

// one render of a video at a time: the studio window and the AI would otherwise write the same files together.
// The lock names its process, so one left by a stopped render is taken over.
async function alone(lock) {
  for (;;) {
    try { writeFileSync(lock, String(process.pid), { flag: "wx" }); break; } catch (e) { if (e.code !== "EEXIST") throw e; }
    let running = true;
    try { process.kill(Number(readFileSync(lock, "utf8")), 0); } catch (e) { running = e.code === "EPERM"; }
    if (running) await new Promise((r) => setTimeout(r, 500));
    else rmSync(lock, { force: true });
  }
  process.on("exit", () => rmSync(lock, { force: true }));
}

// ffmpeg keeps a frame whose time is before the limit: a time rounded up drops or adds one, and the sound slips against it
const down = (t) => (Math.floor(t * 1e6 + 1e-3) / 1e6).toFixed(6);

// what the render and the live view both start from, so they cannot disagree
const measured = new Map();
// asked of each file once: the live view lays the timeline out after every change
const once = (f, what, find) => {
  const key = `${what}|${f}|${statSync(f).mtimeMs}`;
  if (!measured.has(key)) measured.set(key, find(f));
  return measured.get(key);
};
const measure = (f) => once(f, "size", () => execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", f], { encoding: "utf8" }).trim().split(",").map(Number));
function prepare(edit, at) {
  // a track hidden in the studio window stays on the timeline but is left out of the picture and sound
  const off = new Set(edit.hidden ?? []);
  const on = { ...edit, ...Object.fromEntries(["shots", "text", "graphics", "sfx", "zooms"].filter((k) => off.has(k)).map((k) => [k, []])), ...(off.has("music") ? { music: "none" } : {}) };
  const words = respell(JSON.parse(readFileSync(at(edit.transcript), "utf8")).words, edit.respell);
  const { duration, fps } = once(at(edit.source), "source", probe), [W, H] = measure(at(edit.source));
  assert(fps, "the source has no picture");
  const shape = edit.shape ?? (H > W ? "tall" : "wide");
  assert(FRAME[shape], "shape is wide or tall");
  const kept = keeps(edit.cuts, duration, fps, edit.speed);
  const to = retime(kept);
  // graphics and the windows round screen recordings are drawn first, in finished-video time
  const shots = (on.shots ?? []).map((s) => {
    assert(existsSync(at(s.file)), `no such recording: ${s.file}`);
    if (s.crop) rect(s.crop, "crop");
    (s.hide ?? []).forEach((r) => rect(r, "hide"));
    if ((s.frame ?? look().screen ?? "full") !== "window") return s;
    const [w, h] = measure(at(s.file)), [, , cw, ch] = s.crop ?? [0, 0, 1, 1];
    return { ...s, box: windowBox((w * cw) / (h * ch), shape) };
  });
  const long = (x) => to(x.end) - to(x.start);
  const drawn = [
    ...(on.graphics ?? []).map((g) => {
      const { start, end, adjust, ...rest } = g, local = (t) => (t === undefined ? undefined : +(to(t) - to(start)).toFixed(3));
      const times = Object.fromEntries(["sub_at", "cut_at", "becomes_at", "down", "up"].filter((k) => g[k] !== undefined).map((k) => [k, local(g[k])]));
      return { ...rest, ...times, ...(g.items ? { items: g.items.map((i) => ({ ...i, at: local(i.at) })) } : {}), ...(g.file ? { file: at(g.file) } : {}), length: long(g) };
    }),
    ...shots.filter((s) => s.box).map((s) => ({ kind: "window", title: s.title ?? "", box: s.box, length: long(s) })),
  ];
  drawn.forEach((g) => assert(g.length > 0.3, `"${g.title ?? g.text ?? g.kind}" sits in a part that is cut out: move it`));
  return { off, on, words, duration, fps, W, H, shape, kept, to, shots, drawn, owed: credits(shots, existsSync(at("credits.md")) ? readFileSync(at("credits.md"), "utf8") : "") };
}

// the named clips on the studio window's timeline, worked out from the edit itself
export function timeline(dir) {
  const at = (p) => resolve(dir, p), edit = JSON.parse(readFileSync(join(dir, "transcript.cuts.json"), "utf8"));
  const { words, duration, fps, shape, kept, to } = prepare(edit, at);
  return { ...layers({ ...edit, shape, music: edit.music ?? look().music }, words, kept), fps, seconds: to(duration) };
}

// everything the studio window needs to play the edit live, in finished-video time. Nothing is rendered here
export async function scene(dir) {
  const at = (p) => resolve(dir, p), edit = JSON.parse(readFileSync(join(dir, "transcript.cuts.json"), "utf8"));
  const { off, on, words, duration, fps, shape, kept, to, shots, drawn } = prepare(edit, at);
  const home = process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video"), style = look();
  const art = drawn.length ? await graphics(drawn, { style: style.all, home, shape, cache: join(dir, "graphics"), dry: true }) : { files: [] };
  const span = (x) => ({ start: to(x.start), end: to(x.end), adjust: tidy(x.adjust) });
  const zooms = ramps(on.zooms, to, restOn(edit, shape));
  let w = (on.graphics ?? []).length;
  const spans = kept.map(([a, b, rate = 1], i) => ({ a, b, rate, at: to(a), join: off.has("camera") ? undefined : joins(kept, i, edit.transitions).join }));
  const most = shape === "tall" ? 24 : 42, m = tune(on.music ?? style.music, dir, home), picture = edit.grade ?? style.grade;
  return {
    shape, fps, seconds: to(duration), frame: FRAME[shape], face: Math.min(1, Math.max(0, Number(edit.face ?? 0.5))), source: at(edit.source), camera: !off.has("camera"),
    grade: typeof picture === "string" ? GRADES[picture] : picture ?? {}, spans,
    frames: off.has("camera") ? [] : (on.frames ?? []).map(span).filter((f) => f.adjust),
    zoom: zooms.camera,
    shots: shots.map((s, i) => ({ zoom: zooms[i], file: at(s.file), ...span(s), in: s.in ?? 0, box: s.box, crop: s.crop, hide: s.hide, back: s.box ? art.files[w++] : undefined })),
    graphics: (on.graphics ?? []).map((g, i) => ({ file: art.files[i], words: g.title ?? g.text ?? g.sub ?? g.items?.map((x) => x.text).join(" · ") ?? String(g.value ?? g.kind), ...span(g) })),
    text: (on.text ?? []).map((t) => ({ ...dress(t), text: t.text, place: t.place, accent: t.accent, ...span(t) })),
    captions: off.has("captions") ? [] : kept.flatMap((k) => part(k, words, { most }, to).captions.map((c) => ({ text: c.text, start: to(k[0]) + c.start, end: to(k[0]) + c.end }))),
    look: { font: style.font, colour: style.all?.colors?.ink, accent: style.all?.colors?.anchor, subs: edit.subtitles ? dress(edit.subtitles) : {} },
    sfx: cues(on.sfx ?? [], kept, to), music: m && { file: m.file, gain: m.lufs - loudness(m.file) },
  };
}

async function main(args) {
  const full = args.includes("--full");
  const file = args.find((x) => !x.startsWith("--"));
  assert(file, "usage: node draft.mjs transcript.cuts.json [--full]");
  const dir = dirname(resolve(file));
  await alone(join(dir, ".rendering"));
  const edit = JSON.parse(readFileSync(file, "utf8"));
  const at = (p) => resolve(p).replaceAll("\\", "/"); // paths in the cut list are relative to where you run, as cut.mjs writes them
  const { off, on, words, duration, fps, W, H, shape, kept, to, shots, drawn, owed } = prepare(edit, at), tall = shape === "tall";
  const height = tall ? (full ? 1920 : 854) : full ? H - (H % 2) : 480;
  const width = tall ? (full ? 1080 : 480) : Math.round((W * height) / H / 2) * 2;
  const cache = join(dir, full ? "parts-full" : "parts");
  mkdirSync(cache, { recursive: true });
  const style = look();
  const home = process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video");
  const picture = edit.grade ?? style.grade;
  // a hidden webcam track leaves a dark background behind everything else
  const colour = [grade(picture), (edit.hidden ?? []).includes("camera") ? "drawbox=c=0x050507:t=fill" : ""].filter(Boolean).join(",");
  if (picture?.lut) cpSync(join(home, "luts", basename(picture.lut)), join(cache, basename(picture.lut).replace(/[^\w.-]/g, "")));
  const gpu = nvenc();
  const codec = gpu
    ? ["-c:v", "h264_nvenc", "-preset", full ? "p5" : "p1", "-cq", full ? "20" : "32", "-b:v", "0"]
    : ["-c:v", "libx264", "-preset", full ? "medium" : "ultrafast", "-crf", full ? "18" : "28"];
  // a draft is scrubbed: a keyframe twice a second lets the picture follow the mouse
  if (!full) codec.push("-g", String(Math.round(fps / 2)));
  const jobs = [];
  // a font that is not installed can sit in <home>/fonts (copied here: ffmpeg filters cannot take a Windows drive path easily)
  const own = join(process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video"), "fonts");
  const fonts = existsSync(own);
  if (fonts) cpSync(own, join(cache, "fonts"), { recursive: true });
  const art = drawn.length ? await graphics(drawn, { style: style.all, home, shape, cache: join(dir, "graphics") }) : { files: [], made: 0 };
  const cards = (on.graphics ?? []).map((g, i) => ({ ...g, file: art.files[i] }));
  let w = cards.length;
  for (const s of shots) if (s.box) s.back = art.files[w++];

  const zooms = ramps(on.zooms, to, restOn(edit, shape));
  const cover = sheets(edit.overlay ?? style.all.overlay, home);
  const spread = cover.length ? dirt([...shots, ...cards].map((s) => ({ key: `${s.kind ?? s.file} ${s.start}`, clean: s.clean, start: to(s.start), end: to(s.end) })), to(duration), cover.length) : [];
  const names = kept.map((span, index) => {
    const from = to(span[0]), till = to(span[1]), within = (list = []) => list.filter((r) => r.start < till && r.end > from);
    // a recording carries the zooms on it, timed from the first frame this part plays of it
    const zoomedShots = shots.map((s, i) => (within(zooms[i]).length ? { ...s, zoom: within(zooms[i]), zoomAt: +to(Math.max(span[0], s.start)).toFixed(4) } : s));
    const p = part(span, words, { shots: zoomedShots, text: [...(on.text ?? []), ...owed], graphics: cards, frames: off.has("camera") ? [] : on.frames, most: tall ? 24 : 42 }, to);
    if (!off.has("camera") && within(zooms.camera).length) (p.zoom = within(zooms.camera)), (p.zoomAt = +from.toFixed(4));
    if (off.has("captions")) p.captions = [];
    else if (edit.subtitles) p.subtitles = dress(edit.subtitles);
    const over = spread.filter((d) => d.start < till && d.end > from).map((d) => ({ file: cover[d.sheet], flip: d.flip, start: +Math.max(0, d.start - from).toFixed(4), end: +(Math.min(d.end, till) - from).toFixed(4) }));
    if (over.length) p.over = over;
    const rate = span[2] ?? 1;
    if (!off.has("camera")) Object.assign(p, joins(kept, index, edit.transitions));
    const stamps = [edit.source, ...p.shots.map((s) => s.file), ...over.map((d) => d.file)].map((f) => statSync(f).mtimeMs);
    const name = createHash("sha1").update(JSON.stringify([3, span, p, stamps, height, shape, edit.face, at(edit.source), style, colour, gpu])).digest("hex").slice(0, 16);
    const out = join(cache, `${name}.mkv`);
    if (existsSync(out)) return `${name}.mkv`;
    const length = (span[1] - span[0]) / rate;
    const fit = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x050507,setsar=1,fps=${fps}`;
    // a tall video cuts the camera down around the face
    const face = Math.min(1, Math.max(0, Number(edit.face ?? 0.5)));
    const camera = tall ? `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}:'min(max(iw*${face}-ow/2,0),iw-ow)':(ih-oh)/2,setsar=1,fps=${fps}` : fit;
    const frames = p.frames ?? [];
    const graph = [`[0:v]setpts=(PTS-STARTPTS)/${rate},${colour ? `${colour},` : ""}${camera}${rate === 1 ? "" : ",tpad=stop_mode=clone:stop_duration=1"}[base]`];
    const inputs = ["-ss", down(span[0]), "-t", down(span[1] - span[0]), "-i", at(edit.source)];
    let input = 0, layer = 0, base = "base";
    // a transition is made from the camera either side of the cut, borrowing footage the cut removed
    for (const [side, j] of Object.entries(p.join ?? {})) {
      if (!j) continue;
      const half = j.seconds / 2;
      const [one, two] = [[j.from, j.fromRate], [j.to, j.toRate]].map(([edge, r]) => {
        inputs.push("-ss", Math.max(0, edge - half * r).toFixed(4), "-t", (j.seconds * r).toFixed(4), "-i", at(edit.source));
        graph.push(`[${++input}:v]setpts=(PTS-STARTPTS)/${r},${colour ? `${colour},` : ""}${camera},tpad=stop_mode=clone:stop_duration=${j.seconds},trim=duration=${j.seconds},format=yuv420p,settb=AVTB[j${input}]`);
        return `[j${input}]`;
      });
      const late = side === "after", shake = j.kind === "shake" ? ",crop=iw*0.94:ih*0.94:x='(iw-ow)/2*(1+sin(t*95))':y='(ih-oh)/2*(1+cos(t*71))',scale=${width}:${height}" : "";
      graph.push(`${one}${two}xfade=transition=${TRANSITIONS[j.kind]}:duration=${j.kind === "shake" ? (1 / fps).toFixed(4) : j.seconds}:offset=${j.kind === "shake" ? half : 0}${shake.replace("${width}", width).replace("${height}", height)},trim=${late ? `end=${half}` : `start=${half}`},setpts=PTS-STARTPTS+${late ? (length - half).toFixed(4) : 0}/TB[x${side}]`);
      graph.push(`[${base}][x${side}]overlay=enable='${late ? `gte(t,${(length - half - 0.001).toFixed(4)})` : `lt(t,${(half - 0.001).toFixed(4)})`}':eof_action=pass[b${side}]`);
      base = `b${side}`;
    }
    if (p.zoom) (graph.push(`[${base}]${zoomed(p.zoom, p.zoomAt, fps)}[zoomed]`), (base = "zoomed"));
    graph.push(`[${base}]${frames.length ? `split=${frames.length + 1}[v0]${frames.map((_, i) => `[c${i}]`).join("")}` : "null[v0]"}`);
    const scale = height / FRAME[shape].h;
    // size, turn, see-through and fades for one overlay. `box` is where it sits, when it is not the whole frame
    const move = (s, box) => {
      const a = s.adjust;
      if (!a) return null;
      const k = (a.scale ?? 100) / 100, turn = ((a.rotate ?? 0) * Math.PI) / 180;
      const vx = box ? box.x + box.w / 2 - width / 2 : 0, vy = box ? box.y + box.h / 2 - height / 2 : 0;
      const tx = (a.x ?? 0) * scale + k * (Math.cos(turn) * vx - Math.sin(turn) * vy), ty = (a.y ?? 0) * scale + k * (Math.sin(turn) * vx + Math.cos(turn) * vy);
      const late = Math.max(0, s.played);
      const chain = [`setpts=PTS-STARTPTS+${late.toFixed(3)}/TB`, "format=rgba"];
      // a cropped side turns see-through, so what is left stays where it was
      for (const [side, x, y, w, h] of [["cropL", 0, 0, "iw*", "ih"], ["cropT", 0, 0, "iw", "ih*"], ["cropR", "iw-iw*", 0, "iw*", "ih"], ["cropB", 0, "ih-ih*", "iw", "ih*"]]) {
        const by = a[side] / 100, of = (v) => (String(v).endsWith("*") ? `${v}${by}` : v);
        if (by) chain.push(`drawbox=x=${of(x)}:y=${of(y)}:w=${of(w)}:h=${of(h)}:color=black@0:replace=1:t=fill`);
      }
      if (a.fadeIn) chain.push(`fade=t=in:st=0:d=${a.fadeIn}:alpha=1`);
      if (a.fadeOut) chain.push(`fade=t=out:st=${Math.max(0, s.length - a.fadeOut).toFixed(3)}:d=${a.fadeOut}:alpha=1`);
      if (a.opacity !== undefined) chain.push(`colorchannelmixer=aa=${a.opacity / 100}`);
      if (k !== 1) chain.push(`scale=w='max(2,trunc(iw*${k}/2)*2)':h='max(2,trunc(ih*${k}/2)*2)'`);
      if (turn) chain.push(`rotate=a=${turn.toFixed(5)}:ow='rotw(${turn.toFixed(5)})':oh='roth(${turn.toFixed(5)})':c=none`);
      chain.push(`setpts=PTS+${(s.start - late).toFixed(3)}/TB`);
      return { chain: chain.join(","), xy: `(main_w-overlay_w)/2+${tx.toFixed(1)}:(main_h-overlay_h)/2+${ty.toFixed(1)}` };
    };
    const during = (s) => `enable='gte(t,${(s.start - 0.001).toFixed(3)})*lt(t,${(s.end - 0.001).toFixed(3)})'`;
    // an adjusted stretch of camera: cover it, then lay the moved copy on top
    frames.forEach((f, i) => {
      const m = move(f);
      graph.push(`[c${i}]trim=start=${f.start.toFixed(3)}:end=${f.end.toFixed(3)},${m.chain}[m${i}]`);
      graph.push(`[v${layer}]drawbox=c=0x050507:t=fill:${during(f)}[d${i}]`);
      graph.push(`[d${i}][m${i}]overlay=${m.xy}:${during(f)}:eof_action=pass[v${++layer}]`);
    });
    const put = (file, from, s, shape, xy = "0:0", box) => {
      inputs.push(...(PICTURE.test(file) ? ["-loop", "1", "-t", (length + 1).toFixed(3)] : ["-ss", from.toFixed(3)]), "-i", at(file));
      const n = ++input;
      // a recording shorter than its slot holds its last frame
      const m = move(s, box);
      graph.push(`${shape(`[${n}:v]`, n)},tpad=stop_mode=clone:stop_duration=${length.toFixed(3)},${s.zoom ? `${zoomed(s.zoom, s.zoomAt, fps)},` : ""}${m ? m.chain : `setpts=PTS-STARTPTS+${s.start.toFixed(3)}/TB`}[s${n}]`);
      graph.push(`[v${layer}][s${n}]overlay=${m ? m.xy : xy}:${during(s)}:eof_action=pass[v${++layer}]`);
    };
    // private things are blurred before anything else happens to the picture
    const prepare = (s) => (pad, n) => {
      let last = pad;
      (s.hide ?? []).forEach(([x, y, w, h], i) => {
        graph.push(`${last}split[h${n}a${i}][h${n}b${i}];[h${n}b${i}]crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},gblur=sigma=40:steps=2[h${n}c${i}];[h${n}a${i}][h${n}c${i}]overlay=main_w*${x}:main_h*${y}[h${n}d${i}]`);
        last = `[h${n}d${i}]`;
      });
      const crop = s.crop ? `crop=iw*${s.crop[2]}:ih*${s.crop[3]}:iw*${s.crop[0]}:ih*${s.crop[1]},` : "";
      return `${last}${crop}`;
    };
    for (const s of p.shots) {
      if (s.back) {
        const even = (n) => Math.round((n * scale) / 2) * 2, b = s.box;
        put(s.back, s.played, s, (pad) => `${pad}${fit}`);
        put(s.file, s.from, s, (pad, n) => `${prepare(s)(pad, n)}scale=${even(b.w)}:${even(b.h)}:flags=lanczos,setsar=1,fps=${fps}`, `${even(b.x)}:${even(b.y)}`, { x: even(b.x), y: even(b.y), w: even(b.w), h: even(b.h) });
      } else put(s.file, s.from, s, (pad, n) => `${prepare(s)(pad, n)}${fit}`);
    }
    const write = (file, captions, text, pad) => {
      writeFileSync(join(cache, file), ass(captions, style, text, shape, p.subtitles));
      graph.push(`[v${layer}]subtitles=${file}${fonts ? ":fontsdir=fonts" : ""}[${pad}]`);
    };
    if (over.length && p.text.length) (write(`${name}-text.ass`, [], p.text, "words"), graph.push(`[words]null[v${++layer}]`));
    for (const d of over) {
      inputs.push("-i", at(d.file));
      graph.push(`[${++input}:v]${tall ? "transpose=1," : ""}${d.flip & 1 ? "hflip," : ""}${d.flip & 2 ? "vflip," : ""}scale=${width}:${height},format=rgba[o${input}]`);
      graph.push(`[v${layer}][o${input}]overlay=${during(d)}[v${++layer}]`);
    }
    write(`${name}.ass`, p.captions, over.length ? [] : p.text, "v");
    graph.push(`[0:a]${rate === 1 ? "" : `atempo=${Math.sqrt(rate)},atempo=${Math.sqrt(rate)},apad,atrim=end=${length.toFixed(6)},`}afade=t=in:d=0.008,afade=t=out:st=${Math.max(length - 0.008, 0).toFixed(3)}:d=0.008,aresample=48000[a]`);
    jobs.push(async () => {
      // PCM sound in the parts: AAC pads each file, and the joins would drift
      // ffmpeg now and then stalls for good: a part that takes far too long is stopped and tried once more
      const run = () => ffmpeg(["-v", "error", "-y", ...inputs, "-filter_complex", graph.join(";"), "-map", "[v]", "-map", "[a]", "-t", down(length),
        ...codec, "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-c:a", "pcm_s16le", "-ar", "48000", `${name}.tmp.mkv`], cache, Math.round(90_000 + length * (full ? 60_000 : 20_000)));
      await run().catch((e) => (e.stalled ? run() : Promise.reject(e)));
      renameSync(join(cache, `${name}.tmp.mkv`), out); // a stopped render never leaves a half part behind
    });
    return `${name}.mkv`;
  });
  // a few at once: most parts are short, and starting ffmpeg is much of their cost
  const made = jobs.length;
  await Promise.all(Array.from({ length: 3 }, async () => { while (jobs.length) await jobs.shift()(); }));
  writeFileSync(join(cache, "list.txt"), names.map((n) => `file '${n}'`).join("\n"));
  const output = join(dir, full ? "final.mp4" : "draft.mp4");
  assert(![edit.source, edit.output].some((f) => f && resolve(f) === resolve(output)), `${output} would overwrite an input`);
  const loud = full ? "loudnorm=I=-14:TP=-1.5:LRA=7,aresample=48000" : "anull";
  const total = to(duration), m = tune(on.music ?? style.music, dir, home);
  const effects = cues(on.sfx ?? [], kept, to), inputs = effects.flatMap((x) => ["-i", x.file]);
  const mix = effects.map((x, i) => `[${i + 1}:a]atrim=start=${x.trim}${x.seconds ? `:duration=${x.seconds},afade=t=out:st=${Math.max(0, x.trim + x.seconds - 0.15)}:d=0.15` : ""},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(x.at * 1000)}:all=1,volume=${x.volume}[x${i}]`);
  mix.push(`[0:a]${effects.length ? `${effects.map((_, i) => `[x${i}]`).join("")}amix=inputs=${effects.length + 1}:duration=first:normalize=0,` : ""}${loud}[voice]`);
  if (m) {
    inputs.push("-stream_loop", "-1", "-i", m.file);
    mix.push(`[${effects.length + 1}:a]aresample=48000,volume=${(m.lufs - loudness(m.file)).toFixed(1)}dB,afade=t=in:d=1.5,afade=t=out:st=${Math.max(0, total - 3).toFixed(2)}:d=3[music]`, "[voice][music]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.84:level=0[a]");
  }
  const audio = [...inputs, "-filter_complex", mix.join(";"), "-map", "0:v", "-map", m ? "[a]" : "[voice]"];
  await ffmpeg(["-v", "error", "-y", "-f", "concat", "-i", join(cache, "list.txt"), ...audio, "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", join(cache, "whole.mp4")]);
  // swapped in whole, so nothing playing the last one ever sees half a file
  renameSync(join(cache, "whole.mp4"), output);
  if (m?.credit) console.log(`Music credit for the description: ${m.credit}`);
  if (art.made) console.log(`${art.made} graphics drawn`);
  console.log(`${output}: ${names.length} parts, ${made} rendered, ${names.length - made} reused`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main(process.argv.slice(2));
