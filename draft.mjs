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
import assert from "node:assert";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { keeps, probe, retime } from "./cut.mjs";
import { FRAME, graphics } from "./graphics.mjs";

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

// the person's caption look, from their own style file: { "captionFont": "Geist", "colors": { "ink": "#EDEDF0" } }
export function look(home = process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video")) {
  const file = join(home, "style.json");
  const s = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const hex = s.captionColor?.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  const accent = s.colors?.anchor?.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  return { all: s, screen: s.screen, music: s.music, grade: s.grade, accent: accent ? `&H00${accent[3]}${accent[2]}${accent[1]}` : "&H00FF4DA6", font: String(s.captionFont ?? s.font ?? "Arial").replace(/[,\r\n]/g, ""), colour: hex ? `&H00${hex[3]}${hex[2]}${hex[1]}` : "&H00FFFFFF" };
}

// text on screen: flat fade and a short rise, never a zoom
const PLACES = { wide: { top: [960, 190], middle: [960, 520] }, tall: { top: [540, 420], middle: [540, 860] } };
const title = (t, accent, shape) => {
  const [x, y] = PLACES[shape][t.place] ?? PLACES[shape].top;
  const words = String(t.text).replace(/[{}\\]/g, "").replace(/\r?\n/g, "\\N");
  return `Dialogue: 1,${stamp(t.start)},${stamp(t.end)},Title,,0,0,0,,{\\an5\\move(${x},${y + 30},${x},${y},0,250)\\fad(${t.fadeIn ?? 250},${t.fadeOut ?? 150})${t.accent ? `\\c${accent}&` : ""}}${words}\n`;
};

export const ass = (list, { font, colour, accent } = { font: "Arial", colour: "&H00FFFFFF", accent: "&H00FF4DA6" }, text = [], shape = "wide") => `[Script Info]
ScriptType: v4.00+
PlayResX: ${FRAME[shape].w}
PlayResY: ${FRAME[shape].h}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,${font},58,${colour},${colour},&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,4,1,2,${shape === "tall" ? "90,150,470" : "80,80,44"},1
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
export function part([a, b], words, { shots = [], text = [], graphics = [], most } = {}, to = (t) => t) {
  const clip = (s, e) => ({ start: Math.max(s, a) - a, end: Math.min(e, b) - a });
  const played = (s) => +(to(Math.max(a, s.start)) - to(s.start)).toFixed(4);
  const here = (list) => list.filter((s) => s.start < b && s.end > a);
  return {
    // text carried over a join does not fade again
    text: here(text).map((t) => ({ text: t.text, place: t.place, accent: t.accent, ...clip(t.start, t.end), ...(t.start < a ? { fadeIn: 0 } : {}), ...(t.end > b ? { fadeOut: 0 } : {}) })),
    captions: lines(words.filter((w) => (w.start + w.end) / 2 >= a && (w.start + w.end) / 2 < b), most).map((l) => ({ ...l, ...clip(l.start, l.end) })),
    // a graphic covers a shot, so it comes last
    shots: [
      ...here(shots).map((s) => ({ file: s.file, ...clip(s.start, s.end), from: +((s.in ?? 0) + played(s)).toFixed(4), ...(s.back ? { back: s.back, played: played(s), box: s.box } : {}), ...(s.crop ? { crop: s.crop } : {}), ...(s.hide ? { hide: s.hide } : {}) })),
      ...here(graphics).map((g) => ({ file: g.file, ...clip(g.start, g.end), from: played(g) })),
    ],
  };
}

// everything on screen and in the ear as named clips, in finished-video time, for the studio window
export function layers(edit, words, kept) {
  const to = retime(kept), clip = (label, from, until) => ({ label: String(label), start: +to(from).toFixed(3), end: +to(until).toFixed(3) });
  const said = ([a, b]) => words.filter((w) => w.start < b && w.end > a).slice(0, 6).map((w) => w.word).join(" ");
  const music = edit.music?.file ?? edit.music;
  return { kept, layers: {
    captions: kept.flatMap((k) => part(k, words, { most: edit.shape === "tall" ? 24 : 42 }, to).captions.map((c) => clip(c.text, k[0] + c.start, k[0] + c.end))),
    text: (edit.text ?? []).map((t) => clip(t.text, t.start, t.end)),
    graphics: (edit.graphics ?? []).map((g) => clip(g.title ?? g.text ?? g.sub ?? g.kind, g.start, g.end)),
    shots: (edit.shots ?? []).map((s) => clip(s.title || basename(s.file), s.start, s.end)),
    camera: kept.map((k) => clip(said(k) || "pause", ...k)),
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
    kind: x.kind, feel: x.feel, when: x.when, licence,
  }))];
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
// quiet music under everything: { file, lufs, credit }, a file name, or "none". A name is looked for beside the video, then in <home>/music
export function tune(m, dir, home) {
  if (!m || m === "none") return null;
  const t = typeof m === "string" ? { file: m } : m;
  const file = [resolve(dir, t.file), join(home, "music", basename(t.file))].find(existsSync);
  assert(file, `no such music: ${t.file}`);
  const lufs = Number(t.lufs ?? -38);
  assert(lufs <= -20 && lufs >= -60, "music lufs goes from -60 (barely there) to -20; the voice is at -14");
  return { file, lufs, credit: t.credit };
}
const loudness = (file) => {
  const log = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-t", "240", "-i", file, "-vn", "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const value = +log.slice(log.lastIndexOf("Summary")).match(/I:\s+(-?[\d.]+)/)?.[1];
  assert(Number.isFinite(value) && value > -69, `no usable sound in ${file}`);
  return value;
};
// the graphics card encodes several times faster, where there is one
const nvenc = () => !spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=s=256x256:d=0.1", "-c:v", "h264_nvenc", "-f", "null", "-"]).status;
const ffmpeg = (args, cwd) => new Promise((done, fail) => execFile("ffmpeg", args, { cwd, maxBuffer: 1 << 26 }, (e, _, err) => (e ? fail(new Error(err.slice(-1500))) : done())));

async function main(args) {
  const full = args.includes("--full");
  const file = args.find((x) => !x.startsWith("--"));
  assert(file, "usage: node draft.mjs transcript.cuts.json [--full]");
  const edit = JSON.parse(readFileSync(file, "utf8"));
  const dir = dirname(resolve(file));
  const at = (p) => resolve(p).replaceAll("\\", "/"); // paths in the cut list are relative to where you run, as cut.mjs writes them
  const { words } = JSON.parse(readFileSync(edit.transcript, "utf8"));
  const { duration, fps } = probe(edit.source);
  assert(fps, "the source has no picture");
  const measure = (f) => execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", f], { encoding: "utf8" }).trim().split(",").map(Number);
  const [W, H] = measure(edit.source);
  const shape = edit.shape ?? (H > W ? "tall" : "wide"), tall = shape === "tall";
  assert(FRAME[shape], "shape is wide or tall");
  const height = tall ? (full ? 1920 : 854) : full ? H - (H % 2) : 480;
  const width = tall ? (full ? 1080 : 480) : Math.round((W * height) / H / 2) * 2;
  const cache = join(dir, full ? "parts-full" : "parts");
  mkdirSync(cache, { recursive: true });
  const style = look();
  const home = process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video");
  const picture = edit.grade ?? style.grade;
  const colour = grade(picture);
  if (picture?.lut) cpSync(join(home, "luts", basename(picture.lut)), join(cache, basename(picture.lut).replace(/[^\w.-]/g, "")));
  const gpu = nvenc();
  const codec = gpu
    ? ["-c:v", "h264_nvenc", "-preset", full ? "p5" : "p1", "-cq", full ? "20" : "32", "-b:v", "0"]
    : ["-c:v", "libx264", "-preset", full ? "medium" : "ultrafast", "-crf", full ? "18" : "28"];
  const jobs = [];
  // a font that is not installed can sit in <home>/fonts (copied here: ffmpeg filters cannot take a Windows drive path easily)
  const own = join(process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video"), "fonts");
  const fonts = existsSync(own);
  if (fonts) cpSync(own, join(cache, "fonts"), { recursive: true });
  const kept = keeps(edit.cuts, duration, fps);
  const to = retime(kept);
  // graphics and the windows round screen recordings are drawn first, in finished-video time
  const shots = (edit.shots ?? []).map((s) => {
    assert(existsSync(at(s.file)), `no such recording: ${s.file}`);
    if (s.crop) rect(s.crop, "crop");
    (s.hide ?? []).forEach((r) => rect(r, "hide"));
    if ((s.frame ?? style.screen ?? "full") !== "window") return s;
    const [w, h] = measure(at(s.file)), [, , cw, ch] = s.crop ?? [0, 0, 1, 1];
    return { ...s, box: windowBox((w * cw) / (h * ch), shape) };
  });
  const long = (x) => to(x.end) - to(x.start);
  const drawn = [
    ...(edit.graphics ?? []).map((g) => {
      const { start, end, ...rest } = g, local = (t) => (t === undefined ? undefined : +(to(t) - to(start)).toFixed(3));
      const times = Object.fromEntries(["sub_at", "cut_at", "becomes_at", "down", "up"].filter((k) => g[k] !== undefined).map((k) => [k, local(g[k])]));
      return { ...rest, ...times, ...(g.items ? { items: g.items.map((i) => ({ ...i, at: local(i.at) })) } : {}), ...(g.file ? { file: at(g.file) } : {}), length: long(g) };
    }),
    ...shots.filter((s) => s.box).map((s) => ({ kind: "window", title: s.title ?? "", box: s.box, length: long(s) })),
  ];
  drawn.forEach((g) => assert(g.length > 0.3, `"${g.title ?? g.text ?? g.kind}" sits in a part that is cut out: move it`));
  const art = drawn.length ? await graphics(drawn, { style: style.all, home, shape, cache: join(dir, "graphics") }) : { files: [], made: 0 };
  const cards = (edit.graphics ?? []).map((g, i) => ({ ...g, file: art.files[i] }));
  let w = cards.length;
  for (const s of shots) if (s.box) s.back = art.files[w++];

  const names = kept.map((span) => {
    const p = part(span, words, { shots, text: edit.text, graphics: cards, most: tall ? 24 : 42 }, to);
    const stamps = [edit.source, ...p.shots.map((s) => s.file)].map((f) => statSync(f).mtimeMs);
    const name = createHash("sha1").update(JSON.stringify([span, p, stamps, height, shape, edit.face, at(edit.source), style, colour, gpu])).digest("hex").slice(0, 16);
    const out = join(cache, `${name}.mkv`);
    if (existsSync(out)) return `${name}.mkv`;
    const length = span[1] - span[0];
    const fit = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x050507,setsar=1,fps=${fps}`;
    // a tall video cuts the camera down around the face
    const face = Math.min(1, Math.max(0, Number(edit.face ?? 0.5)));
    const camera = tall ? `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}:'min(max(iw*${face}-ow/2,0),iw-ow)':(ih-oh)/2,setsar=1,fps=${fps}` : fit;
    const graph = [`[0:v]${colour ? `${colour},` : ""}${camera}[v0]`];
    const inputs = ["-ss", span[0].toFixed(4), "-t", length.toFixed(4), "-i", at(edit.source)];
    let input = 0, layer = 0;
    const scale = height / FRAME[shape].h;
    const put = (file, from, s, shape, xy = "0:0") => {
      inputs.push(...(PICTURE.test(file) ? ["-loop", "1", "-t", (length + 1).toFixed(3)] : ["-ss", from.toFixed(3)]), "-i", at(file));
      const n = ++input;
      // a recording shorter than its slot holds its last frame
      graph.push(`${shape(`[${n}:v]`, n)},tpad=stop_mode=clone:stop_duration=${length.toFixed(3)},setpts=PTS-STARTPTS+${s.start.toFixed(3)}/TB[s${n}]`);
      graph.push(`[v${layer}][s${n}]overlay=${xy}:enable='gte(t,${(s.start - 0.001).toFixed(3)})*lt(t,${(s.end - 0.001).toFixed(3)})':eof_action=pass[v${++layer}]`);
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
        put(s.file, s.from, s, (pad, n) => `${prepare(s)(pad, n)}scale=${even(b.w)}:${even(b.h)}:flags=lanczos,setsar=1,fps=${fps}`, `${even(b.x)}:${even(b.y)}`);
      } else put(s.file, s.from, s, (pad, n) => `${prepare(s)(pad, n)}${fit}`);
    }
    writeFileSync(join(cache, `${name}.ass`), ass(p.captions, style, p.text, shape));
    graph.push(`[v${layer}]subtitles=${name}.ass${fonts ? ":fontsdir=fonts" : ""}[v]`);
    graph.push(`[0:a]afade=t=in:d=0.008,afade=t=out:st=${Math.max(length - 0.008, 0).toFixed(3)}:d=0.008,aresample=48000[a]`);
    jobs.push(async () => {
      // PCM sound in the parts: AAC pads each file, and the joins would drift
      await ffmpeg(["-v", "error", "-y", ...inputs, "-filter_complex", graph.join(";"), "-map", "[v]", "-map", "[a]", "-t", length.toFixed(4),
        ...codec, "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-c:a", "pcm_s16le", "-ar", "48000", `${name}.tmp.mkv`], cache);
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
  const total = to(duration), m = tune(edit.music ?? style.music, dir, home);
  const effects = cues(edit.sfx ?? [], kept, to), inputs = effects.flatMap((x) => ["-i", x.file]);
  const mix = effects.map((x, i) => `[${i + 1}:a]atrim=start=${x.trim}${x.seconds ? `:duration=${x.seconds},afade=t=out:st=${Math.max(0, x.trim + x.seconds - 0.15)}:d=0.15` : ""},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(x.at * 1000)}:all=1,volume=${x.volume}[x${i}]`);
  mix.push(`[0:a]${effects.length ? `${effects.map((_, i) => `[x${i}]`).join("")}amix=inputs=${effects.length + 1}:duration=first:normalize=0,` : ""}${loud}[voice]`);
  if (m) {
    inputs.push("-stream_loop", "-1", "-i", m.file);
    mix.push(`[${effects.length + 1}:a]aresample=48000,volume=${(m.lufs - loudness(m.file)).toFixed(1)}dB,afade=t=in:d=1.5,afade=t=out:st=${Math.max(0, total - 3).toFixed(2)}:d=3[music]`, "[voice][music]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.84:level=0[a]");
  }
  const audio = [...inputs, "-filter_complex", mix.join(";"), "-map", "0:v", "-map", m ? "[a]" : "[voice]"];
  await ffmpeg(["-v", "error", "-y", "-f", "concat", "-i", join(cache, "list.txt"), ...audio, "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", join(cache, "whole.mp4")]);
  // swapped in whole, so a studio window playing the last one never sees half a file
  const board = join(dir, "layers.json"), old = existsSync(board) ? JSON.parse(readFileSync(board, "utf8")) : {};
  writeFileSync(board, JSON.stringify({ ...old, [basename(output)]: layers({ ...edit, shape, music: edit.music ?? style.music }, words, kept) }));
  renameSync(join(cache, "whole.mp4"), output);
  if (m?.credit) console.log(`Music credit for the description: ${m.credit}`);
  if (art.made) console.log(`${art.made} graphics drawn`);
  console.log(`${output}: ${names.length} parts, ${made} rendered, ${names.length - made} reused`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main(process.argv.slice(2));
