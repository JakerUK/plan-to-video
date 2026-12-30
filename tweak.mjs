// Small changes made by hand in the studio window. No AI, so no tokens: the same edit and render the AI uses.
import assert from "node:assert";
import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, constants } from "node:fs";
import { constants as constants_, homedir, setPriority } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keeps, probe } from "./cut.mjs";
import { scene, sounds, tidy } from "./draft.mjs";
import { original } from "./studio.mjs";
import { dress } from "./graphics.mjs";
import { genres, readMix, saveMix } from "./mix.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const home = () => process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video");
const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const cuts = (dir) => join(dir, "transcript.cuts.json");

// what the toolbar and inspector need. rev changes when anyone edits, so a stale window cannot change the wrong clip
export function desk(dir) {
  if (!existsSync(cuts(dir))) return {};
  const c = json(cuts(dir));
  const adjust = Object.fromEntries(["text", "graphics", "shots"].map((k) => [k, (c[k] ?? []).map((x) => x.adjust ?? {})]));
  return { rev: statSync(cuts(dir)).mtimeMs, zooms: c.zooms ?? [], face: c.face, shape: c.shape, grade: typeof c.grade === "string" ? c.grade : "none", hidden: c.hidden ?? [], frames: c.frames ?? [], transitions: c.transitions ?? [], speed: c.speed ?? [], adjust, subtitles: c.subtitles ?? {},
    text: (c.text ?? []).map(({ text, place, colour, font }) => ({ text, place, colour, font })),
    graphics: (c.graphics ?? []).map(({ title, text, sub, value, items, size, colour, font }) => ({ title, text, sub, value, items: items?.map((i) => i.text), size, colour, font })), sfx: (c.sfx ?? []).map(({ name, volume }) => ({ name, volume: volume ?? sounds().find((s) => s.name === name)?.volume ?? 0.25 })) };
}

const files = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".json")).map((f) => join(dir, f)) : []);
const styles = () => [...files(join(ROOT, "styles")), ...files(join(home(), "styles"))];
// what a picked style changes
const LOOK = ["colors", "font", "weight", "radius", "animation", "reveal", "tilt", "glow", "glowAt", "shadow", "room", "captionColor", "references"];
const look = (s) => Object.fromEntries(LOOK.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));
// the big genres, and the person's own style notes (not their other notes), each with a private preview if there is one
const picks = () => genres(home()).filter((g) => !g.mine || /^tags:.*\bstyle\b/m.test(readFileSync(join(home(), "library", `${g.id.slice(5)}.md`), "utf8")))
  .map((g) => (g.mine ? { ...g, preview: existsSync(join(home(), "previews", `${g.id.slice(5)}.svg`)) } : g));
export function library(dir) {
  const mine = existsSync(join(home(), "style.json")) ? json(join(home(), "style.json")) : {};
  const used = (s) => Object.entries(look(s)).every(([k, v]) => JSON.stringify(mine[k]) === JSON.stringify(v));
  return {
    genres: picks(),
    mix: readMix(dir),
    styles: styles().map((f) => { const s = json(f); return { mine: f.startsWith(home()), name: basename(f, ".json"), description: s.description ?? "", colors: Object.values(s.colors ?? {}).slice(0, 5), ground: s.colors?.ground, ink: s.colors?.ink, accent: s.colors?.anchor, current: used(s) }; }),
    sounds: sounds().map(({ name, group, kind, feel, when }) => ({ name, group, kind, feel, when })),
    ideas: files(join(ROOT, "references", "library")).map((f) => { const e = json(f); return { title: e.title, creator: e.creator, category: e.category, style: e.style, tags: Object.values(e.tags ?? {}).flat().filter((t) => t !== "not-studied"), url: /^https:\/\//.test(e.url) ? e.url : null, summary: e.notes?.summary ?? "" }; }),
  };
}

// an imported style is a stranger's file: keep only known settings in plain shapes, since they end up in drawn graphics
export function clean(s) {
  const out = {}, word = (v) => typeof v === "string" && /^[\w -]{1,40}$/.test(v), hex = (v) => /^#[\da-f]{6}$/i.test(v);
  const colors = Object.entries(s?.colors ?? {}).filter(([k, v]) => /^\w{1,20}$/.test(k) && hex(v));
  assert(colors.length, 'not a style file: it needs "colors" such as {"ground": "#161617", "ink": "#F5F5F7"}');
  out.colors = Object.fromEntries(colors);
  for (const k of ["font", "captionFont", "animation", "reveal"]) if (word(s[k])) out[k] = s[k];
  for (const k of ["weight", "radius", "tilt", "glow", "shadow"]) if (Number.isFinite(s[k])) out[k] = s[k];
  if (hex(s.captionColor)) out.captionColor = s.captionColor;
  if (Number.isFinite(s.room?.blur) && Number.isFinite(s.room?.darken)) out.room = { blur: s.room.blur, darken: s.room.darken };
  if (typeof s.description === "string") out.description = s.description.slice(0, 200);
  return out;
}

const LISTS = ["text", "graphics", "shots", "sfx", "zooms"];
const TIMES = ["sub_at", "cut_at", "becomes_at", "down", "up"];
// how loud a sound added by hand starts: the soft takes need more to be heard under a voice
const LOUD = { click: 0.6, swoosh: 1 };
// one button press as the change the edit tool understands
export function change(c, kept, a) {
  const real = (t) => +original(kept, Number(t)).toFixed(2);
  // a sound placed at the very end would never be heard
  const heard = (t) => real(Math.max(0, Math.min(Number(t), kept.reduce((n, [a, b, rate = 1]) => n + (b - a) / rate, 0) - 0.3)));
  const item = () => { const x = LISTS.includes(a.layer) && c[a.layer]?.[a.item]; assert(x, "that clip is gone"); return x; };
  // zooms name a recording by its number, so they follow it when the numbers change
  const renumber = (pieces) => c.zooms.flatMap((z) => {
    if (z.on === undefined) return [z];
    const at = pieces.slice(0, z.on).reduce((n, p) => n + p.length, 0), own = pieces[z.on] ?? [];
    return own.length ? [{ ...z, on: at + Math.max(0, own.findLastIndex((x) => z.start >= x.start - 0.01)) }] : [];
  });
  const swap = (to) => {
    const pieces = c[a.layer].map((x, i) => (i === a.item ? to(x) : [x]));
    return { [a.layer]: pieces.flat(), ...(a.layer === "shots" && c.zooms ? { zooms: renumber(pieces) } : {}) };
  };
  if (a.op === "cut") return { add: [{ start: real(a.from), end: real(a.to) }] };
  if (a.op === "delete") return a.layer === "music" ? { music: "none" } : (item(), swap(() => []));
  if (a.op === "move") {
    const x = item(), t = real(a.at);
    if (a.layer === "sfx") return swap(() => [{ ...x, at: heard(a.at) }]);
    if (a.edge === "end") return swap(() => [{ ...x, end: t }]);
    // trimming the front of a recording also starts it later, so what is on screen stays in step
    if (a.edge === "left") return swap(() => [{ ...x, start: t, ...(x.file && a.layer === "shots" ? { in: +Math.max(0, (x.in ?? 0) + t - x.start).toFixed(2) } : {}) }]);
    const by = (v) => +(v + t - x.start).toFixed(2); // what appears inside a graphic moves with it
    return swap(() => [{ ...x, ...Object.fromEntries(TIMES.filter((k) => x[k] !== undefined).map((k) => [k, by(x[k])])), ...(x.items ? { items: x.items.map((i) => (i.at === undefined ? i : { ...i, at: by(i.at) })) } : {}), start: t, end: by(x.end) }]);
  }
  if (a.op === "split") {
    const t = real(a.at);
    if (a.layer === "camera") return { splits: [...(c.splits ?? []), t] };
    const x = item();
    assert(["text", "shots"].includes(a.layer), "this kind of clip cannot be split");
    assert(t > x.start + 0.1 && t < x.end - 0.1, "put the playhead inside the clip first");
    return swap(() => [{ ...x, end: t }, { ...x, start: t, ...(a.layer === "shots" ? { in: +((x.in ?? 0) + t - x.start).toFixed(2) } : {}) }]);
  }
  if (a.op === "duplicate") {
    const x = item();
    if (a.layer === "sfx") return swap(() => [x, { ...x, at: +(x.at + 0.5).toFixed(2) }]);
    const by = (v) => +(v + x.end - x.start).toFixed(2);
    return swap(() => [x, { ...x, ...Object.fromEntries(TIMES.filter((k) => x[k] !== undefined).map((k) => [k, by(x[k])])), ...(x.items ? { items: x.items.map((i) => (i.at === undefined ? i : { ...i, at: by(i.at) })) } : {}), start: x.end, end: by(x.end) }]);
  }
  if (a.op === "adjust") {
    const next = (was) => (a.reset ? undefined : tidy({ ...was, ...a.set }));
    if (a.layer === "camera") {
      // times here are already those of the original recording, straight from the clip
      const from = Number(a.from), until = Number(a.until), frames = c.frames ?? [];
      assert(until > from, "that clip is gone");
      const middle = (from + until) / 2, adjust = next((frames.find((f) => f.start <= middle && f.end > middle) ?? {}).adjust);
      const rest = frames.flatMap((f) => [{ ...f, end: Math.min(f.end, from) }, { ...f, start: Math.max(f.start, until) }].filter((x) => x.end - x.start > 0.02));
      return { frames: [...rest, ...(adjust ? [{ start: from, end: until, adjust }] : [])].sort((x, y) => x.start - y.start) };
    }
    assert(["text", "graphics", "shots"].includes(a.layer), "this kind of clip cannot be adjusted");
    item();
    return swap(({ adjust, ...x }) => { const now = next(adjust); return [now ? { ...x, adjust: now } : x]; });
  }
  // the cut nearest the playhead gets the transition; no kind takes it away again
  if (a.op === "transition") {
    const at = real(a.at), joins = kept.slice(1).flatMap(([from], i) => (from - kept[i][1] > 0.001 ? [[kept[i][1], from]] : []));
    assert(joins.length, "there is no cut to put it on: split and remove a piece first");
    const [end, start] = joins.sort((x, y) => Math.abs(x[0] - at) - Math.abs(y[0] - at))[0];
    const rest = (c.transitions ?? []).filter((t) => t.at < end - 0.05 || t.at > start + 0.05);
    return { transitions: [...rest, ...(a.kind ? [{ at: end, kind: a.kind }] : [])] };
  }
  if (a.op === "speed") {
    const from = Number(a.from), until = Number(a.until), rate = Number(a.rate);
    assert(until > from, "that clip is gone");
    const rest = (c.speed ?? []).flatMap((s) => [{ ...s, end: Math.min(s.end, from) }, { ...s, start: Math.max(s.start, until) }].filter((x) => x.end - x.start > 0.02));
    return { speed: [...rest, ...(rate === 1 ? [] : [{ start: from, end: until, rate }])].sort((x, y) => x.start - y.start) };
  }
  if (a.op === "hide") return { hidden: a.on ? [...new Set([...(c.hidden ?? []), a.layer])] : (c.hidden ?? []).filter((k) => k !== a.layer) };
  // a new zoom is a quick jump in and out, on what is showing. Inside one already there, it goes further from here
  if (a.op === "zoom") {
    const t = real(a.at), shot = (c.hidden ?? []).includes("shots") ? -1 : (c.shots ?? []).findIndex((s) => t >= s.start && t < s.end), on = shot < 0 ? undefined : shot;
    const same = (c.zooms ?? []).filter((z) => z.on === on), inside = same.find((z) => t >= z.start - 0.05 && t < z.end);
    const start = inside && t - inside.start < 0.3 ? inside.start : t;
    const end = inside ? inside.end : Math.min(real(Number(a.at) + 2), ...same.filter((z) => z.start > t).map((z) => z.start));
    assert(end - start > 0.3, "there is no room for a zoom here: move the playhead");
    const rest = (c.zooms ?? []).flatMap((z) => (z !== inside ? [z] : start > z.start ? [{ ...z, end: start }] : []));
    return { zooms: [...rest, { start, end, scale: Number(a.scale) || 120, in: 0, out: 0, ...(on === undefined ? {} : { on }) }] };
  }
  if (a.op === "set") {
    const x = item();
    if (a.layer === "zooms") return swap(() => [{ ...x, ...a.zoom }]);
    if (a.layer === "sfx") return swap((x) => [{ ...x, name: String(a.name ?? x.name), volume: Math.min(1, Math.max(0, Number(a.volume ?? x.volume ?? 0.25))) }]);
    assert(["text", "graphics"].includes(a.layer), "this kind of clip has no words");
    const { size, colour, font, ...rest } = x, next = { ...rest, ...dress({ size, colour, font, ...a.look }) };
    const say = (v, most = 160) => String(v).slice(0, most).trim();
    if (a.layer === "text") {
      if (a.text !== undefined) (assert(say(a.text), "type the words first"), (next.text = say(a.text, 120)));
      if (a.look?.place) next.place = dress(a.look).place;
    } else {
      for (const k of ["title", "text", "sub"]) if (a.words?.[k] !== undefined) say(a.words[k]) ? (next[k] = say(a.words[k])) : delete next[k];
      if (a.words?.value !== undefined) next.value = Number(String(a.words.value).replace(/[, ]/g, ""));
      if (a.words?.items) next.items = x.items.map((i, n) => ({ ...i, text: say(a.words.items[n] ?? i.text) }));
    }
    return swap(() => [next]);
  }
  // one line of subtitles rewritten, and the look of all of them
  if (a.op === "line") {
    const start = real(a.from), end = real(a.to);
    assert(end > start, "that line is gone");
    return { respell: [...(c.respell ?? []).filter((e) => e.start < start - 0.05 || e.end > end + 0.05), { start, end, text: String(a.text) }] };
  }
  if (a.op === "subtitles") return { subtitles: { ...c.subtitles, ...a.set } };
  if (a.op === "text") {
    assert(String(a.text ?? "").trim(), "type the words first");
    return { text: [...(c.text ?? []), { text: String(a.text).slice(0, 120), start: real(a.at), end: real(Number(a.at) + 2), ...(a.place === "middle" ? { place: "middle" } : {}), ...(a.accent ? { accent: true } : {}) }] };
  }
  // a ready-made animated graphic from a few words: the renderer checks them
  if (a.op === "graphic") {
    const words = String(a.words ?? "").trim().slice(0, 160), items = words.split(",").map((t) => ({ text: t.trim() })).filter((x) => x.text);
    assert(words, "type the words first");
    const what = a.kind === "count" ? { value: Number(words.replace(/[, ]/g, "")) } : ["list", "keys"].includes(a.kind) ? { items } : { text: words };
    // one card at a time: it starts after one already there and stops before the next
    const list = c.graphics ?? [], at = real(a.at), start = list.find((g) => at > g.start - 0.05 && at < g.end)?.end ?? at;
    const end = Math.min(start + real(Number(a.at) + 3) - at, ...list.filter((g) => g.start >= start).map((g) => g.start));
    assert(end - start > 0.6, "there is no room for a card here: move the playhead");
    return { graphics: [...list, { kind: String(a.kind), ...what, start, end }].sort((x, y) => x.start - y.start) };
  }
  if (a.op === "sfx") return { sfx: [...(c.sfx ?? []), { name: String(a.name), at: heard(a.at), ...(LOUD[a.name] ? { volume: LOUD[a.name] } : {}) }] };
  if (a.op === "word") return { fix: [{ from: String(a.from), to: String(a.to).slice(0, 60) }] };
  if (a.op === "look") return { ...(a.grade ? { grade: String(a.grade) } : {}), ...(a.shape ? { shape: a.shape } : {}) };
  assert.fail(`unknown change: ${a.op}`);
}

export const render = (dir, full, quiet) => new Promise((ok, no) => {
  const child = execFile(process.execPath, [join(ROOT, "draft.mjs"), "transcript.cuts.json", ...(full ? ["--full"] : [])], { cwd: dir, maxBuffer: 1 << 26 }, (e, _, err) => (e ? no(new Error(err.match(/Error(?: \[\w+\])?: (.*)/)?.[1] ?? (err || e.message).slice(-400))) : ok()));
  // the render behind gives way to the editor: ffmpeg started from it takes the same low priority
  if (quiet) try { setPriority(child.pid, constants_.priority.PRIORITY_LOW); } catch {}
});

// the render that follows each change, out of sight: the AI's frames and note pictures come from it. Changes made while
// one is drawing are all taken by the next
const behind = new Map();
function later(dir) {
  if (behind.has(dir)) return void behind.set(dir, true);
  behind.set(dir, false);
  render(dir, false, true).catch(() => {}).finally(() => { const again = behind.get(dir); behind.delete(dir); if (again) later(dir); });
}

// ponytail: redo steps live as long as this window server; a change by anyone drops them
const redos = new Map();
let queue = Promise.resolve();
// one change at a time: two renders of one video would tread on each other
export const tweak = (dir, a) => {
  const job = queue.then(() => apply(dir, a));
  queue = job.catch(() => {});
  return job;
};
async function apply(dir, a) {
  if (a.op === "import") {
    const name = String(a.name).toLowerCase().replace(/\.json$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "my-style";
    const style = clean(a.style), mine = join(home(), "styles");
    mkdirSync(mine, { recursive: true });
    writeFileSync(join(mine, `${name}.json`), JSON.stringify(style, null, 1));
    return { ok: true, name };
  }
  if (a.op === "style") {
    const file = styles().find((f) => basename(f, ".json") === a.name);
    assert(file, "no such style");
    mkdirSync(home(), { recursive: true });
    const current = join(home(), "style.json");
    if (!existsSync(current)) copyFileSync(file, current);
    else {
      // only the look changes: their rules, music, subtitle font, background and screen stay. The first original is kept for good
      try { copyFileSync(current, join(home(), "style.original.json"), constants.COPYFILE_EXCL); } catch (e) { if (e.code !== "EEXIST") throw e; }
      writeFileSync(current, JSON.stringify({ ...json(current), ...look(json(file)) }, null, 1));
    }
    if (existsSync(cuts(dir))) later(dir);
    return { ok: true };
  }
  if (a.op === "mix") return saveMix(dir, a.mix, home()), { ok: true };
  assert(existsSync(cuts(dir)), "nothing to change yet: your AI has to make a draft first");
  if (a.op === "full") return await render(dir, true), { ok: true };
  const { edit } = await import("./mcp.mjs");
  const redo = redos.get(dir), mine = redo && redo.rev === statSync(cuts(dir)).mtimeMs ? redo.steps : [];
  redos.delete(dir);
  if (a.op === "undo") {
    const before = readFileSync(cuts(dir), "utf8");
    edit(dir, { undo: true });
    redos.set(dir, { steps: [...mine, before], rev: statSync(cuts(dir)).mtimeMs });
  } else if (a.op === "redo") {
    assert(mine.length, "nothing to redo");
    const back = join(dir, "transcript.cuts.undo.json"), history = existsSync(back) ? json(back) : [];
    writeFileSync(back, JSON.stringify([...history, json(cuts(dir))].slice(-20)));
    writeFileSync(cuts(dir), mine.at(-1));
    redos.set(dir, { steps: mine.slice(0, -1), rev: statSync(cuts(dir)).mtimeMs });
  } else {
    assert(a.rev === statSync(cuts(dir)).mtimeMs, "the video just changed: try again");
    const c = json(cuts(dir)), source = probe(resolve(dir, c.source));
    edit(dir, change(c, keeps(c.cuts, source.duration, source.fps, c.speed), a));
  }
  // drawn live: only check that it can still be drawn, and take it back if it cannot
  try {
    await scene(dir);
  } catch (e) {
    if (a.op !== "undo" && a.op !== "redo") edit(dir, { undo: true });
    throw e;
  }
  later(dir);
  return { ok: true };
}
