// Real pictures and film that anyone may use, found and saved for a video. Two open collections, no account or key:
// Wikimedia Commons (photos, paintings, clips) and the Prelinger film archive (old footage, public domain titles only).
import assert from "node:assert";
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile), headers = { "user-agent": "plan-to-video/1.0 (open source video tool)" };
const plain = (html = "") => String(html).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 90);
export const free = (licence = "") => /public domain|publicdomain|^pd\b|cc0|^cc by(-sa)?\b/i.test(licence) && !/\b(nc|nd)\b/i.test(licence);

async function ask(url, params) {
  const r = await fetch(params ? `${url}?${new URLSearchParams(params)}` : url, { headers, signal: AbortSignal.timeout(20000) });
  assert(r.ok, `${new URL(url).host} answered ${r.status}${r.status === 429 ? ": too many requests, wait a minute" : ""}`);
  return r;
}

// what Commons sent, as choices: sharp enough to fill a screen and free to use
export const commons = (found) => Object.values(found.query?.pages ?? {}).sort((a, b) => a.index - b.index).map((p) => ({ p, i: p.imageinfo?.[0] })).filter(({ i }) => i && /^(image\/(jpeg|png)|video\/)/.test(i.mime)).map(({ p, i }) => ({
  id: `commons:${p.pageid}`, title: plain(p.title.replace(/^File:|\.\w+$/g, "")), kind: i.mime.split("/")[0], width: i.width, seconds: Math.round(i.duration ?? 0),
  licence: plain(i.extmetadata?.LicenseShortName?.value), by: plain(i.extmetadata?.Artist?.value) || "unknown", page: i.descriptionurl, file: i.url, small: i.thumburl,
})).filter((x) => free(x.licence) && x.width >= (x.kind === "image" ? 1200 : 640));
const COMMONS = { action: "query", format: "json", prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiextmetadatafilter: "LicenseShortName|Artist", iiurlwidth: 500 };
async function wiki(params) {
  for (let tries = 3; tries; tries--) { // its search is often too busy for a moment
    const found = await (await ask("https://commons.wikimedia.org/w/api.php", { ...COMMONS, ...params })).json();
    if (!found.error) return commons(found);
    await new Promise((done) => setTimeout(done, 2500));
  }
  throw new Error("Wikimedia Commons is too busy to search right now: try again in a minute");
}

const films = async (query) => (await (await ask("https://archive.org/advancedsearch.php", { q: `(${query.replace(/[^\p{L}\p{N} ]/gu, " ")}) AND collection:prelinger AND licenseurl:*publicdomain*`, "fl[]": "identifier,title,year", rows: 6, output: "json" })).json())
  .response.docs.map((d) => ({ id: `film:${d.identifier}`, title: plain(d.title), kind: "film", year: d.year, licence: "Public domain", by: "Prelinger Archives", page: `https://archive.org/details/${d.identifier}`, small: `https://archive.org/services/img/${d.identifier}` }));

async function film(id) {
  const name = id.slice(5), { files } = await (await ask(`https://archive.org/metadata/${encodeURIComponent(name)}`)).json();
  assert(files, `no film called ${name}`);
  const url = (f) => `https://archive.org/download/${name}/${f.name.split("/").map(encodeURIComponent).join("/")}`;
  const videos = files.filter((f) => /\.mp4$/i.test(f.name)).sort((a, b) => (b.height ?? 0) - (a.height ?? 0));
  assert(videos.length, `${name} has no video to use`);
  const moments = files.filter((f) => f.format === "Thumbnail" && /_0*(\d+)\.jpg$/.test(f.name)).map((f) => ({ at: Number(f.name.match(/_0*(\d+)\.jpg$/)[1]), small: url(f) })).sort((a, b) => a.at - b.at);
  return { file: url(videos[0]), moments };
}

// one numbered sheet, so the AI chooses by eye and not by title
async function sheet(list) {
  const dir = mkdtempSync(join(tmpdir(), "stock-"));
  try {
    const got = (await Promise.all(list.map(async (x, i) => {
      try { writeFileSync(join(dir, `${i}.jpg`), Buffer.from(await (await ask(x.small)).arrayBuffer())); return x; } catch { return null; }
    })));
    const kept = got.map((x, i) => x && i).filter((i) => i !== null);
    if (!kept.length) return { list: [], image: null };
    const across = Math.min(4, kept.length), box = "scale=320:200:force_original_aspect_ratio=decrease,pad=320:200:-1:-1:color=0x222222,setsar=1,format=yuv420p";
    const graph = `${kept.map((i, n) => `[${n}:v]${box}[f${n}]`).join(";")};${kept.map((_, n) => `[f${n}]`).join("")}concat=n=${kept.length}:v=1,tile=${across}x${Math.ceil(kept.length / across)}:padding=6:color=0x444444[o]`;
    const { stdout } = await run("ffmpeg", ["-v", "error", ...kept.flatMap((i) => ["-i", join(dir, `${i}.jpg`)]), "-filter_complex", graph, "-map", "[o]", "-frames:v", "1", "-q:v", "5", "-f", "mjpeg", "-"], { maxBuffer: 1 << 26, encoding: "buffer" });
    return { list: kept.map((i) => list[i]), image: stdout.toString("base64") };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export async function look(query, kind) {
  const jobs = kind === "film" ? [films(query)] : [wiki({ generator: "search", gsrnamespace: 6, gsrlimit: 20, gsrsearch: `${query} filetype:${kind === "video" ? "video" : "bitmap"}` })];
  const { list, image } = await sheet((await Promise.all(jobs)).flat().slice(0, 12));
  return { image, text: list.length ? `Left to right, top to bottom:\n${list.map((x, i) => `${i + 1}. ${x.id} ${x.title}${x.year ? `, ${x.year}` : ""}${x.seconds ? `, ${x.seconds}s` : ""}. ${x.licence}, ${x.by}`).join("\n")}` : "nothing free to use: try fewer, plainer words, or another kind" };
}

export async function moments(id) {
  const all = (await film(id)).moments, step = Math.max(1, all.length / 16);
  const { list, image } = await sheet(Array.from({ length: Math.min(16, all.length) }, (_, i) => all[Math.floor(i * step)]));
  return { image, text: `Left to right, top to bottom, seconds into the film: ${list.map((x) => x.at).join(", ")}` };
}

// a picture, or only the seconds of film the video needs
export async function save(dir, id, name, at = 0, seconds = 8) {
  assert(/^[a-z0-9_-]+$/.test(name ?? ""), "name: lowercase letters, digits and dashes, like b01-archive-room");
  assert(seconds > 0 && seconds <= 60, "seconds: up to 60");
  const old = id.startsWith("film:");
  const x = old ? { ...(await film(id)), kind: "film", title: id.slice(5), licence: "Public domain", by: "Prelinger Archives", page: `https://archive.org/details/${id.slice(5)}` } : (await wiki({ pageids: id.replace("commons:", "") }))[0];
  assert(x, `${id} is not there, or not free to use`);
  const out = `broll/${name}.${x.kind === "image" ? "jpg" : "mp4"}`, file = join(dir, out);
  assert(!existsSync(file), `${out} exists: use another name`);
  mkdirSync(join(dir, "broll"), { recursive: true });
  const clip = x.kind === "image" ? ["-frames:v", "1", "-vf", "scale='min(3840,iw)':-2", "-q:v", "2"] : ["-t", String(seconds), "-an", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-crf", "17", "-preset", "veryfast", "-pix_fmt", "yuv420p"];
  await run("ffmpeg", ["-v", "error", "-user_agent", headers["user-agent"], ...(x.kind === "image" ? [] : ["-ss", String(at)]), "-i", x.file, ...clip, file]);
  const line = `- ${out}: "${x.title}" by ${x.by}, ${x.licence}, ${x.page}\n`, credits = join(dir, "credits.md");
  if (!existsSync(credits) || !readFileSync(credits, "utf8").includes(line)) appendFileSync(credits, line);
  return `Saved ${out}. Use it in edit's shots.${/^cc by/i.test(x.licence) ? " Its maker is named bottom right while it shows, by itself; put the line from credits.md in the description too." : ""}`;
}
