// B-roll: what the plan still needs, and three ways to get it. docs/BROLL.md
//   node broll.mjs [plan.json]                          the shot list
//   node broll.mjs record <name> <seconds> [--window "Title"]   record your screen (Windows: or one window)
//   node broll.mjs make <name>                          render the animation in broll/<name>/ to a clip
import assert from "node:assert";
import { execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const WAYS = { make: "MAKE", record: "RECORD", ask: "ASK THE USER" };

// Every picture the plan names and does not have yet: b-roll, and screens in a device.
export function missing(plan) {
  return plan.scenes.flatMap((s) => [
    ...(s.broll && !(s.broll.file && existsSync(s.broll.file)) ? [{ name: s.id, ...s.broll, at: s.broll.start, seconds: s.broll.end - s.broll.start, how: s.broll.how ?? "ask" }] : []),
    ...(s.items ?? []).filter((i) => i.need && !i.file).map((i, n) => ({ name: `${s.id}-${n + 1}`, need: i.need, at: i.at, seconds: (i.out ?? s.end) - i.at, how: i.how ?? "ask" })),
  ]);
}

export function screen(os, window) {
  if (os === "win32") return ["-f", "gdigrab", "-framerate", "30", "-draw_mouse", "1", "-i", window ? `title=${window}` : "desktop"];
  assert(!window, "--window works on Windows only: record the screen and crop");
  if (os === "darwin") return ["-f", "avfoundation", "-framerate", "30", "-capture_cursor", "1", "-i", "Capture screen 0:none"];
  return ["-f", "x11grab", "-framerate", "30", "-i", process.env.DISPLAY ?? ":0"];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [cmd = "plan.json", name, secs, flag, window] = process.argv.slice(2);
  if (cmd === "record" || cmd === "make") {
    assert(/^[a-z0-9-]+$/.test(name ?? ""), "name: lowercase letters, digits and dashes");
    const out = `broll/${name}.mp4`;
    mkdirSync("broll", { recursive: true });
    assert(!existsSync(out), `${out} exists: use another name, or move it`);
    if (cmd === "make") {
      assert(existsSync(`broll/${name}/index.html`), `put the animation in broll/${name}/index.html`);
      execSync(`npx hyperframes render broll/${name} -o ${out} -q high`, { stdio: "inherit" });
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
      if (list.length) console.log(`${label}\n${list.map((s) => `- ${s.at}s, ${s.seconds.toFixed(1)}s long: ${s.need}${how === "record" ? `\n    node broll.mjs record ${s.name} ${Math.ceil(s.seconds + 2)}` : how === "make" ? `\n    broll/${s.name}/index.html, then node broll.mjs make ${s.name}` : ""}`).join("\n")}\n`);
    }
    console.log(shots.length ? `${shots.length} clips to get` : "Nothing is missing");
  }
}
