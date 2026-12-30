// Styles that bring their own working templates (type, layouts, motion, sounds). They are the person's, so they live in
// <home>/styles/<id>/ and never in this repository: style.json says what it is, kit/ holds the guide and scripts,
// preview.mp4 and poster.jpg show it. One loader for all of them: hand over the guide, run the kit's scripts, show pictures.
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { hyperframes } from "./graphics.mjs";
import { extname, isAbsolute, join, relative, resolve } from "node:path";

const within = (dir, name) => {
  const file = resolve(dir, name);
  assert(existsSync(file), `no such file: ${name}`);
  const rel = relative(realpathSync(dir), realpathSync(file)); // a link may not lead out either
  assert(rel && !rel.startsWith("..") && !isAbsolute(rel), `${name} is outside ${dir}`);
  return file;
};

export function kits(home) {
  const all = join(home, "styles");
  if (!existsSync(all)) return [];
  return readdirSync(all).sort().filter((id) => existsSync(join(all, id, "style.json"))).map((id) => {
    const dir = join(all, id), has = (f) => (existsSync(join(dir, f)) ? join(dir, f) : undefined);
    try { return { ...JSON.parse(readFileSync(join(dir, "style.json"), "utf8")), id, dir, preview: has("preview.mp4"), poster: has("poster.jpg") }; }
    catch (e) { throw new Error(`${join(dir, "style.json")} cannot be read: ${e.message}`); }
  });
}
export function kit(home, id) {
  const all = kits(home), found = all.find((k) => k.id === id);
  assert(found, `no style called ${id}. Installed: ${all.map((k) => k.id).join(", ") || "none"}`);
  return found;
}
export const sayKit = (k) => `${k.about} Needs: ${k.needs}${k.shape ? ` Shape: ${k.shape}.` : ""}`;

export const guide = (k) => `${k.name}, one of their own styles. ${sayKit(k)}
Build it with its real templates. Never redraw it with edit or graphics: that loses the look.
- Where the guide runs its main script, call in_style with run and only what follows the script, like ["doctor"]. Another script: put its path first, like ["kit/scripts/x.py", "a"]. Where it says npx hyperframes: run ["hyperframes", "check"], "snapshot" or "render". The video folder is the working folder, so the project is ".".
- Read the guide's other files with read ("kit/..."). Look at every sheet or frame it makes with see. Write its .json, .md and .txt files with file.${k.own_files ? "\n- This one also needs code files written in the video folder. If you cannot write files yourself, say so and offer another style." : ""}
These win over the guide:
- Show them the lines, order and plan, and wait for their yes before the full build.
- Ask before anything is installed or downloaded.${k.setup ? ` Setup: ${k.setup}` : ""}
- Aim for just right, unless they ask for more or less. ${k.balance ? `For this style that is: ${k.balance.right} Too little: ${k.balance.little} Too much: ${k.balance.lot}` : "Keep everything that makes it this style, do each a little less often, and keep it quick."} A zoom is a quick jump on a word that matters, then a hold.
- Its own look settings may be set to what they answer. Never change its scripts, and never post or upload.

${readFileSync(within(k.dir, k.guide), "utf8").replace(/^---[\s\S]*?\n---\r?\n/, "")}`;

export const page = (k, name) => readFileSync(within(k.dir, name), "utf8").slice(0, 40000);

// Windows has bash only inside Git, which does not put it on the path
const bash = () => ["C:\\Program Files\\Git\\bin\\bash.exe"].find((f) => process.platform === "win32" && existsSync(f)) ?? "bash";
// Only scripts inside the kit run, and nothing goes through a shell.
export function command(k, args, python) {
  if (args[0] === "hyperframes") { // the free renderer most kits draw with
    assert(["check", "snapshot", "render"].includes(args[1]), "hyperframes does check, snapshot or render here");
    return [process.execPath, [hyperframes().cli, ...args.slice(1)]];
  }
  const named = /^kit[\\/]/.test(args[0]), script = within(k.dir, named ? args[0] : (assert(k.run, "this style has no main script: name one, like kit/scripts/x.py"), k.run));
  const by = { ".mjs": process.execPath, ".js": process.execPath, ".py": python, ".sh": bash() }[extname(script)];
  assert(by, `${script} is not a script`);
  return [by, [script, ...(named ? args.slice(1) : args)]];
}

export function picture(dir, name) {
  assert(/\.(jpe?g|png|webp)$/i.test(name), "see takes a picture");
  return execFileSync("ffmpeg", ["-v", "error", "-i", within(dir, name), "-vf", "scale='min(1600,iw)':-2", "-frames:v", "1", "-f", "mjpeg", "-"], { maxBuffer: 1 << 26 }).toString("base64");
}
