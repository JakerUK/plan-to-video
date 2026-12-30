// One small picture of a render, so the model can look at its own work for about the price of a paragraph.
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { keeps, probe, retime } from "./cut.mjs";

const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

// moments worth a look: each thing just before it leaves, when all of it is on screen, and the camera once
export function moments(c, most = 9) {
  const all = [["graphics", (x) => x.title ?? x.text ?? x.kind], ["shots", (x) => x.file], ["text", (x) => x.text]]
    .flatMap(([k, name]) => (c[k] ?? []).map((x) => ({ at: Math.max(x.start, x.end - 0.4), name: String(name(x)) })))
    .sort((a, b) => a.at - b.at);
  const step = Math.max(1, all.length / (most - 1));
  return Array.from({ length: Math.min(all.length, most - 1) }, (_, i) => all[Math.floor(i * step)]);
}

export function frames(dir, at) {
  const c = json(join(dir, "transcript.cuts.json"));
  const file = ["final.mp4", "draft.mp4"].map((f) => join(dir, f)).filter(existsSync).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  assert(file, "nothing rendered yet: call render first");
  const { duration, fps } = probe(resolve(dir, c.source));
  const kept = keeps(c.cuts, duration, fps, c.speed), to = retime(kept), end = probe(file).duration;
  const wanted = (at?.length ? at.slice(0, 9).map((t) => ({ at: t, name: "" })) : [{ at: kept[0][0] + 1, name: "opening" }, ...moments(c)]).map((m) => ({ ...m, out: Math.min(to(m.at), end - 0.1) }));
  const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file], { encoding: "utf8" }).trim().split(",").map(Number);
  const tall = h > w, across = Math.min(wanted.length, tall ? 5 : 3), tile = tall ? 250 : 480;
  const inputs = wanted.flatMap((m) => ["-ss", Math.max(0, m.out).toFixed(3), "-i", file]);
  const graph = `${wanted.map((_, i) => `[${i}:v]trim=end_frame=1,scale=${tile}:-2,setsar=1[f${i}]`).join(";")};${wanted.map((_, i) => `[f${i}]`).join("")}concat=n=${wanted.length}:v=1,tile=${across}x${Math.ceil(wanted.length / across)}:padding=6:color=0x444444[o]`;
  const picture = execFileSync("ffmpeg", ["-v", "error", ...inputs, "-filter_complex", graph, "-map", "[o]", "-frames:v", "1", "-q:v", "5", "-f", "mjpeg", "-"], { maxBuffer: 1 << 26 });
  const stale = statSync(join(dir, "transcript.cuts.json")).mtimeMs > statSync(file).mtimeMs ? "\nThe edit has changed since this render." : "";
  return { image: picture.toString("base64"), text: `Left to right, top to bottom:\n${wanted.map((m, i) => `${i + 1}. ${clock(m.out)} ${m.name}`).join("\n")}${stale}` };
}
