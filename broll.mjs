// B-roll: what the plan still needs, and three ways to get it. docs/BROLL.md
//   node broll.mjs [plan.json]                          the shot list
//   node broll.mjs record <name> <seconds> [--window "Title"]   record your screen (Windows: or one window)
//   node broll.mjs make <plan.json>                     render every shot that names a ready-made "block"
//   node broll.mjs make <name>                          render your own animation in broll/<name>/
import assert from "node:assert";
import { execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { SHAPES } from "./templates.mjs";

export const WAYS = { make: "MAKE", record: "RECORD", ask: "ASK THE USER" };

// Every picture the plan names and does not have yet: b-roll, and screens in a device.
export function missing(plan) {
  const { w, h, split } = SHAPES[plan.shape ?? "wide"], onCamera = (plan.format ?? "talking-head") === "talking-head"; // tall: the speaker covers the rest
  return plan.scenes.flatMap((s) => [
    ...(s.broll && !(s.broll.file && existsSync(s.broll.file)) ? [{ name: s.id, w, h: split && onCamera && s.mode !== "full" ? split + 40 : h, ...s.broll, at: s.broll.start, seconds: s.broll.end - s.broll.start, how: s.broll.how ?? (s.broll.block ? "make" : "ask") }] : []),
    ...(s.items ?? []).filter((i) => i.need && !i.file).map((i, n) => ({ name: `${s.id}-${n + 1}`, need: i.need, at: i.at, seconds: (i.out ?? s.end) - i.at, how: i.how ?? "ask" })),
  ]);
}

// A page the size of the space the shot fills, showing one ready-made block in the plan's own values, colours and font.
const attr = (v) => JSON.stringify(v).replaceAll("&", "&amp;").replaceAll("'", "&#39;").replaceAll("<", "&lt;");
export const page = ({ block, vars = {}, seconds, w = 1920, h = 1080 }, { colors: c, font }, file) => `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>:root{--bg:${c.ground};--surface:${c.card};--fg:${c.ink};--muted:${c.muted};--border:${c.line};--accent:${c.anchor};--accent-2:${c.anchor};--brand:${c.anchor};--font-display:"${font}";--font-body:"${font}"}*{margin:0;box-sizing:border-box}html,body{width:${w}px;height:${h}px;overflow:hidden;background:${c.ground}}#root,#shot{position:absolute;inset:0;width:${w}px;height:${h}px}</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${seconds}" data-width="${w}" data-height="${h}">
<div id="shot" data-composition-id="${block}" data-composition-src="${file}" data-start="0" data-duration="${seconds}" data-track-index="0" data-variable-values='${attr(vars)}'></div>
</div>
<script>window.__timelines = window.__timelines || {}; window.__timelines["main"] = gsap.timeline({ paused: true });</script>
</body>
</html>
`;
const run = (command) => execSync(command, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const renderShot = (name) => run(`npx hyperframes render broll/${name} -o broll/${name}.mp4 -q high`);

function makeBlock(shot, style) {
  assert(/^[a-z0-9-]+$/.test(shot.block) && /^[a-z0-9-]+$/.test(shot.name), `${shot.name}: bad block or scene name`);
  const dir = `broll/${shot.name}`;
  mkdirSync(dir, { recursive: true });
  const added = JSON.parse(run(`npx hyperframes add ${shot.block} --dir ${dir} --no-clipboard --json`).match(/\{.*\}/s)[0]);
  assert(added.ok, `could not add ${shot.block}`);
  writeFileSync(`${dir}/index.html`, page(shot, style, added.snippet.match(/data-composition-src="([^"]+)"/)[1]));
  renderShot(shot.name);
}

export function screen(os, window) {
  if (os === "win32") return ["-f", "gdigrab", "-framerate", "30", "-draw_mouse", "1", "-i", window ? `title=${window}` : "desktop"];
  assert(!window, "--window works on Windows only: record the screen and crop");
  if (os === "darwin") return ["-f", "avfoundation", "-framerate", "30", "-capture_cursor", "1", "-i", "Capture screen 0:none"];
  return ["-f", "x11grab", "-framerate", "30", "-i", process.env.DISPLAY ?? ":0"];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [cmd = "plan.json", name, secs, flag, window] = process.argv.slice(2);
  if (cmd === "make" && name?.endsWith(".json")) {
    const plan = JSON.parse(readFileSync(name, "utf8")), look = plan.style ?? "calm-dark";
    const style = JSON.parse(readFileSync(/[\\/.]/.test(look) ? look : new URL(`styles/${look}.json`, import.meta.url), "utf8"));
    for (const shot of missing(plan).filter((s) => s.block)) {
      if (!existsSync(`broll/${shot.name}.mp4`)) makeBlock(shot, style);
      console.log(`broll/${shot.name}.mp4: look at it, then set it as "file" in the plan`);
    }
  } else if (cmd === "record" || cmd === "make") {
    assert(/^[a-z0-9-]+$/.test(name ?? ""), "name: lowercase letters, digits and dashes");
    const out = `broll/${name}.mp4`;
    mkdirSync("broll", { recursive: true });
    assert(!existsSync(out), `${out} exists: use another name, or move it`);
    if (cmd === "make") {
      assert(existsSync(`broll/${name}/index.html`), `put the animation in broll/${name}/index.html`);
      renderShot(name);
    } else {
      assert(secs > 0 && secs <= 600, "seconds: 1 to 600");
      console.log(`Everything ${window ? `in "${window}"` : "on your screen"} will be recorded, without sound. Close anything private, turn off notifications.`);
      for (const n of [5, 4, 3, 2, 1]) {
        console.log(`${n}...`);
        await new Promise((done) => setTimeout(done, 1000));
      }
      console.log(`Recording ${secs}s`);
      const r = spawnSync("ffmpeg", ["-v", "error", ...screen(process.platform, flag === "--window" ? window : null), "-t", secs, "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-crf", "16", "-preset", "veryfast", "-pix_fmt", "yuv420p", out], { encoding: "utf8" });
      assert(!r.status, r.stderr);
    }
    console.log(`Saved ${out}. Put it in the plan as "file".`);
  } else {
    const shots = missing(JSON.parse(readFileSync(cmd, "utf8")));
    for (const [how, label] of Object.entries(WAYS)) {
      const list = shots.filter((s) => s.how === how);
      if (list.length) console.log(`${label}\n${list.map((s) => `- ${s.at}s, ${s.seconds.toFixed(1)}s long: ${s.need}${how === "record" ? `\n    node broll.mjs record ${s.name} ${Math.ceil(s.seconds + 2)}` : how === "make" ? `\n    ${s.block ? `block ${s.block}: node broll.mjs make ${cmd}` : `write broll/${s.name}/index.html, then node broll.mjs make ${s.name}`}` : ""}`).join("\n")}\n`);
    }
    console.log(shots.length ? `${shots.length} clips to get` : "Nothing is missing");
  }
}
