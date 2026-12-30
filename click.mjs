// Every control in the studio window, pressed like a person, on a copy of a video:  npm run click [video folder]
// A control passes when it visibly does its job: the saved edit changes, and so does the picture or sound where it should.
// Run before every new version. It renders, so it takes minutes: not part of npm test.
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import puppeteer from "puppeteer-core";

const root = import.meta.dirname, temp = mkdtempSync(join(tmpdir(), "click-")), dir = join(temp, "video"), home = join(temp, "home");
const given = process.argv[2] && resolve(process.argv[2]);
if (given) {
  cpSync(given, dir, { recursive: true });
  for (const x of ["style.json", "fonts", "music", "sfx"]) if (existsSync(join(homedir(), ".plan-to-video", x))) cpSync(join(homedir(), ".plan-to-video", x), join(home, x), { recursive: true });
} else execFileSync(process.execPath, [join(root, "smoke.mjs"), temp], { stdio: "ignore" });
mkdirSync(home, { recursive: true });
process.env.PLAN_TO_VIDEO_HOME = home;
const { open } = await import("./studio.mjs");
const url = await open(dir, false);
const chrome = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/opt/pw-browsers/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio", "--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 760 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/favicon|404/.test(m.text()) && errors.push(m.text()));
await page.goto(url);
await page.waitForSelector("#rows button", { timeout: 30000 });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cuts = () => readFileSync(join(dir, "transcript.cuts.json"), "utf8");
const state = () => page.evaluate(async () => (await fetch("state")).json());
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", ...a], { maxBuffer: 1 << 26 }).toString();
const video = async () => join(dir, (await state()).video);
const picture = async (t) => ff("-ss", String(t), "-i", await video(), "-frames:v", "1", "-f", "md5", "-");
const audio = async () => ff("-i", await video(), "-map", "0:a", "-f", "md5", "-");
// the window shows a change at once; the render behind it is what the export will be, so wait for that to compare
const idle = async () => {
  await sleep(250);
  await page.waitForFunction(async () => !/^Exporting/.test(document.getElementById("toast").hidden ? "" : document.getElementById("toast").textContent) && !(await (await fetch("state")).json()).behind, { timeout: 240000, polling: 500 });
  await sleep(1700); // the window asks for the new state every 1.5s
};
// tried a few times: the timeline draws its rows again when a render behind finishes
const $ = async (sel, words) => {
  for (let tries = 0; tries < 10; tries++, await new Promise((r) => setTimeout(r, 300)))
    for (const h of await page.$$(sel)) if ((words === undefined || (await h.evaluate((e) => e.textContent.trim() || e.ariaLabel || e.title)) === words) && (await h.boundingBox())) return h;
  assert.fail(`not on the page: ${sel} ${words ?? ""}`);
};
const click = async (sel, words) => (await $(sel, words)).click();
const slide = async (sel, at) => { const h = await $(sel), b = await h.boundingBox(); await page.mouse.click(b.x + b.width * at, b.y + b.height / 2); };
const type = async (sel, words) => { const h = await $(sel); await h.click(); await h.evaluate((e) => e.select()); await h.type(words); await page.keyboard.press("Tab"); };
const select = async (sel, value) => (await $(sel)).select(value);
const clip = async (k, i = 0) => { await click(`#rows button[data-k=${k}][data-i="${i}"]`); await sleep(500); };
// a moment where this clip can be seen: the webcam sits under the screen and the cards
const spot = async (k, i = 0) => {
  const l = (await state()).layers, c = l[k][i], over = [...l.shots, ...l.graphics];
  return (k === "camera" && [...over.map((o) => o.end + 0.2), (c.start + c.end) / 2].find((t) => t >= c.start && t < c.end && !over.some((o) => t >= o.start && t < o.end))) || (c.start + c.end) / 2;
};
// the webcam piece with the most to see
const cam = async () => {
  const l = (await state()).layers, over = [...l.shots, ...l.graphics], free = (c) => c.end - c.start - over.reduce((n, o) => n + Math.max(0, Math.min(c.end, o.end) - Math.max(c.start, o.start)), 0);
  return l.camera.indexOf([...l.camera].sort((a, b) => free(b) - free(a))[0]);
};
const middle = spot;
const failed = [];
let passed = 0;
async function check(name, act, also) {
  const before = errors.length;
  try {
    await act();
    if (also) assert(await also(), "it did nothing");
    assert(errors.length === before, errors.slice(before).join("; "));
    passed++;
    console.log(`  ok    ${name}`);
  } catch (e) {
    failed.push(`${name}: ${e.message.split("\n")[0]}`);
    console.log(`  FAIL  ${name}: ${e.message.split("\n")[0]}`);
    await page.keyboard.press("Escape");
  }
}
// an edit: saved, drawn (picture or sound differs where asked), and no complaint
async function edit(name, act, { at, sound } = {}) {
  const was = cuts(), pic = at === undefined ? 0 : await picture(at), snd = sound && (await audio());
  await check(name, async () => {
    await act();
    await idle();
    const said = await page.evaluate(() => (document.getElementById("toast").hidden ? "" : document.getElementById("toast").textContent));
    assert(!said || said === "Exported", said);
    assert(cuts() !== was, "the edit did not change");
    if (at !== undefined) assert((await picture(at)) !== pic, `the picture at ${at.toFixed(1)}s looks the same`);
    if (sound) assert((await audio()) !== snd, "it sounds the same");
  });
}
const undo = async () => { await click("#undo"); await idle(); };

const layers = (await state()).layers;
// the webcam can only be judged with nothing on top of it: these also try the eye buttons
const uncover = async (verb) => { for (const n of ["Screen", "Graphics"]) if (await page.$(`.name button[aria-label='${verb} ${n}']`)) { await click(`.name button[aria-label='${verb} ${n}']`); await idle(); } };
// --- adjust: every slider on every kind of picture clip, then reset
await click("#bar button[aria-label^='Add text']");
await check("add text asks for words", async () => (await $("dialog input")).type("Click check"));
await edit("add text", () => page.keyboard.press("Enter"));
for (const k of ["camera", "shots", "text", "graphics"]) {
  if (!(await state()).layers[k]?.length) { console.log(`  --    no ${k} clip in this video`); continue; }
  const n = k === "camera" ? await cam() : 0;
  if (k === "camera") await uncover("Hide");
  await clip(k, n);
  for (const [key, to] of [["scale", 0.7], ["x", 0.8], ["y", 0.3], ["rotate", 0.62], ["opacity", 0.4], ["fadeIn", 0.9], ["fadeOut", 0.9]]) {
    await clip(k, n);
    if (!(await page.$(`#adj-${key}`))) continue;
    const c = (await state()).layers[k][n], at = key === "fadeIn" ? c.start + 0.1 : key === "fadeOut" ? c.end - 0.15 : await spot(k, n);
    await edit(`${k}: ${key}`, () => slide(`#adj-${key}`, to), { at });
    await undo();
  }
  await clip(k, n);
  await slide("#adj-y", 0.3);
  await idle();
  await clip(k, n);
  await edit(`${k}: reset`, () => click("#inspect button", "Reset"));
  if (k === "camera") await uncover("Show");
}
// --- words
if (layers.graphics.length) {
  const at = await middle("graphics");
  await clip("graphics");
  await edit("graphic: words", () => type("#inspect textarea", "99 words"), { at });
  await clip("graphics");
  await edit("graphic: size", () => slide("#inspect input[aria-label='Text size']", 0.9), { at });
  await clip("graphics");
  await edit("graphic: colour", () => page.$eval("#inspect input[type=color]", (e) => ((e.value = "#00ff00"), e.dispatchEvent(new Event("change")))), { at });
  await clip("graphics");
  await edit("graphic: font", () => select("#inspect select[aria-label=Font]", "Impact"), { at });
}
{
  const at = await middle("captions");
  await clip("captions");
  await edit("subtitle: words", () => type("#inspect textarea", "Different words here"), { at });
  await clip("captions");
  await edit("subtitle: size", () => slide("#inspect input[aria-label='Text size']", 0.9), { at });
  await clip("captions");
  await edit("subtitle: font", () => select("#inspect select[aria-label=Font]", "Impact"), { at });
  await clip("captions");
  await edit("subtitle: position", () => select("#inspect select[aria-label=Position]", "top"), { at });
  await clip("captions");
  await type("#inspect input[aria-label='Wrong word']", "Different");
  await type("#inspect input[aria-label='Right word']", "Another");
  await edit("subtitle: fix word everywhere", () => click("#inspect button", "Fix word everywhere"), { at });
  await clip("text");
  await edit("text: words", () => type("#inspect textarea", "New title"), { at: await middle("text") });
  await clip("text");
  await edit("text: position", () => select("#inspect select[aria-label=Position]", "bottom"), { at: await middle("text") });
}
// --- sound
if (layers.sfx.length) {
  await clip("sfx");
  await check("sound: play button", () => click("#inspect button", "Play"));
  await edit("sound: volume", () => slide("#inspect input[aria-label=Volume]", 0.95), { sound: true });
  await clip("sfx");
  await edit("sound: swap", async () => { const h = await $("#inspect select"); const [a, b] = await h.evaluate((s) => [s.options[0].value, s.options[1].value]); await h.select((await state()).layers.sfx[0].label === a ? b : a); }, { sound: true });
}
// --- the whole picture
await click("#tl #ruler .lane");
await sleep(300);
for (const g of ["clean", "bright", "warm", "cool"]) await edit(`camera colour: ${g}`, () => click(`#grade button[data-grade=${g}]`));
await edit("shape: tall", () => click("#shape button[data-shape=tall]"));
await edit("shape: wide", () => click("#shape button[data-shape=wide]"));
// --- on the video itself
for (const k of ["shots", "camera"]) {
  if (!layers[k]?.length) continue;
  const n = k === "camera" ? await cam() : 0;
  await clip(k, n);
  await edit(`${k}: drag on the video`, async () => {
    const b = await (await $(".gizmo")).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 30, { steps: 6 });
    await page.mouse.up();
  }, { at: await spot(k, n) });
  await undo();
  await clip(k, n);
  await edit(`${k}: resize by the corner`, async () => {
    const b = await (await $(".gizmo .se")).boundingBox(), g = await (await $(".gizmo")).boundingBox();
    await page.mouse.move(b.x + 3, b.y + 3);
    await page.mouse.down();
    await page.mouse.move(g.x + g.width * 0.75, g.y + g.height * 0.75, { steps: 6 });
    await page.mouse.up();
  }, { at: await spot(k, n) });
  await undo();
}
// --- library tiles
const park = async (t) => { const l = await (await $("#marks")).boundingBox(), s = (await state()).seconds; await page.mouse.click(l.x + (l.width * t) / s, l.y + l.height / 2); await sleep(300); };
await click("#tabs button", "Sounds");
await check("sound groups", async () => { await click("#facets button", "Interface"); await sleep(300); await click(".tile.snd canvas"); });
await check("sound search", async () => { await (await $("#find")).type("click"); await sleep(300); assert((await page.$$(".tile.snd")).length); });
await park(1);
await edit("sound: + adds it", () => click(".tile.snd .line button"), { sound: true });
await (await $("#find")).click({ clickCount: 3 });
await page.keyboard.press("Backspace");
await click("#tabs button", "Text");
for (const name of ["Title", "Big middle", "Highlight"]) {
  await park(1.2);
  await click(".tile button", name);
  await (await $("dialog input")).type(name);
  await edit(`text tile: ${name}`, () => page.keyboard.press("Enter"), { at: 1.9 });
  await undo();
}
// colours as a browser reads the export (bt709), compared small
const small = (matrix, ...input) => execFileSync("ffmpeg", ["-v", "error", ...input, "-frames:v", "1", "-vf", `scale=96:54${matrix},format=rgb24`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 24 });
async function same(name, t) {
  await check(`live matches export: ${name} at ${t.toFixed(2)}s`, async () => {
    const frame = Math.round(t * 30);
    await page.$eval("#film", (f, at) => (f.pause(), (f.currentTime = at)), (frame + 0.5) / 30);
    await sleep(1500);
    await page.$eval("#toast", (e) => (e.hidden = true)); // a message over the picture is not part of it
    const shot = join(temp, "live.png");
    await (await $("#film")).screenshot({ path: shot });
    const a = small("", "-i", shot), b = small(":in_color_matrix=bt709", "-ss", Math.max(0, frame / 30 - 0.001).toFixed(4), "-i", join(dir, "final.mp4"));
    const off = a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
    console.log(`        differs by ${off.toFixed(1)} of 255`);
    assert(off < 14, `they differ by ${off.toFixed(0)} of 255`);
  });
}
await click("#tabs button", "Graphics");
for (const [name, words] of [["Title card", "Hello"], ["Quote", "A line"], ["List", "one, two"], ["Number", "42"], ["Keys", "Ctrl, K"]]) {
  await park(0.3);
  await click(".tile button", name);
  await (await $("dialog input")).type(words);
  await edit(`graphic tile: ${name}`, () => page.keyboard.press("Enter"), { at: 1.5 });
  await undo();
}
await uncover("Hide");
await click("#tabs button", "Effects");
for (const name of ["Tilt", "Dim", "2× speed", "Half speed"]) {
  const n = await cam();
  await clip("camera", n);
  await edit(`effect: ${name}`, () => click(".tile button", name), { at: await spot("camera", n) });
  await undo();
}
// zooms: their own row, changed by hand, and the live picture matches the export while one eases in and holds
for (const name of ["Zoom in", "Close up"]) {
  await park(0.3);
  await edit(`effect: ${name}`, () => click(".tile button", name), { at: 1 });
  await undo();
}
await park(0.3);
await edit("zoom: add", () => click(".tile button", "Close up"), { at: 1 });
const zooms = async () => (await state()).zooms;
await clip("zooms");
for (const [key, at] of [["scale", 0.8], ["in", 0.5], ["out", 0.5], ["across", 0.1], ["down", 0.9]]) await edit(`zoom: ${key}`, () => slide(`#zoom-${key}`, at), {});
await check("zoom: the changes are kept", async () => { const [z] = await zooms(); assert(z.scale > 200 && z.in > 0.5 && z.out > 0.5 && z.at[0] < 0.3 && z.at[1] > 0.7, JSON.stringify(z)); });
await check("zoom: further in, part way through", async () => { await park((await state()).layers.zooms[0].start + 0.8); await click(".tile button", "Zoom in"); await idle(); const z = await zooms(); assert(z.length === 2 && Math.abs(z[0].end - z[1].start) < 0.02, JSON.stringify(z)); });
await click("#full");
await idle();
for (const t of [(await state()).layers.zooms[0].start + 0.3, (await state()).layers.zooms[1].start + 0.4]) await same("zoom", t);
await check("zoom: delete one", async () => { await clip("zooms", 1); await click("#del"); await idle(); assert((await zooms()).length === 1); });
await check("zoom: move on the timeline", async () => {
  const h = await $('#rows button[data-k=zooms][data-i="0"]'), b = await h.boundingBox(), was = (await zooms())[0].start;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2, { steps: 5 }); await page.mouse.up(); await idle();
  assert((await zooms())[0].start > was + 0.1);
});
await check("zoom: hide the row", async () => { await click(".name button[aria-label='Hide Zooms']"); await idle(); assert(!(await page.$eval("#film", (f) => f.scene().zoom))); await click(".name button[aria-label='Show Zooms']"); await idle(); });
await clip("zooms");
await click("#del");
await idle();
await click("#tabs button", "Transitions");
// the last cut: the one least likely to sit under a card
const join2 = (await state()).layers.camera.findLastIndex((c, i, all) => all[i + 1] && all[i + 1].from - c.until > 0.01);
if (join2 >= 0) {
  const at = (await state()).layers.camera[join2].end;
  for (const name of ["Dissolve", "Zoom", "Swipe", "Shake"]) {
    await park(at);
    await edit(`transition: ${name}`, () => click(".tile button", name), { at: at - 0.05 });
    await undo();
  }
}
for (const name of ["From black", "To black"]) {
  const n = await cam();
  await clip("camera", n);
  const c = (await state()).layers.camera[n];
  await edit(`transition: ${name}`, () => click(".tile button", name), { at: name === "From black" ? c.start + 0.05 : c.end - 0.08 });
  await undo();
}
await uncover("Show");
await click("#mode button[data-mode=Plan]");
await click("#tabs button", "Styles");
const mix = () => JSON.parse(readFileSync(join(dir, "mix.json"), "utf8"));
const shelf = () => sleep(900);
await check("styles: pick a genre", async () => { await click("#shelf .tile button[aria-label='tutorial']"); await shelf(); assert(mix().base === "tutorial"); });
await check("styles: borrow a part from another", async () => { await click("#shelf .mix button", "pacing"); await shelf(); await click("#shelf .tile button[aria-label='commentary']"); await shelf(); assert.deepEqual(mix().borrow, [{ part: "pacing", from: "commentary" }]); });
await check("styles: like a detail of one video", async () => { await click("#shelf .heart"); await (await $("dialog input")).type("the clean zooms"); await page.keyboard.press("Enter"); await shelf(); assert(mix().likes[0].note === "the clean zooms"); });
await check("styles: take the like and the part away", async () => { await click("#shelf .likes button"); await shelf(); await click("#shelf .mix button[title=Remove]"); await shelf(); assert(!mix().likes.length && !mix().borrow.length); });
await check("styles: the AI can read the mix", async () => { const { readMix, direction } = await import("./mix.mjs"); assert(/tutorial/i.test(direction(readMix(dir), home))); });
await check("styles: use a look", async () => { const was = existsSync(join(home, "style.json")) && readFileSync(join(home, "style.json"), "utf8"); await click("#shelf .tile button[aria-label='Use this look']"); await idle(); assert(readFileSync(join(home, "style.json"), "utf8") !== was); });
// --- toolbar and timeline
await click("#mode button[data-mode=Edit]");
await uncover("Hide");
await click("#tabs button", "Sounds");
await park(1);
await clip("camera");
await park(1);
await clip("camera");
await edit("toolbar: split", async () => { await click("#tl #ruler .lane"); await park(1); await click("#split"); });
await edit("toolbar: undo", () => click("#undo"));
await edit("toolbar: redo", () => click("#redo"));
await undo();
await clip("camera");
await edit("toolbar: cut the start off", () => click("#trimL"));
await undo();
await clip("camera");
await edit("toolbar: cut the end off", () => click("#trimR"));
await undo();
await clip("text");
await edit("toolbar: duplicate", () => click("#dup"));
await undo();
await clip("text");
await edit("toolbar: delete", () => click("#del"));
await undo();
await clip("camera");
await edit("toolbar: punch in", () => click("#punch"), { at: await middle("camera") });
await undo();
await check("toolbar: snap", async () => { await click("#snap"); assert((await page.$eval("#snap", (e) => e.ariaPressed)) === "false"); await click("#snap"); });
await check("toolbar: ask AI", async () => { await click("#ask"); assert(await page.$eval("#ai", (e) => !e.hidden)); await click("#panes button[data-pane=adjust]"); });
await check("toolbar: zoom and fit", async () => { await slide("#zoom", 0.6); const w = await page.$eval("#wide", (e) => e.style.width); assert(parseFloat(w) > 100, "no zoom"); await click("#fit"); assert((await page.$eval("#wide", (e) => e.style.width)) === "100%", "fit did not reset"); });
const lane = async () => (await $("#marks")).boundingBox();
await edit("timeline: highlight, then cut", async () => {
  const b = await (await $("#rows button[data-k=camera]")).boundingBox(), r = await lane(), y = b.y - 4;
  // drag along the empty strip above a row
  await page.mouse.move(r.x + r.width * 0.05, r.y + r.height + 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.15, r.y + r.height + 2, { steps: 5 });
  await page.mouse.up();
  await click("#panes button[data-pane=adjust]");
  await click("#cut");
});
await undo();
await edit("timeline: drag a clip", async () => {
  const b = await (await $("#rows button[data-k=text]")).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 80, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
});
await undo();
await edit("timeline: drag an edge", async () => {
  const b = await (await $("#rows button[data-k=text]")).boundingBox();
  await page.mouse.move(b.x + b.width - 3, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width + 40, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
});
await undo();
await uncover("Show");
for (const k of ["text", "graphics", "shots", "camera", "captions", "sfx", "music"]) {
  if (!layers[k]?.length && k !== "text") continue;
  const sound = ["sfx", "music"].includes(k), name = { text: "Text", graphics: "Graphics", shots: "Screen", camera: "Webcam", captions: "Subtitles", sfx: "Sounds", music: "Music" }[k];
  if (k === "camera") await uncover("Hide");
  const at = sound ? undefined : await middle(k, k === "camera" ? await cam() : 0);
  await edit(`hide ${name}`, () => click(`.name button[aria-label='Hide ${name}']`), { at, sound });
  await edit(`show ${name}`, () => click(`.name button[aria-label='Show ${name}']`), { at, sound });
  if (k === "camera") await uncover("Show");
}
await check("lock and unlock", async () => { await click(".name button[aria-label='Lock Text']"); await clip("text"); assert(await page.$eval("#del", (e) => e.disabled), "locked clip can be deleted"); await click(".name button[aria-label='Unlock Text']"); });
const clock = () => page.$eval("#clock", (e) => e.textContent);
await check("transport: play and pause", async () => { await park(0.5); const was = await clock(); await click("#play"); await sleep(1200); await click("#play"); assert((await clock()) !== was); });
await check("transport: one frame on and back", async () => { await park(1); await sleep(300); const was = await page.$eval("#film", (v) => v.currentTime); await click("#fwd"); await sleep(400); assert((await page.$eval("#film", (v) => v.currentTime)) > was); await click("#back"); });
await check("timeline: scrub the ruler", async () => { const r = await lane(); await page.mouse.move(r.x + 5, r.y + 8); await page.mouse.down(); await page.mouse.move(r.x + r.width / 2, r.y + 8, { steps: 8 }); await page.mouse.up(); await sleep(500); assert((await page.$eval("#film", (v) => v.currentTime)) > 0.5); });
await check("keys: space plays", async () => { await park(0.5); await page.keyboard.press("Space"); await sleep(500); assert(!(await page.$eval("#film", (v) => v.paused))); await page.keyboard.press("Space"); });
// --- feedback: a marked spot and a note must reach the AI with the moment, the clip and the picture
await check("feedback: box on the video, note, send", async () => {
  await click("#tl #ruler .lane");
  await park(1.5);
  const s = await (await $("#stage")).boundingBox();
  await page.mouse.move(s.x + s.width * 0.1, s.y + s.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(s.x + s.width * 0.4, s.y + s.height * 0.5, { steps: 6 });
  await page.mouse.up();
  await (await $("#note")).type("Fix this corner");
  await click("#send");
  await sleep(2000);
  const { handle } = await import("./mcp.mjs");
  const got = await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "notes", arguments: { folder: dir } } });
  const text = got.result.content.map((c) => c.text ?? "").join("\n");
  assert(/Fix this corner/.test(text), "the note did not arrive");
  assert(/0:01/.test(text), "without its moment");
  assert(got.result.content.some((c) => c.type === "image"), "without its picture");
});
for (let i = 0; i < 4; i++) await check(`feedback: quick button ${i + 1}`, async () => { await click("#panes button[data-pane=ai]"); const n = await page.$$eval("#log li", (l) => l.length); await (await page.$$("#quick button"))[i].click(); await sleep(2000); assert((await page.$$eval("#log li", (l) => l.length)) > n); });
await check("panels resize", async () => { const w = () => page.$eval("#left", (e) => e.offsetWidth), was = await w(), g = await (await $("#gl")).boundingBox(); await page.mouse.move(g.x + g.width / 2, g.y + 100); await page.mouse.down(); await page.mouse.move(g.x + 60, g.y + 100, { steps: 4 }); await page.mouse.up(); assert((await w()) > was + 30); });
// --- planning
await click("#mode button[data-mode=Plan]");
await click("#tabs button", "Brief");
await check("plan: brief saves", async () => { await type("#shelf textarea", "A video about clicking"); await sleep(2000); assert(/clicking/.test(readFileSync(join(dir, "brief.json"), "utf8"))); });
await check("plan: make my storyboard", async () => { await click("#shelf button", "Make my storyboard"); await sleep(2000); assert(await page.$eval("#ai", (e) => !e.hidden)); });
await check("plan: shots and footage tabs", async () => { await click("#tabs button", "Shots"); await click("#tabs button", "Footage"); await sleep(300); await $("#shelf button", "Add files"); });
await click("#mode button[data-mode=Edit]");
// --- export
await check("export: full-size file with the changes", async () => { await click("#full"); await idle(); assert((await state()).video === "final.mp4"); });
await check("after reload: the edit is still there", async () => { const was = JSON.stringify((await state()).layers); await page.reload(); await page.waitForSelector("#rows button"); assert(JSON.stringify((await state()).layers) === was); });

await click("#mode button[data-mode=Edit]");
await page.$eval("#gizmo, .gizmo", (g) => (g.style.visibility = "hidden")).catch(() => {});
await check("live: an edit shows within two seconds, with no message, while playing on", async () => {
  await clip("shots");
  await page.$eval("#film", (f) => ((f.currentTime = 0.2), f.play()));
  const was = await page.$eval("#film", (f) => JSON.stringify(f.scene().shots)), from = Date.now();
  await slide("#adj-scale", 0.4);
  await page.waitForFunction((before) => JSON.stringify(document.getElementById("film").scene().shots) !== before, { timeout: 2000, polling: 50 }, was);
  await sleep(400);
  console.log(`        shown in ${Date.now() - from - 400} ms`);
  assert(await page.$eval("#film", (f) => !f.paused), "playback stopped");
  assert(await page.$eval("#toast", (e) => e.hidden), "a message appeared");
  await page.$eval("#film", (f) => f.pause());
});
await idle();
await clip("captions");
await click("#grade button[data-grade=warm]").catch(async () => { await click("#tl #ruler .lane"); await click("#grade button[data-grade=warm]"); });
await idle();
await click("#full");
await idle();
await page.$eval("body", () => document.head.append(Object.assign(document.createElement("style"), { textContent: ".gizmo,.ring{display:none}" })));
for (const c of (await state()).layers.captions) await same("subtitle", (c.start + c.end) / 2);
for (const k of ["shots", "graphics", "text", "camera"]) for (const c of (await state()).layers[k].slice(0, 2)) await same(k, (c.start + c.end) / 2);
await check("live: the same length and sound cues as the export", async () => {
  const view = await page.$eval("#film", (f) => f.scene()), out = +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", join(dir, "final.mp4")]).toString();
  assert(Math.abs(view.seconds - out) < 0.1, `${view.seconds}s live, ${out}s exported`);
  assert.deepEqual(view.sfx.map((x) => x.at), (await state()).layers.sfx.map((x) => +x.start.toFixed(3)));
});

writeFileSync(join(temp, "result.txt"), failed.join("\n"));
console.log(`\n${passed} controls work, ${failed.length} do not${errors.length ? `\npage errors: ${[...new Set(errors)].join("; ")}` : ""}`);
await browser.close();
process.exit(failed.length ? 1 : 0);
