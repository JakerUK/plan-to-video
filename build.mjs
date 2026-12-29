// plan.json -> HyperFrames project in video/ :  node build.mjs [plan.json] [--check]
// --check validates the plan and stops.
import assert from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { captionLines, captions, COLORS, icons, layouts, LEVELS, mix, scene, SHAPES, SLOTS, useShape, useStyle } from "./templates.mjs";
import { effectVolume, musicGain, timeline } from "./story.mjs";

const args = process.argv.slice(2).filter((a) => a !== "--check");
const plan = {
  format: "talking-head", shape: "wide", style: "calm-dark", output: "output.mp4", captions: "off", transcript: "transcript.json", fps: 30, voice_lufs: -14, sfx: "organic",
  ...JSON.parse(readFileSync(args[0] ?? "plan.json", "utf8")),
};
const sfx = JSON.parse(readFileSync(new URL("sounds.json", import.meta.url), "utf8"));
assert(plan.sounds || sfx[plan.sfx], `no sound style called "${plan.sfx}": use ${Object.keys(sfx).join(", ")}`);
plan.sounds ??= sfx[plan.sfx];
const camera = plan.format === "talking-head"; // the other formats have no speaker on screen
if (camera) plan.source ??= "clip.mp4";
const styleFile = /[\\/.]/.test(plan.style) ? plan.style : new URL(`styles/${plan.style}.json`, import.meta.url);
assert(existsSync(styleFile), `no style called ${plan.style}`);
const style = useStyle(JSON.parse(readFileSync(styleFile, "utf8")));
const colors = style.colors;
plan.animation ??= style.animation;
assert(SHAPES[plan.shape], `shape must be one of ${Object.keys(SHAPES)}`);
const { w: W, h: H, split } = useShape(plan.shape);
const tall = plan.shape === "tall";
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { stdio: "inherit" });

// --- validate ---
assert(["talking-head", "faceless", "demo"].includes(plan.format), `unknown format ${plan.format}`);
assert(["off", "webcam", "always"].includes(plan.captions), "captions must be off, webcam or always");
assert(plan.captions !== "webcam" || camera, `${plan.format} videos have no webcam: set captions to always or off`);
assert(LEVELS[plan.animation], `animation must be one of ${Object.keys(LEVELS)}`);
let clock = 0;
for (const s of plan.scenes) {
  assert(/^[a-z][a-z0-9-]*$/.test(s.id) && !["main", "captions"].includes(s.id), `bad scene id: ${s.id}`);
  assert.equal(s.start, clock, `${s.id}: gap or overlap at ${clock}`);
  s.mode ??= camera ? "pip" : "full";
  assert(camera || s.mode === "full", `${s.id}: ${plan.format} videos have no speaker, so every scene is "full"`);
  assert(["webcam", "pip", "full"].includes(s.mode), `${s.id}: bad mode`);
  assert(!s.layout || layouts[s.layout], `${s.id}: unknown layout ${s.layout}`);
  assert(!s.layout || s.items?.length, `${s.id}: layout without items`);
  s.items ??= [];
  assert(!s.transition || plan.sounds[s.transition], `${s.id}: unknown sound ${s.transition}`);
  for (const i of s.items) {
    const name = `${s.id}: "${i.text ?? i.kind ?? i.file ?? i.need ?? "item"}"`;
    for (const p of [i.tap, i.to]) assert(!p || (p.length === 2 && p.every((v) => v >= 0 && v <= 1)), `${name}: points on a screen go from 0 to 1`);
    assert(!i.zoom || (i.zoom >= 0.5 && i.zoom <= 5), `${name}: zoom goes from 0.5 to 5`);
    assert(!i.sound || plan.sounds[i.sound], `${name}: unknown sound ${i.sound}`);
    assert(i.at >= s.start && i.at < s.end, `${name} is outside the scene`);
    for (const k of ["strike_at", "full_at", "out"]) assert(i[k] === undefined || (i[k] > i.at && i[k] <= s.end), `${name}: bad ${k}`);
    assert(!i.icon || icons.includes(i.icon), `${name}: unknown icon ${i.icon}`);
    assert(!i.color || COLORS.includes(i.color), `${name}: unknown color ${i.color}`);
    assert(s.layout !== "float" || i.kind === "clutter" || SLOTS[i.slot], `${name}: unknown slot ${i.slot}`);
  }
  clock = s.end;
}
assert.equal(clock, plan.duration, "last scene must end at duration");
assert.equal(new Set(plan.scenes.map((s) => s.id)).size, plan.scenes.length, "duplicate scene id");
const allSounds = Object.values(plan.sounds).flat();
for (const s of allSounds) assert(s.license.startsWith("CC0") && s.source && existsSync(s.file), `sound not CC0, sourced and present: ${s.file}`);

// --- b-roll: missing footage falls back, and an unchanged webcam view gets no whoosh ---
let prev = null;
for (const s of plan.scenes) {
  const b = s.broll;
  if (b?.file) assert(existsSync(b.file), `b-roll not found: ${b.file}`);
  if (b && !b.file) {
    console.log(`MISSING B-ROLL ${b.start}-${b.end}s ${b.required ? "(needed)" : "(optional)"}: ${b.need}`);
    if (s.fallback_mode) s.mode = s.fallback_mode;
  }
  for (const i of s.items) {
    if (s.layout === "device" && i.need && !i.file) console.log(`MISSING SCREEN ${i.at}s: ${i.need}`);
    for (const f of [i.file, i.logo]) if (f) assert(existsSync(f), `file not found: ${f}`);
  }
  if (tall && s.mode === "webcam" && s.layout === "float") s.mode = "pip"; // no room beside a speaker: the cards go above
  if (prev?.mode === "webcam" && s.mode === "webcam") s.transition = null;
  prev = s;
}

// --- captions: a scene's own "captions": true or false beats the setting for the whole video ---
const sceneAt = (t) => plan.scenes.find((s) => t >= s.start && t < s.end);
const captionView = (t) => {
  const s = sceneAt(t);
  if (!s || !(s.captions ?? (plan.captions === "always" || (plan.captions === "webcam" && s.mode === "webcam")))) return null;
  if (s.broll?.file && t >= s.broll.start && t < s.broll.end) return camera ? "pip footage" : "full footage";
  return s.mode === "webcam" ? "webcam footage" : s.mode;
};
let lines = [];
if (plan.captions !== "off" || plan.scenes.some((s) => s.captions)) {
  assert(existsSync(plan.transcript), `captions need ${plan.transcript}: run transcribe.py on the recording first`);
  const { words } = JSON.parse(readFileSync(plan.transcript, "utf8"));
  lines = captionLines(words.filter((w) => w.word && w.start < plan.duration), captionView);
}

if (process.argv.includes("--check")) {
  console.log(`Plan is valid: ${plan.scenes.length} scenes, ${plan.duration}s`);
  process.exit();
}

// --- media ---
assert(!plan.source || existsSync(plan.source), `recording not found: ${plan.source}`);
for (const d of ["video/assets", "video/compositions"]) mkdirSync(d, { recursive: true });
rmSync("video/compositions", { recursive: true });
mkdirSync("video/compositions");
// Prepared media is kept between builds, and thrown away when the source video or frame rate changes.
const src = plan.source && statSync(plan.source);
const stamp = [plan.format, plan.source, src?.size, src?.mtimeMs, plan.fps, plan.voice_lufs, JSON.stringify(style.room)].join("|");
const stampFile = "video/assets/source.txt";
if (!existsSync(stampFile) || readFileSync(stampFile, "utf8") !== stamp) {
  rmSync("video/assets", { recursive: true });
  mkdirSync("video/assets");
  writeFileSync(stampFile, stamp);
}
// Write to a temporary name first, so an interrupted build never leaves half a file behind.
const make = (out, fn) => {
  if (existsSync(out)) return;
  const tmp = out.replace(/(\.\w+)$/, ".part$1");
  fn(tmp);
  renameSync(tmp, out);
};
const loudness = (file, ...cut) => {
  const log = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...cut, "-i", file, "-vn", "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const lufs = parseFloat(log.slice(log.lastIndexOf("Summary")).match(/I:\s+(-?[\d.]+)/)?.[1]);
  assert(Number.isFinite(lufs) && lufs > -69, `no usable audio in ${file}`);
  return lufs;
};
const x264 = ["-c:v", "libx264", "-g", String(plan.fps), "-pix_fmt", "yuv420p"];
const steady = `fps=${plan.fps}:start_time=0`; // phones and OBS often record a variable frame rate
if (camera) make("video/assets/clip.mp4", (out) => ff("-i", plan.source, "-an", "-vf", `${steady},scale='min(iw,2880)':-2`, ...x264, "-crf", "14", out));
if (plan.source) make("video/assets/voice.wav", (out) => {
  // Bring any recording to the same starting level, compress gently, then set the final loudness.
  const lufs = loudness(plan.source);
  const pre = `aresample=48000:async=1:first_pts=0,highpass=f=70,volume=${(-20 - lufs).toFixed(1)}dB,acompressor=threshold=-22dB:ratio=3:attack=8:release=150:makeup=2`;
  ff("-i", plan.source, "-vn", "-af", `${pre},loudnorm=I=${plan.voice_lufs}:TP=-1.5:LRA=7`, "-ar", "48000", out);
});
// The recording is placed in its own 1920x1080 space, which "face" and "pip_crop" use. A tall video of an upright recording uses 1080x1920.
const upright = camera && tall && +execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=/", "video/assets/clip.mp4"], { encoding: "utf8" }).split("/").reduce((w, h) => w / h) < 1;
const [CW, CH] = upright ? [1080, 1920] : [1920, 1080];
const plate = `plate${upright ? "-upright" : ""}.mp4`;
// Slightly softened, darkened copy of the footage: the far layer when something sits behind the speaker.
if (camera) make(`video/assets/${plate}`, (out) => ff("-i", "video/assets/clip.mp4", "-an", "-vf", `scale=${CW}:${CH}:force_original_aspect_ratio=increase,crop=${CW}:${CH},gblur=sigma=${style.room.blur},eq=brightness=${-style.room.darken}`, ...x264, "-crf", "18", out));
if (camera) make("video/assets/matte.webm", (out) => {
  console.log("Cutting the speaker out locally (slow: a few frames a second)...");
  execFileSync("npx", ["hyperframes", "remove-background", "video/assets/clip.mp4", "-o", out, "--quality", "best"], { stdio: "inherit", shell: true });
});
// Pull the matte in by two pixels and soften it, which removes the light fringe around the speaker.
if (camera) make("video/assets/cutout.webm", (out) => ff("-c:v", "libvpx-vp9", "-i", "video/assets/matte.webm", "-filter_complex", "[0:v]split[c][m];[m]alphaextract,erosion,erosion,gblur=sigma=1.2[a];[c][a]alphamerge", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", "-crf", "14", "-b:v", "0", "-g", String(plan.fps), "-row-mt", "1", "-cpu-used", "4", out));
// Average level of each effect in dB. The voice averages about -15, so these are felt more than heard.
const alone = plan.music && !plan.source; // each effect is then set against the music around it, below
const LEVEL = { click: -41, key: -42, pop: -42, land: -44, swoosh: -43, "swoosh-out": -45, ...style.sfx_levels, ...plan.sfx_levels };
// No spike may go higher than this. An average hides spikes, and spikes are what sound too loud.
const PEAK = alone ? -1 : -20;
const takes = {};
for (const [kind, list] of Object.entries(plan.sounds)) {
  assert(kind in LEVEL, `no level set for sound "${kind}"`);
  takes[kind] = list.map((s, n) => {
    const out = `video/assets/${kind}-${n + 1}.wav`;
    // soften the top end so nothing sounds sharp
    const chain = `atrim=start=${s.trim ?? 0},asetpts=PTS-STARTPTS,highpass=f=120,lowpass=f=${s.top ?? 4500}`;
    const log = spawnSync("ffmpeg", ["-hide_banner", "-i", s.file, "-af", `${chain},atrim=end=${kind.startsWith("swoosh") ? 0.6 : 0.1},volumedetect`, "-f", "null", "-"], { encoding: "utf8" }).stderr;
    const mean = parseFloat(log.match(/mean_volume: (-?[\d.]+)/)?.[1]);
    const max = parseFloat(log.match(/max_volume: (-?[\d.]+)/)?.[1]);
    assert(Number.isFinite(mean) && Number.isFinite(max), `could not measure ${s.file}`);
    ff("-i", s.file, "-af", `${chain},volume=${(alone ? PEAK - max : Math.min(LEVEL[kind] - mean, PEAK - max)).toFixed(2)}dB`, "-ar", "48000", "-ac", "2", out);
    const dur = +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out], { encoding: "utf8" });
    return { src: `assets/${basename(out)}`, dur };
  });
}

// --- music: follows the story, below the voice, or carrying the film when nobody speaks ---
if (plan.music) {
  const m = plan.music, beats = plan.story ? timeline(plan) : [];
  assert(m.file && existsSync(m.file) && m.title && m.license && m.source, "music needs a file, title, license and source: docs/SOUND.md");
  assert(beats.length, "music follows the story: add one to the plan");
  const start = m.start ?? 0, long = +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", m.file], { encoding: "utf8" });
  assert(long - start >= plan.duration, `music is ${(long - start).toFixed(1)}s and the video ${plan.duration}s: choose a longer track or an earlier "start"`);
  const lufs = loudness(m.file, "-ss", String(start), "-t", String(plan.duration));
  ff("-ss", String(start), "-t", String(plan.duration), "-i", m.file, "-af", `aresample=48000,volume=${(-lufs).toFixed(2)}dB:precision=double,asetnsamples=n=256,volume='${musicGain(beats, plan.source ? plan.voice_lufs : null, m.trim ?? 0)}':eval=frame:precision=double,afade=t=out:st=${Math.max(0, plan.duration - 1.2)}:d=1.2,alimiter=limit=0.8:level=0`, "-c:a", "pcm_s16le", "video/assets/music.wav");
  if (m.credit) console.log(`Paste in your description: ${m.credit}`);
}

// --- sound cues (alternating takes) ---
const count = {};
const cues = plan.scenes
  .flatMap((s) => [...(s.transition ? [{ kind: s.transition, at: s.start }] : []), ...s.items.filter((i) => i.sound).map((i) => ({ kind: i.sound, at: i.at + 1 / plan.fps }))])
  .map((c, n) => {
    assert(takes[c.kind], `no sound called ${c.kind}`);
    count[c.kind] = (count[c.kind] ?? -1) + 1;
    return { ...c, id: `sfx-${n + 1}`, ...takes[c.kind][count[c.kind] % takes[c.kind].length] };
  });
// Average, loudest 50 ms and highest spike, weighed as ears and small speakers do: little bass, more of the top.
const strength = (file, ...cut) => {
  const weigh = "aresample=48000,aformat=channel_layouts=stereo:sample_fmts=fltp,pan=mono|c0=0.5*c0+0.5*c1,asplit[a][b];[a]highpass=f=200[a];[b]highpass=f=1700,volume=0.5[b];[a][b]amix=normalize=0,aformat=sample_fmts=flt";
  const { stdout } = spawnSync("ffmpeg", ["-v", "error", ...cut, "-i", file, "-filter_complex", weigh, "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
  assert(stdout?.length, `could not measure ${file}`);
  const x = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~3)));
  const db = (v) => 20 * Math.log10(v + 1e-9), wide = Math.min(2400, x.length);
  let all = 0, sum = 0, loudest = 0, peak = 0;
  for (let n = 0; n < x.length; n++) {
    const p = x[n] ** 2;
    all += p;
    sum += p - (n >= wide ? x[n - wide] ** 2 : 0);
    loudest = Math.max(loudest, sum);
    peak = Math.max(peak, Math.abs(x[n]));
  }
  return { rms: db(Math.sqrt(all / x.length)), loudest: db(Math.sqrt(loudest / wide)), peak: db(peak) };
};
const volume = (c) => {
  if (!alone) return 1;
  const fx = strength(`video/${c.src}`);
  return effectVolume(c.kind, { rms: fx.loudest, peak: fx.peak }, strength("video/assets/music.wav", "-ss", String(Math.max(0, c.at - 0.5)), "-t", "1"));
};
const audio = cues.map((c, n) => `<audio id="${c.id}" class="clip" src="${c.src}" data-start="${c.at.toFixed(3)}" data-duration="${Math.min(c.dur, plan.duration - c.at).toFixed(3)}" data-track-index="${5 + (n % 2)}" data-volume="${volume(c)}"></audio>`);

// --- camera: the footage and the cutout move together ---
const crop = { l: 330, r: 330, t: 230, b: 0, ...plan.pip_crop }; // source pixels outside the small frame
// Your face's x and the y that zooms hold still. The full height pins the bottom edge, so a low framing never loses your chin.
const [faceX, holdY] = plan.face ?? [CW / 2, CH];
// Tall: the speaker fills the frame edge to edge from "split" down, and the crop follows the face.
const scale = tall ? Math.max(W / CW, (H - split) / (CH - crop.t - crop.b)) : 0.4, margin = 64;
const follow = (z, to) => Math.min(0, Math.max(W - CW * z, to - faceX * z));
if (tall) Object.assign(crop, { l: -follow(scale, W / 2) / scale, b: CH - crop.t - (H - split) / scale });
if (tall) crop.r = CW - crop.l - W / scale;
const pip = tall ? { x: -crop.l * scale, y: split - crop.t * scale, w: W, h: H - split } : { x: W - margin - (W - crop.r) * scale, y: H - margin - (H - crop.b) * scale, w: (W - crop.l - crop.r) * scale, h: (H - crop.t - crop.b) * scale };
const OPEN = "inset(0px 0px 0px 0px round 0px 0px 0px 0px)";
// Where your face lands on screen. Travel is limited by the footage: zoom in, or record wider, to go further.
// Tall: always the middle, as there is no room beside you.
const TARGET = tall ? { left: W / 2, center: W / 2, right: W / 2 } : { left: 640, center: W / 2, right: 1280 };
const view = ({ mode, zoom = 1, side = "center" }) => {
  if (mode === "webcam") {
    const fill = Math.max(W / CW, H / CH), z = zoom * fill; // the recording always fills the frame
    const pos = { x: +follow(z, TARGET[side]).toFixed(2), y: +((1 - zoom) * holdY * fill).toFixed(2), scale: z, opacity: 1 };
    return [{ ...pos, clipPath: OPEN }, { ...pos, clipPath: OPEN }];
  }
  const pos = { x: pip.x, y: pip.y, scale, opacity: mode === "full" ? 0 : 1 };
  const box = { ...pos, clipPath: `inset(${crop.t}px ${crop.r}px ${crop.b}px ${crop.l}px round ${tall ? "36px 36px 0px 0px" : "70px 70px 70px 70px"})` };
  return [box, box];
};
// Camera moves inside a webcam scene. Written out in "camera", or worked out from which side the text is on.
const MOVE = { cut: 0, snap: 0.2, slide: 0.9 };
const sideOf = (i) => i.side ?? (i.slot ? (i.slot[0] === "l" ? "left" : "right") : null);
const cameraOf = (s) => {
  if (s.mode !== "webcam") return [];
  if (s.camera) return s.camera;
  if (tall) return []; // words go above you, so there is nothing to make room for
  return s.items.filter(sideOf).map((i) => ({ at: Math.max(s.start, +(i.at - 0.45).toFixed(3)), zoom: 1.25, side: sideOf(i) === "left" ? "right" : "left", move: "slide" }));
};
const moves = plan.scenes.flatMap((s) => {
  const inside = cameraOf(s);
  for (const m of inside) {
    assert(m.at >= s.start && m.at < s.end, `${s.id}: camera move at ${m.at} is outside the scene`);
    assert(m.move in MOVE && m.zoom >= 1 && (!m.side || m.side in TARGET), `${s.id}: bad camera move at ${m.at}`);
  }
  const b = s.broll?.file && s.mode === "webcam" ? s.broll : null; // b-roll over a webcam scene shrinks you while it plays
  const list = [
    ...(inside[0]?.at === s.start ? [] : [{ at: s.start, zoom: s.zoom ?? 1, move: "cut" }]),
    ...inside.filter((m) => !b || m.at < b.start || m.at >= b.end),
    ...(b ? [{ at: b.start, mode: "pip" }, ...(b.end < s.end ? [{ at: b.end, zoom: s.zoom ?? 1, move: "cut" }] : [])] : []),
  ];
  return list.map((m) => ({ mode: s.mode, ...m })).sort((p, q) => p.at - q.at);
});
const cam = [];
let cur = moves[0];
moves.slice(1).forEach((m, k) => {
  const a = view(cur), b = view(m);
  if (JSON.stringify(a) === JSON.stringify(b)) return void (cur = m);
  const next = moves[k + 2]?.at ?? plan.duration;
  ["#cam", "#front"].forEach((el, n) => {
    if (m.mode === cur.mode) {
      const duration = Math.min(MOVE[m.move ?? "cut"], next - m.at); // never overlap the next move
      if (!duration) cam.push(`tl.set("${el}", ${JSON.stringify(b[n])}, ${m.at});`);
      else cam.push(`tl.fromTo("${el}", ${JSON.stringify(a[n])}, ${JSON.stringify({ ...b[n], duration, ease: m.move === "snap" ? "expo.out" : "power3.inOut", immediateRender: false })}, ${m.at});`);
      return;
    }
    const shrink = cur.mode !== "full" && m.mode !== "full";
    const from = cur.mode === "full" && m.mode === "webcam" ? { ...b[n], opacity: 0 } : a[n];
    const to = cur.mode === "webcam" && m.mode === "full" ? { ...a[n], opacity: 0 } : b[n];
    cam.push(`tl.fromTo("${el}", ${JSON.stringify(from)}, ${JSON.stringify({ ...to, duration: Math.min(shrink ? 0.7 : 0.3, next - m.at), ease: shrink ? "expo.inOut" : "power2.out", immediateRender: false })}, ${m.at});`);
  });
  if (m.mode !== cur.mode) {
    if (cur.mode === "pip") cam.push(`tl.to("#ring", { opacity: 0, duration: 0.1 }, ${m.at});`);
    if (m.mode === "pip") cam.push(`tl.to("#ring", { opacity: 1, duration: 0.25 }, ${(m.at + (cur.mode === "full" ? 0.1 : 0.6)).toFixed(3)});`);
  }
  cur = m;
});
// focus: the room falls back and blurs while something sits behind the speaker
for (const s of plan.scenes.filter((x) => x.focus)) {
  const [on, off] = s.focus;
  if (!plan.scenes.some((x) => x.focus?.[1] === on)) cam.push(`tl.fromTo("#plate-wrap", { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power2.out", immediateRender: false }, ${on});`);
  if (off < plan.duration && !plan.scenes.some((x) => x.focus?.[0] === off)) cam.push(`tl.to("#plate-wrap", { opacity: 0, duration: 0.2, ease: "power2.in" }, ${(off - 0.2).toFixed(3)});`);
}

// --- write ---
const isVideo = (f) => /^\.(mp4|mov|webm|mkv)$/i.test(extname(f));
for (const s of plan.scenes) s.items.forEach((i, n) => {
  const file = i.file ?? i.logo;
  if (!file) return;
  const f = `${s.id}-${n + 1}${extname(file)}`;
  copyFileSync(file, `video/assets/${f}`);
  Object.assign(i, { src: `assets/${f}`, video: isVideo(file) });
});
const hosts = plan.scenes.filter((s) => s.layout).map((s) => {
  writeFileSync(`video/compositions/${s.id}.html`, scene(s, plan.animation));
  return `<div id="${s.id}" class="clip" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${s.start}" data-duration="${(s.end - s.start).toFixed(3)}" data-track-index="2" data-track-kind="graphics" data-width="${W}" data-height="${H}" style="z-index:${s.mode === "webcam" ? 6 : 3}"></div>`;
});
const broll = plan.scenes.filter((s) => s.broll?.file).map((s) => {
  const f = `${s.id}-${basename(s.broll.file)}`;
  copyFileSync(s.broll.file, `video/assets/${f}`);
  const above = tall && s.mode !== "full" ? `;height:${split + 40}px` : ""; // the speaker covers the rest
  const at = `data-start="${s.broll.start}" data-duration="${(s.broll.end - s.broll.start).toFixed(3)}" data-track-index="1" style="z-index:2${above}"`;
  if (isVideo(f)) return `<video id="broll-${s.id}" class="clip full" muted playsinline src="assets/${encodeURIComponent(f)}" ${at}></video>`;
  // a still gets a slow push so it does not feel frozen
  cam.push(`tl.fromTo("#broll-${s.id}", { scale: 1 }, { scale: 1.06, duration: ${(s.broll.end - s.broll.start).toFixed(3)}, ease: "none" }, ${s.broll.start});`);
  return `<img id="broll-${s.id}" class="clip full" alt="" src="assets/${encodeURIComponent(f)}" ${at}>`;
});
if (lines.length) {
  writeFileSync("video/compositions/captions.html", captions(lines, plan.duration, plan.caption_y));
  hosts.push(`<div id="captions" class="clip" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${plan.duration}" data-track-index="3" data-track-kind="captions" data-width="${W}" data-height="${H}" style="z-index:8"></div>`);
}
const v0 = view(moves[0]);
writeFileSync("video/index.html", `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${W}, height=${H}" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:${colors.ground}}
#ground{position:absolute;inset:0;background:radial-gradient(1300px 900px at ${style.glowAt ?? "12% 0%"},${mix(colors.anchor, style.glow * 100, "transparent")},transparent 70%),radial-gradient(1500px 1000px at 50% 30%,${mix(colors.card, 60, colors.ground)},${colors.ground} 75%);z-index:1}
#cam,#front{position:absolute;inset:0;transform-origin:0 0}
#cam{z-index:5}
#front{z-index:7}
#plate-wrap{position:absolute;inset:0;opacity:0}
#ring{position:absolute;left:${pip.x + crop.l * scale}px;top:${pip.y + crop.t * scale}px;width:${pip.w}px;height:${pip.h}px;border-radius:28px;box-shadow:0 16px 48px rgba(0,0,0,${style.shadow + 0.13});z-index:4;opacity:${moves[0].mode === "pip" ? 1 : 0}}
.full{position:absolute;left:0;top:0;width:${W}px;height:${H}px;object-fit:cover}${tall ? `
#cam,#front,#cam .full,#front .full{width:${CW}px;height:${CH}px}
#cam,#front{inset:0 auto auto 0}
#ring{border-radius:46px 46px 0 0}` : ""}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${plan.duration}" data-width="${W}" data-height="${H}">
<div id="ground"></div>
${broll.join("\n")}
${hosts.join("\n")}
${camera ? `<div id="ring"></div>
<div id="cam"><video id="clip" class="full" muted playsinline src="assets/clip.mp4" data-start="0" data-duration="${plan.duration}" data-track-index="0"></video><div id="plate-wrap"><video id="plate" class="full" muted playsinline src="assets/${plate}" data-start="0" data-duration="${plan.duration}" data-track-index="7"></video></div></div>
<div id="front"><video id="cutout" class="full" muted playsinline data-layout-allow-occlusion src="assets/cutout.webm" data-start="0" data-duration="${plan.duration}" data-track-index="8"></video></div>` : ""}
${plan.source ? `<audio id="voice" class="clip" src="assets/voice.wav" data-start="0" data-duration="${plan.duration}" data-track-index="4" data-volume="1"></audio>` : ""}
${plan.music ? `<audio id="music" class="clip" src="assets/music.wav" data-start="0" data-duration="${plan.duration}" data-track-index="9" data-volume="1"></audio>` : ""}
${audio.join("\n")}
</div>
<script>
const tl = gsap.timeline({ paused: true });
${camera ? `tl.set("#cam", ${JSON.stringify(v0[0])}, 0);
tl.set("#front", ${JSON.stringify(v0[1])}, 0);` : ""}
${cam.join("\n")}
window.__timelines["main"] = tl;
</script>
</body>
</html>
`);
console.log(`Built ${plan.scenes.length} scenes, ${cues.length} sounds. Render with:\n  npx hyperframes render video -o ${plan.output} -q high`);
