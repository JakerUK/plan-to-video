// The whole edit on a ten second made-up clip, through the MCP server itself:  npm run smoke
// Covers cuts, graphics, a screen recording in a window with a blurred area, text, sounds, music, undo, both shapes.
import assert from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const dir = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(), "ptv-smoke-")), home = join(dir, "home"), video = join(dir, "video");
assert(!existsSync(dir) || !readdirSync(dir).length, `${dir} is not empty: give a new folder`);
if (process.env.STYLE) cpSync(process.env.STYLE, home, { recursive: true }); // try a real style folder without touching it
mkdirSync(join(home, "music"), { recursive: true });
mkdirSync(video, { recursive: true });
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { cwd: video });
// a tone for each word, quiet between sentences
const said = [["This is the first try at it.", 0.5], ["Here is the first try at it.", 3], ["You get five thousand words.", 5.5], ["Then it stops working.", 8]];
const words = said.flatMap(([s, at]) => s.split(" ").map((word, i) => ({ word, start: +(at + i * 0.25).toFixed(2), end: +(at + i * 0.25 + 0.22).toFixed(2) })));
const speech = said.map(([s, at]) => [at, at + s.split(" ").length * 0.25]);
ff("-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=10", "-f", "lavfi", "-i", "sine=f=220:d=10", "-af", `volume='if(${speech.map(([a, b]) => `between(t,${a},${b})`).join("+")},0.5,0)':eval=frame`, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "take.mp4");
ff("-f", "lavfi", "-i", "testsrc=s=1600x900:r=30:d=6", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "screen.mp4");
ff("-f", "lavfi", "-i", "sine=f=110:d=4", join(home, "music", "tone.mp3"));
writeFileSync(join(video, "transcript.json"), JSON.stringify({ source: "take.mp4", duration: 10, words, speech, noises: [], segments: said.map(([text, start]) => ({ start, end: start + 1.5, text })) }));

const server = spawn(process.execPath, [fileURLToPath(new URL("mcp.mjs", import.meta.url))], { env: { ...process.env, PLAN_TO_VIDEO_HOME: home, PLAN_TO_VIDEO_WAIT: "5" }, stdio: ["pipe", "pipe", "inherit"] });
const waiting = new Map();
createInterface({ input: server.stdout }).on("line", (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m.result); });
let id = 0, traffic = 0;
const call = async (name, args) => {
  const message = { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: { folder: video, ...args } } };
  const result = await new Promise((r) => (waiting.set(id, r), server.stdin.write(`${JSON.stringify(message)}\n`)));
  const text = result.content[0].text;
  traffic += JSON.stringify(message.params).length + text.length;
  if (text.startsWith("STILL WORKING")) return (polled++, call(name, args));
  return { text, error: result.isError, image: result.content[1]?.data };
};
let polled = 0;
const ok = async (...a) => { const r = await call(...a); assert(!r.error, r.text); return r; };

try {
  assert.match((await ok("project")).text, /next stage/);
  assert.match((await ok("cut", { video: "take.mp4" })).text, /said again at 3/);
  const beat = (start, end, picture, show, x) => ({ start, end, picture, show, say: "none", text: "none", motion: "still", sound: "none", music: "a quiet tone", out: "cut", why: "covers this part of the test", ...x });
  assert.match((await call("edit", { ums: true })).text, /Plan first/);
  await ok("plan", { category: "tutorial", title: "Smoke test", goal: "show that every part works", sections: [{ name: "Test", start: 0, end: 7.5, job: "try each kind of picture" }], beats: [
    beat(0, 2.5, "screen", "the test pattern in a window"), beat(2.5, 5.5, "graphic", "5000 counting up", { text: "words a week", motion: "the number counts up", sound: "pop on five" }), beat(5.5, 7.5, "face", "the speaker", { text: "Hello" })] });
  assert.match((await call("edit", { ums: true })).text, /not approved/);
  await ok("plan", { approve: true });
  assert.match((await call("edit", { graphics: [{ kind: "count", value: 5, start: "6 six thousand", end: "7" }] })).text, /not in the transcript/);
  await ok("edit", {
    drop: [{ words: "This is the first try at it.", near: 0.5 }],
    graphics: [{ kind: "count", value: 5000, sub: "words a week", start: "6 five thousand", end: "8.6" }],
    shots: [{ file: "screen.mp4", start: "3", end: "5", title: "example.com", frame: "window", hide: [[0.1, 0.1, 0.3, 0.2]] }],
    text: [{ text: "Hello", start: "8.9", end: "9.9" }], sfx: [{ name: "pop", at: "6 five" }], music: "tone.mp3",
  });
  let at = Date.now();
  const first = await ok("render");
  console.log(first.text, `\ndraft: ${((Date.now() - at) / 1000).toFixed(1)}s`);
  const sheet = await ok("frames");
  writeFileSync(join(dir, "wide.jpg"), Buffer.from(sheet.image, "base64"));
  await ok("edit", { text: [] });
  assert.match((await ok("edit", { undo: true })).text, /went back/);
  at = Date.now();
  assert.match((await ok("render")).text, / 0 rendered/); // undone, so everything comes from the cache
  console.log(`nothing changed: ${((Date.now() - at) / 1000).toFixed(1)}s`);
  await ok("edit", { shape: "tall", face: 0.5 });
  await ok("render", { full: true });
  writeFileSync(join(dir, "tall.jpg"), Buffer.from((await ok("frames")).image, "base64"));
  assert(existsSync(join(video, "final.mp4")) && !readdirSync(video).some((f) => f.includes(".part")));
  console.log(`smoke: ok, ${id} calls (${polled} of them waiting), about ${Math.round(traffic / 4)} tokens of text\nlook at ${join(dir, "wide.jpg")} and tall.jpg`);
} finally {
  server.kill();
}
