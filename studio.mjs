// The window beside the chat: the last render, its layers on a timeline, and notes that go to whichever AI is open.
// It never thinks for itself and needs no key: a note is a line in <video folder>/notes.json, and the notes tool hands it over.
// Only this computer can reach it (127.0.0.1), and only with the secret in its address.
import assert from "node:assert";
import { execFile, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { probe } from "./cut.mjs";
import { grade, scene, sound, timeline } from "./draft.mjs";
import { desk, library, render, tweak } from "./tweak.mjs";
import { planChange, planRev, planState, upload } from "./planning.mjs";

const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const save = (f, v) => (writeFileSync(`${f}.tmp`, JSON.stringify(v, null, 1)), renameSync(`${f}.tmp`, f));
const PAGE = join(dirname(fileURLToPath(import.meta.url)), "studio.html");
const LAYERS = ["captions", "text", "graphics", "shots", "camera", "sfx", "music"];
export const clock = (t) => `${Math.floor(t / 60)}:${(Math.floor(t * 10) / 10 % 60).toFixed(1).padStart(4, "0")}`;

export const latest = (dir) => ["final.mp4", "draft.mp4"].map((f) => join(dir, f)).filter(existsSync).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
const all = (dir) => (existsSync(join(dir, "notes.json")) ? json(join(dir, "notes.json")) : []);
export const fresh = (dir) => all(dir).filter((n) => n.state === "new");

// the timeline comes from the edit itself, so it is right before anything has been rendered
const known = new Map();
const mtime = (f) => (f && existsSync(f) ? statSync(f).mtimeMs : 0);
function edit(dir) {
  const stamp = mtime(join(dir, "transcript.cuts.json"));
  if (known.get(dir)?.stamp !== stamp) known.set(dir, { stamp, ...timeline(dir) });
  return known.get(dir);
}
export function state(dir) {
  const file = existsSync(join(dir, "transcript.cuts.json")) && latest(dir), notes = all(dir), title = existsSync(join(dir, "plan.json")) ? json(join(dir, "plan.json")).title : undefined;
  const base = { title: title ?? basename(dir), notes, planRev: planRev(dir) };
  if (!file) return base;
  const { layers: rows, fps, seconds, stamp } = edit(dir);
  // `drawn` is the render behind the live view; `behind` until it has caught up with the edit
  return { ...base, video: basename(file), version: stamp, drawn: mtime(file), behind: mtime(file) < stamp, fps, seconds, layers: rows, ...desk(dir) };
}

const text = (v, most) => String(v ?? "").trim().slice(0, most);
// finished time back to the recording, which is what edit wants
export function original(kept, at) {
  let left = at;
  for (const [a, b, rate = 1] of kept) { const long = (b - a) / rate; if (left <= long) return a + left * rate; left -= long; }
  return kept.at(-1)[1];
}
export function add(dir, n) {
  const e = latest(dir) && existsSync(join(dir, "transcript.cuts.json")) && edit(dir), says = text(n.text, 1000);
  assert(says, "the note is empty");
  // before the first render there is no timeline yet: the note is about the video as a whole
  const clamp = (v) => (e ? Math.min(Math.max(Number(v) || 0, 0), e.seconds) : 0), at = clamp(n.at), until = clamp(n.until);
  const real = (t) => +(e ? original(e.kept, t) : 0).toFixed(2);
  const item = e && LAYERS.includes(n.layer) ? e.layers[n.layer]?.[n.item] : undefined;
  const area = e && Array.isArray(n.area) && n.area.length === 4 && n.area.every((x) => x >= 0 && x <= 1) ? n.area.map((x) => +x.toFixed(3)) : undefined;
  const list = all(dir), note = { id: (list.at(-1)?.id ?? 0) + 1, at: +at.toFixed(2), original: real(at), ...(until > at ? { until: +until.toFixed(2), originalUntil: real(until) } : {}), ...(item ? { layer: n.layer, item: Number(n.item), label: item.label } : {}), ...(area ? { area } : {}), text: says, state: "new" };
  save(join(dir, "notes.json"), [...list, note]);
  return note;
}

// the frame they were looking at, with their circle on it
function picture(dir, n) {
  const file = latest(dir), [x, y, w, h] = n.area ?? [];
  const draw = n.area ? `drawbox=x=iw*${x}:y=ih*${y}:w=iw*${w}:h=ih*${h}:color=0xa64dff:t=4,` : "";
  return execFileSync("ffmpeg", ["-v", "error", "-ss", Math.max(0, n.at - 0.02).toFixed(3), "-i", file, "-vf", `${draw}scale=640:-2`, "-frames:v", "1", "-q:v", "5", "-f", "mjpeg", "-"], { maxBuffer: 1 << 26 }).toString("base64");
}
const line = (n) => `note ${n.id}, ${clock(n.at)}${n.until ? ` to ${clock(n.until)}` : ""} in the video (${n.original}${n.until ? `-${n.originalUntil}` : ""}s in the recording), ${n.layer ? `on ${n.layer}[${n.item}] "${n.label}"` : "on the whole picture"}${n.area ? ", see the box in the picture" : ""}: ${n.text}`;

// hands over new notes, waiting for one if asked, and closes the ones that are done
export async function notes(dir, { wait, done = [], patience = 45000 } = {}) {
  if (done.length) {
    const list = all(dir);
    for (const d of done) {
      const n = list.find((x) => x.id === d.id);
      assert(n, `no note ${d.id}`);
      Object.assign(n, { state: "done", reply: text(d.reply, 300) });
    }
    save(join(dir, "notes.json"), list);
  }
  const until = Date.now() + patience;
  while (wait && !fresh(dir).length && Date.now() < until) await new Promise((r) => setTimeout(r, 400));
  const found = fresh(dir);
  // the pictures come from a render: make sure it has the latest change
  if (found.length && latest(dir) && mtime(latest(dir)) < mtime(join(dir, "transcript.cuts.json"))) await render(dir);
  if (!found.length) {
    const open = all(dir).filter((n) => n.state === "read");
    return `${open.length ? `Still open:\n${open.map(line).join("\n")}` : "No new notes."}${wait ? "\nThey may still be watching: call notes with wait again. After ten quiet waits, stop, and ask them to say \"check my notes\"." : ""}`;
  }
  save(join(dir, "notes.json"), all(dir).map((n) => (found.some((f) => f.id === n.id) ? { ...n, state: "read" } : n)));
  return { text: `${found.map(line).join("\n")}\nMake each change with edit, render, look at it with frames, then call notes with done (id and a short reply) and wait.`, images: latest(dir) ? found.slice(0, 4).map((n) => picture(dir, n)) : [] };
}

// one picture holding up to 60 frames of the render, for the timeline thumbnails. Made once for each render
let strip = [];
function frames(file) {
  const key = `${file}|${statSync(file).mtimeMs}`;
  if (strip[0] !== key) {
    const { duration } = probe(file), n = Math.min(60, Math.max(2, Math.ceil(duration)));
    const made = new Promise((ok, no) => execFile("ffmpeg", ["-v", "error", "-i", file, "-vf", `fps=${n}/${duration},scale=-2:72,tile=${n}x1`, "-frames:v", "1", "-q:v", "5", "-f", "mjpeg", "-"], { encoding: "buffer", maxBuffer: 1 << 26, timeout: 120000 }, (e, out) => (e ? no(e) : ok({ n, out }))));
    made.catch(() => (strip = []));
    strip = [key, made];
  }
  return strip[1];
}
// the live view's files, by number: only what the edit itself names can be asked for
const clips = new Map();
async function live(dir) {
  const s = await scene(dir), list = clips.get(dir) ?? clips.set(dir, []).get(dir);
  const link = (file) => {
    if (!file) return file;
    if (!list.includes(file)) list.push(file);
    return `clip/${list.indexOf(file)}${/\.(png|jpe?g|webp)$/i.test(file) ? "?picture" : ""}`;
  };
  s.source = link(s.source);
  for (const x of s.shots) (x.file = link(x.file)), (x.back = link(x.back));
  for (const x of [...s.graphics, ...s.sfx, ...(s.music ? [s.music] : [])]) x.file = link(x.file);
  return s;
}
const TYPES = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".mkv": "video/x-matroska", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav", ".webm": "video/webm" };

// how loud a sound file is, a hundred numbers a second from 0 to 100, for drawing its waveform
const heights = new Map();
function peaks(file) {
  const key = `${file}|${statSync(file).mtimeMs}`;
  if (!heights.has(key)) {
    const made = new Promise((ok, no) => execFile("ffmpeg", ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", "4000", "-f", "s16le", "-"], { encoding: "buffer", maxBuffer: 1 << 28, timeout: 120000 }, (e, out) => {
      if (e) return no(e);
      const all = Array.from({ length: Math.floor(out.length / 80) }, (_, i) => { let most = 0; for (let j = 0; j < 80; j += 2) most = Math.max(most, Math.abs(out.readInt16LE(i * 80 + j))); return most; });
      const top = all.reduce((a, b) => Math.max(a, b), 1);
      ok(all.map((v) => Math.round((v / top) * 100)));
    }));
    made.catch(() => heights.delete(key));
    heights.set(key, made);
  }
  return heights.get(key);
}

const windows = new Map();
export async function open(dir, show = !process.env.PLAN_TO_VIDEO_QUIET) {
  if (!windows.has(dir)) {
    const key = randomBytes(16).toString("hex");
    const server = createServer((q, r) => answer(dir, key, server.address().port, q, r));
    await new Promise((ok, no) => server.once("error", no).listen(0, "127.0.0.1", ok));
    server.unref();
    windows.set(dir, `http://127.0.0.1:${server.address().port}/${key}/`);
  }
  const url = windows.get(dir), [cmd, ...args] = { win32: ["rundll32", "url.dll,FileProtocolHandler"], darwin: ["open"] }[process.platform] ?? ["xdg-open"];
  if (show) execFile(cmd, [...args, url], () => {}); // if it does not open, they have the address
  return url;
}

async function answer(dir, key, port, q, r) {
  const say = (code, body, type = "application/json") => r.writeHead(code, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" }).end(typeof body === "string" ? body : JSON.stringify(body));
  try {
    const here = `127.0.0.1:${port}`, path = new URL(q.url, `http://${here}`).pathname;
    // another website open in the same browser must not get in
    if (q.headers.host !== here || !path.startsWith(`/${key}/`) || (q.headers.origin && q.headers.origin !== `http://${here}`)) return say(403, { error: "not allowed" });
    const what = path.slice(key.length + 2);
    if (q.method === "GET" && !what) return say(200, readFileSync(PAGE, "utf8"), "text/html; charset=utf-8");
    if (q.method === "GET" && what === "state") return say(200, state(dir));
    if (q.method === "GET" && what === "live.js") return say(200, readFileSync(join(dirname(PAGE), "live.js"), "utf8"), "text/javascript");
    if (q.method === "GET" && what === "scene") return say(200, await live(dir));
    if (q.method === "GET" && what.startsWith("clip/")) {
      const file = clips.get(dir)?.[Number(what.slice(5))];
      assert(file, "no such file");
      return film(file, q, r, TYPES[extname(file).toLowerCase()] ?? "application/octet-stream");
    }
    if (q.method === "GET" && what === "library") return say(200, library(dir));
    if (q.method === "GET" && what === "frames") {
      const { n, out } = await frames(latest(dir));
      return r.writeHead(200, { "content-type": "image/jpeg", "cache-control": "max-age=31536000", "x-frames": n }).end(out);
    }
    if (q.method === "GET" && what.startsWith("peaks/")) {
      const cuts = json(join(dir, "transcript.cuts.json"));
      const home = process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video");
      const music = () => { const name = cuts.music?.file ?? cuts.music ?? (existsSync(join(home, "style.json")) ? json(join(home, "style.json")).music : null); return [resolve(dir, String(name?.file ?? name)), join(home, "music", basename(String(name?.file ?? name)))].find(existsSync); };
      return say(200, await peaks(what === "peaks/music" ? music() : resolve(dir, cuts.source)));
    }
    // one real camera frame in each colour, made by the same filter the render uses
    if (q.method === "GET" && what.startsWith("look/")) {
      const colour = grade(what.slice(5)), source = resolve(dir, json(join(dir, "transcript.cuts.json")).source);
      const out = await new Promise((ok, no) => execFile("ffmpeg", ["-v", "error", "-ss", "1", "-i", source, "-vf", [colour, "scale=160:-2"].filter(Boolean).join(","), "-frames:v", "1", "-f", "mjpeg", "-"], { encoding: "buffer", maxBuffer: 1 << 24, timeout: 30000 }, (e, o) => (e ? no(e) : ok(o))));
      return r.writeHead(200, { "content-type": "image/jpeg", "cache-control": "max-age=3600" }).end(out);
    }
    // footage thumbnails: only media files that sit in the video folder
    if (q.method === "GET" && what.startsWith("media/")) {
      const name = decodeURIComponent(what.slice(6));
      assert(planState(dir).files.includes(name), "no such file");
      return film(join(dir, name), q, r, TYPES[extname(name).toLowerCase()]);
    }
    if (q.method === "GET" && what === "plan") return say(200, planState(dir));
    // footage is far bigger than a note, so it goes straight to disk
    if (q.method === "POST" && what === "footage") return say(200, await upload(dir, new URL(q.url, `http://${here}`).searchParams.get("name"), q));
    // pictures of the person's own styles: private, so they live with their notes and never in this repo
    const preview = q.method === "GET" && what.match(/^preview\/([\w-]+)$/);
    if (preview) return r.writeHead(200, { "content-type": "image/svg+xml" }).end(readFileSync(join(process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video"), "previews", `${preview[1]}.svg`)));
    // only names in the sound list reach the disk
    if (q.method === "GET" && what.startsWith("sfx/")) {
      const { file } = sound(decodeURIComponent(what.slice(4)));
      return r.writeHead(200, { "content-type": { ".wav": "audio/wav", ".mp4": "audio/mp4" }[extname(file).toLowerCase()] ?? "audio/mpeg" }).end(readFileSync(file));
    }
    if (q.method === "POST" && ["notes", "tweak", "plan"].includes(what)) {
      let body = "";
      for await (const part of q) if ((body += part).length > 20000) return say(413, { error: "too long" });
      return say(200, await { notes: add, tweak, plan: planChange }[what](dir, JSON.parse(body)));
    }
    say(404, { error: "nothing here" });
  } catch (e) {
    r.headersSent ? r.end() : say(400, { error: e.message });
  }
}
// small pieces, and the file is never held open: a new render has to be able to replace it
function film(file, q, r, type = "video/mp4") {
  assert(file, "nothing rendered yet");
  const size = statSync(file).size, [, a, b] = q.headers.range?.match(/^bytes=(\d+)-(\d*)$/) ?? [, 0, ""];
  const start = +a, end = Math.min(b ? +b : size - 1, size - 1, start + (1 << 21) - 1);
  if (start > end) return r.writeHead(416, { "content-range": `bytes */${size}` }).end();
  const piece = Buffer.alloc(end - start + 1), f = openSync(file, "r");
  try { readSync(f, piece, 0, piece.length, start); } finally { closeSync(f); }
  r.writeHead(206, { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-store", "content-range": `bytes ${start}-${end}/${size}`, "content-length": piece.length }).end(piece);
}
