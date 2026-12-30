// The stage before editing, filled in by hand in the studio window: the brief, the storyboard cards and the footage.
// Everything is a file in the video's folder, where the AI already reads it: brief.md and plan.json.
import assert from "node:assert";
import { createWriteStream, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { approve, board, FIELDS, isApproved, sketch } from "./plan.mjs";

const json = (f, or) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : or);
const MEDIA = /\.(mp4|mov|webm|mkv|m4a|wav|mp3|png|jpe?g)$/i;
const MADE = /^(draft|final)\.mp4$|\.cut\.mp4$/i;
const PICTURES = FIELDS.picture.split(" | ");
export const ASKS = { what: "The video", viewer: "Who it is for", action: "What they should do at the end", length: "Length", links: "Style inspiration (links)" };
// the storyboard drawings, in the window's own greys
const INK = { ground: "#1c1c1e", card: "#323234", ink: "#ebebed", muted: "#6e6e73", accent: "#0a84ff" };
const START = "<!-- studio window: start -->", END = "<!-- studio window: end -->";

export const planRev = (dir) => ["plan.json", "brief.json"].map((f) => (existsSync(join(dir, f)) ? statSync(join(dir, f)).mtimeMs : 0)).join("-");
export function planState(dir) {
  const plan = json(join(dir, "plan.json"), {}), brief = json(join(dir, "brief.json"), {});
  return { brief, beats: plan.beats ?? [], sketches: (plan.beats ?? []).map((b) => sketch(b, INK, plan.shape === "tall")), approved: isApproved(dir), pictures: PICTURES, asks: ASKS, files: readdirSync(dir).filter((f) => MEDIA.test(f) && !MADE.test(f)) };
}

// only the window's own block of brief.md is rewritten: what the AI or the person wrote around it stays
function saveBrief(dir, brief) {
  writeFileSync(join(dir, "brief.json"), JSON.stringify(brief, null, 1));
  const lines = [...Object.entries(ASKS).filter(([k]) => brief[k]).map(([k, label]) => `- ${label}: ${brief[k]}`), ...Object.entries(brief.footage ?? {}).map(([at, file]) => `- Footage for the shot at ${at}s: ${file}`)];
  const file = join(dir, "brief.md"), was = existsSync(file) ? readFileSync(file, "utf8") : "# Brief\n";
  const rest = was.split(START)[0] + (was.split(END)[1] ?? "");
  writeFileSync(file, `${rest.trimEnd()}\n\n${START}\n${lines.join("\n")}\n${END}\n`);
}

export function planChange(dir, a) {
  const brief = json(join(dir, "brief.json"), {});
  if (a.op === "brief") {
    for (const k of Object.keys(ASKS)) if (a.brief?.[k] !== undefined) brief[k] = String(a.brief[k]).replace(/\s+/g, " ").trim().slice(0, 600);
    saveBrief(dir, brief);
  } else if (a.op === "footage") {
    assert(Number.isFinite(a.at) && (!a.file || planState(dir).files.includes(a.file)), "no such file");
    brief.footage = { ...brief.footage, [a.at]: a.file || undefined };
    saveBrief(dir, JSON.parse(JSON.stringify(brief)));
  } else if (a.op === "beat") {
    const file = join(dir, "plan.json"), plan = json(file);
    const beat = plan?.beats?.[a.index];
    assert(beat && beat.start === a.start, "the storyboard just changed: try again");
    for (const k of ["show", "say", "text", "sound", "picture"]) if (a.beat?.[k] !== undefined) beat[k] = String(a.beat[k]).slice(0, 600) || "none";
    assert(PICTURES.includes(beat.picture), "no such picture kind");
    writeFileSync(file, JSON.stringify(plan, null, 1));
    writeFileSync(join(dir, "storyboard.html"), board(plan, json(join(process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video"), "style.json"), {})));
  } else if (a.op === "approve") approve(dir);
  else assert.fail(`unknown change: ${a.op}`);
  return { ok: true };
}

// a file they picked, copied beside the video. Never over one that is there
export async function upload(dir, name, stream) {
  const clean = String(name).replace(/[^\w. -]/g, "_").replace(/^\.+/, "").slice(-80);
  assert(MEDIA.test(clean) && !MADE.test(clean), "footage is a video, sound or picture file");
  const end = extname(clean), base = clean.slice(0, -end.length);
  let out = clean;
  for (let n = 2; existsSync(join(dir, out)); n++) out = `${base} ${n}${end}`;
  const part = join(dir, `${out}.part`);
  try { await pipeline(stream, createWriteStream(part)); } catch (e) { rmSync(part, { force: true }); throw e; }
  renameSync(part, join(dir, out));
  return { ok: true, name: out };
}
