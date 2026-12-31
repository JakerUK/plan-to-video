// The plan comes before the edit: every second says what is seen, written, heard and moving, and why. Code checks it is
// complete and inside the guardrails (references/guardrails.json), draws it as a storyboard, and locks the edit until the
// person has said yes to this exact plan. Times are seconds in the finished video.
import assert from "node:assert";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOOKS } from "./study.mjs";

const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const RULES = json(join(dirname(fileURLToPath(import.meta.url)), "references", "guardrails.json"));
const FILE = "plan.json", BOARD = "storyboard.html";
export const FIELDS = { say: "the words spoken, or none", picture: Object.keys(LOOKS).join(" | "), show: "exactly what is seen", text: "words on screen, or none", motion: "what moves and how, or still", move: "the designed animation by a short name, the same name each time it is used, or none for a plain cut, fade or hold", sound: "the effect and the moment it lands, or none", music: "what the music does, or none", out: "how it leaves: cut, fade, becomes the next shape", why: "the reason for this beat" };
const NONE = /^(none|still)\.?$/i, VAGUE = /\b(something|some b-?roll|relevant|appropriate|nice|cool|engaging|dynamic|various|etc|tbd|tbc|todo|as needed)\b/i;
// a few moments may be special: `big` says why the story needs it
const BIG = "only on the few standout moments: why the story needs it here", plain = (b) => !b.move || NONE.test(b.move);
const count = (s) => String(s ?? "").split(/\s+/).filter(Boolean).length;
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

// How much of each thing: 0 too little, 1 just right (the default), 2 too much. Theirs for every video, then for this one.
export const LEVELS = ["little", "right", "lot"], AMOUNT = ["a little on purpose", "just right", "a lot on purpose"];
export const BALANCE = RULES.balance;
export function amounts(...asked) {
  const out = {};
  for (const a of asked.filter(Boolean)) for (const [part, level] of Object.entries(typeof a === "string" ? { all: a } : a)) {
    assert(LEVELS.includes(level) && (part === "all" || Object.hasOwn(BALANCE.parts, part)), `amount is ${LEVELS.join(", ")}, for all or one of ${Object.keys(BALANCE.parts).join(", ")}`);
    if (part === "all") for (const k of Object.keys(BALANCE.parts)) out[k] = level;
    else out[part] = level;
  }
  return out;
}
const level = (style, part) => Math.max(0, LEVELS.indexOf(amounts("right", style.amount)[part]));
// what the middle looks like: for this genre, then thing by thing
export function balance(category, style = {}) {
  const [is, ...of] = BALANCE.styles[category] ?? [], three = (x) => `${x[1]} (too little: ${x[0]}; too much: ${x[2]})`;
  return [
    "Just right: keep everything that makes the style that style, do each a little less often, and keep it quick. Big picture first: how often, how quick.",
    `Opening: ${BALANCE.opening}`,
    is && `What makes ${category} work: ${is}. Just right: ${three(of)}.`,
    ...Object.entries(BALANCE.parts).map(([k, x]) => { const n = level(style, k); return n === 1 ? `- ${k}: ${three(x)}.` : `- ${k}: they want ${AMOUNT[n]}. Just right is ${x[1]}. Go ${n ? "well past" : "well under"} that, but stop before ${n ? "it hides the point" : "the style is gone"}.`; }),
  ].filter(Boolean).join("\n");
}

// everyone's limits, then the category's, then this person's own
export function limits(category, style = {}) {
  assert(Object.hasOwn(RULES.styles, category), `category is one of ${Object.keys(RULES.styles).join(", ")}`);
  const { do: a, never: b, ...all } = RULES.all, { do: c, never: d, ...kind } = RULES.styles[category];
  // somebody who asks for a lot gets the room for it
  for (const [part, key] of [["cuts", "pace"], ["sounds", "sfx"]]) if (level(style, part) === 2) kind[key] = key === "pace" ? [kind.pace[0], kind.pace[1] * 1.5] : kind.sfx * 1.5;
  return { ...all, ...kind, ...style.limits, do: [...a, ...c], never: [...b, ...d], rules: style.rules ?? [] };
}
export function brief(category, style) {
  const l = limits(category, style);
  return [
    `Guardrails for ${category}${l.untested ? " (not yet tested against a studied video)" : ""}: ${l.pace.join(" to ")} cuts a minute as a rule (calmer is fine), no picture over ${l.hold}s (${l.hold * 2}s to camera), at most ${l.sfx} effects a minute and ${l.text_words} words on screen at once, the hook lands by ${l.hook_by}s, music ${l.music_below_voice} dB or more under the voice.`,
    `Do: ${l.do.join("; ")}.`, `Never: ${l.never.join("; ")}.`,
    balance(category, style),
    l.rules.length ? `Theirs, and these win: ${l.rules.join(" ")}` : "",
    `Every beat: start, end, ${Object.entries(FIELDS).map(([k, v]) => `${k} (${v})`).join(", ")}. And big (${BIG}).`,
  ].filter(Boolean).join("\n");
}

export function problems(p, style = {}) {
  const l = limits(p.category, style), out = [], end = p.beats?.at(-1)?.end;
  if (!p.beats?.length) return ["no beats"];
  if (!p.goal?.trim()) out.push("goal: say what the viewer should think or do at the end");
  if (!p.sections?.length) out.push("sections: name the big parts first, each with start, end and its job");
  p.sections?.forEach((s, i, all) => {
    if (!s.name || !s.job) out.push(`section ${i + 1} needs a name and a job`);
    if (Math.abs(s.start - (all[i - 1]?.end ?? 0)) > 0.05) out.push(`section "${s.name}" starts at ${s.start}s, but the one before ends at ${all[i - 1]?.end ?? 0}s`);
  });
  if (p.sections?.length && Math.abs(p.sections.at(-1).end - end) > 0.05) out.push(`the sections end at ${p.sections.at(-1).end}s and the beats at ${end}s`);
  let effects = 0, changes = 0;
  p.beats.forEach((b, i, all) => {
    const at = `${clock(b.start)} beat ${i + 1}`, long = b.end - b.start;
    if (!(long > 0)) return out.push(`${at}: ends before it starts`);
    if (Math.abs(b.start - (all[i - 1]?.end ?? 0)) > 0.05) out.push(`${at}: starts at ${b.start}s, but the one before ends at ${all[i - 1]?.end ?? 0}s`);
    for (const k of Object.keys(FIELDS)) if (!String(b[k] ?? "").trim()) out.push(`${at}: ${k} is empty. ${FIELDS[k]}`);
    if (!LOOKS[b.picture]) out.push(`${at}: picture is one of ${Object.keys(LOOKS).join(", ")}`);
    for (const k of ["show", "motion", "sound", "why", "big"]) if (VAGUE.test(b[k] ?? "")) out.push(`${at}: "${b[k]}" is too vague to build. Say exactly what`);
    if (!NONE.test(b.text ?? "none")) {
      const n = count(b.text);
      if (n > l.text_words) out.push(`${at}: ${n} words on screen, at most ${l.text_words}`);
      if (long < 0.8 + n * 0.25) out.push(`${at}: "${b.text}" needs ${(0.8 + n * 0.25).toFixed(1)}s to read and gets ${long.toFixed(1)}s`);
      const bare = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").trim();
      if (n > 3 && bare(b.text) === bare(b.say)) out.push(`${at}: the text repeats the whole spoken line`);
    }
    const most = b.picture === "face" || b.big ? l.hold * 2 : l.hold;
    if (long > most) out.push(`${at}: one picture for ${long.toFixed(1)}s, at most ${most}s. Split it, or change what is seen`);
    if (!NONE.test(b.sound ?? "none")) effects++;
    if (i && b.start > 0) changes++;
  });
  const minutes = end / 60;
  if (effects > Math.max(2, l.sfx * minutes)) out.push(`${effects} beats with an effect in ${clock(end)}, at most ${Math.max(2, Math.floor(l.sfx * minutes))}`);
  if (minutes >= 0.5 && changes / minutes > l.pace[1]) out.push(`${(changes / minutes).toFixed(0)} changes of picture a minute: ${p.category} stays under ${l.pace[1]}`);
  if (p.beats[0].end > l.hook_by && p.beats[0].picture !== "face") out.push(`the first picture stays ${p.beats[0].end}s: the hook has to land by ${l.hook_by}s`);
  return out;
}

// special things are only special when they are rare: what stands out, what repeats, and how much room there is around it.
// A principle to judge by, never a limit: a repeat can be exactly right.
const same = (b) => b.move.trim().toLowerCase();
export function taste(p, style = {}) {
  const moves = {}, out = [], all = p.beats, calm = all.filter(plain).reduce((n, b) => n + b.end - b.start, 0);
  for (const b of all) if (!plain(b)) (moves[same(b)] ??= []).push(clock(b.start));
  const big = all.filter((b) => b.big), tight = all.filter((b, i) => b.big && [all[i - 1], all[i + 1]].some((x) => x && !plain(x)));
  out.push(big.length ? `Standout moments: ${big.map((b) => `${clock(b.start)} ${plain(b) ? "a plain hold" : b.move}, because ${b.big}`).join("; ")}.` : "Standout moments: none named.");
  for (const [m, at] of Object.entries(moves).sort((a, b) => b[1].length - a[1].length)) if (at.length > 1) out.push(`Repeated: "${m}" ${at.length} times, at ${at.join(", ")}.`);
  if (tight.length) out.push(`No calm next to: ${tight.map((b) => `${clock(b.start)} ${b.move}`).join(", ")}.`);
  // the big picture: how often, against the middle for this kind of video
  const minutes = all.at(-1).end / 60, l = p.category && minutes >= 0.33 && limits(p.category, { ...style, amount: undefined });
  if (l) {
    const [low, high] = l.pace, [few, many] = BALANCE.zooms_per_min, heard = (b) => !NONE.test(b.sound ?? "none"), zoom = (b) => /\b(zoom|punch|push|jump)(s|es|ed|ing)?\b/i.test(`${b.motion} ${b.move}`);
    for (const [part, n, a, z] of [["cuts", all.length - 1, low + (high - low) / 4, low + (high - low) * 0.8], ["zooms", all.filter(zoom).length, few, many], ["sounds", all.filter(heard).length, l.sfx / 4, l.sfx * 0.8]]) {
      const rate = n / minutes, is = rate < a ? 0 : rate > z ? 2 : 1, want = level(style, part);
      out.push(`${part[0].toUpperCase()}${part.slice(1)}: ${Math.round(rate)} a minute, ${["on the low side", "in the middle", "on the high side"][is]} (middle is about ${Math.round(a)} to ${Math.round(z)})${want === 1 ? "" : `; they asked for ${LEVELS[want] === "lot" ? "a lot" : "a little"}`}.`);
    }
  }
  // the opening is usually the quickest part: said, never refused
  const end = all.at(-1).end, open = Math.min(20, end / 4), rate = (from, until) => all.filter((b) => b.start > from - 0.01 && b.start > 0 && b.start < until - 0.01).length / (until - from);
  if (end >= 30 && rate(0, open) <= rate(open, end)) out.push("The opening is no quicker than the rest. Fast is usual there: speed it up, or say why it is calm.");
  return [...out, `Calm for ${Math.round((100 * calm) / all.at(-1).end)}% of the time.`];
}

// the same limits, on the edit itself: a plan can be kept to and still drift
export function drift(p, c, seconds, style = {}) {
  const l = limits(p.category, style), out = [], planned = (...k) => p.beats.filter((b) => k.includes(b.picture)).length;
  const most = Math.max(2, Math.floor((l.sfx * seconds) / 60));
  if ((c.sfx?.length ?? 0) > most) out.push(`${c.sfx.length} sound effects, at most ${most} for this length`);
  for (const t of c.text ?? []) if (count(t.text) > l.text_words) out.push(`"${t.text}" is ${count(t.text)} words, at most ${l.text_words}`);
  for (const kind of new Set(c.graphics?.map((g) => g.kind))) {
    const n = c.graphics.filter((g) => g.kind === kind).length;
    if (kind && n > 2) out.push(`the same "${kind}" graphic ${n} times: keep the ones the story needs`);
  }
  const drawn = c.graphics?.length ?? 0, shown = c.shots?.length ?? 0;
  if (planned("graphic", "text") && !drawn && !c.text?.length) out.push(`the plan has ${planned("graphic", "text")} graphics or text beats and the edit has none`);
  if (planned("screen", "real", "picture", "both") && !shown && !drawn) out.push(`the plan has ${planned("screen", "real", "picture", "both")} screens or b-roll and the edit has none`);
  return out;
}

const print = ({ approved, ...p }) => createHash("sha1").update(JSON.stringify(p)).digest("hex").slice(0, 12);
export const isApproved = (dir) => existsSync(join(dir, FILE)) && ((p) => p.approved?.plan === print(p))(json(join(dir, FILE)));
export function gate(dir) {
  if (isApproved(dir) || (!existsSync(join(dir, FILE)) && existsSync(join(dir, "draft.mp4")))) return; // made before plans existed
  throw new Error(existsSync(join(dir, FILE)) ? "The plan is not approved. Show them storyboard.html, and call plan with approve once they say yes." : "Plan first: read guide \"storyboard\", then save the whole video with plan. Nothing is edited until they have said yes to it.");
}

export function save(dir, p, style) {
  const found = problems(p, style), { approved, ...plan } = p;
  if (found.length) return `NOT SAVED, ${found.length} to fix:\n${found.slice(0, 25).join("\n")}${found.length > 25 ? `\nand ${found.length - 25} more` : ""}`;
  writeFileSync(join(dir, FILE), JSON.stringify(plan, null, 1));
  writeFileSync(join(dir, BOARD), board(plan, style));
  return `${outline(plan)}\n${taste(plan, style).join("\n")}\nThe middle is the aim unless they asked for more or less. It is a guide, not a rule: a repeat that means something is fine, one that is only habit is worth taking out. Never strip out what makes the style that style.\nSaved plan.json, and ${join(dir, BOARD)} for them to open. Show them the macro plan above and that file. Wait for a yes, then call plan with approve.`;
}
export function approve(dir) {
  assert(existsSync(join(dir, FILE)), "no plan yet");
  const p = json(join(dir, FILE));
  writeFileSync(join(dir, FILE), JSON.stringify({ ...p, approved: { plan: print(p), on: new Date().toISOString().slice(0, 10) } }, null, 1));
  return "Approved. Changing the plan asks for a new yes.";
}
export const outline = (p) => [`${p.title ?? "Plan"}: ${clock(p.beats.at(-1).end)}, ${p.category}${p.reference ? `, like ${p.reference}` : ""}. Goal: ${p.goal}`, ...p.sections.map((s) => `${clock(s.start)}-${clock(s.end)} ${s.name}: ${s.job} (${p.beats.filter((b) => b.start >= s.start - 0.05 && b.start < s.end - 0.05).length} beats)`)].join("\n");

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const hex = (c, or) => (/^#[\da-f]{6}$/i.test(c ?? "") ? c : or);
// a plain drawing of each beat: enough to see the rhythm and spot what is missing
export function sketch(b, k, tall) {
  const [w, h] = tall ? [180, 320] : [320, 180], x = w / 2, y = h / 2, line = `fill="none" stroke="${k.muted}" stroke-width="2"`;
  const art = {
    face: `<circle cx="${x}" cy="${y - 18}" r="26" fill="${k.muted}"/><path d="M${x - 55} ${h}q0-62 55-62t55 62z" fill="${k.muted}"/>`,
    screen: `<rect x="${w * 0.1}" y="${h * 0.12}" width="${w * 0.8}" height="${h * 0.66}" rx="6" ${line}/><path d="M${w * 0.1} ${h * 0.24}h${w * 0.8}" ${line}/>`,
    real: `<rect x="12" y="12" width="${w - 24}" height="${h - 24}" ${line}/><path d="M12 ${h - 40}l${w * 0.3}-50 ${w * 0.2} 30 ${w * 0.18}-22 ${w * 0.25} 42" ${line}/>`,
    picture: `<rect x="${w * 0.18}" y="${h * 0.12}" width="${w * 0.64}" height="${h * 0.62}" fill="${k.card}" stroke="${k.muted}"/>`,
    graphic: `<rect x="${w * 0.12}" y="${h * 0.3}" width="${w * 0.22}" height="${h * 0.24}" rx="6" ${line}/><path d="M${w * 0.36} ${h * 0.42}h${w * 0.24}" stroke="${k.accent}" stroke-width="3"/><rect x="${w * 0.62}" y="${h * 0.3}" width="${w * 0.22}" height="${h * 0.24}" rx="6" ${line}/>`,
    text: "",
  };
  art.both = `${art.screen}<circle cx="${w * 0.82}" cy="${h * 0.7}" r="16" fill="${k.muted}"/>`;
  const words = NONE.test(b.text) ? "" : `<text x="${x}" y="${b.picture === "text" ? y + 7 : h - 14}" text-anchor="middle" font-size="${b.picture === "text" ? 20 : 15}" font-weight="600" fill="${k.ink}">${esc(b.text)}</text>`;
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(b.show)}"><rect width="${w}" height="${h}" fill="${k.ground}"/>${art[b.picture]}${words}</svg>`;
}
export function board(p, style = {}) {
  const c = style.colors ?? {}, k = { ground: hex(c.ground, "#101012"), card: hex(c.card, "#1c1c20"), ink: hex(c.ink, "#f2f2f4"), muted: hex(c.muted, "#8f8f98"), accent: hex(c.anchor, "#a64dff") }, end = p.beats.at(-1).end;
  const beats = (s) => p.beats.map((b, i) => [b, i + 1]).filter(([b]) => b.start >= s.start - 0.05 && b.start < s.end - 0.05);
  const row = (name, v) => (NONE.test(v) ? "" : `<dt>${name}</dt><dd>${esc(v)}</dd>`);
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(p.title ?? "Storyboard")}</title><style>
*{box-sizing:border-box}body{margin:0;padding:32px max(4vw,16px);background:${k.ground};color:${k.ink};font:15px/1.45 Geist,Inter,system-ui,sans-serif}h1{font-size:34px;line-height:1.1;margin:0 0 6px}h2{font-size:22px;margin:44px 0 2px}p{margin:0;color:${k.muted}}
.strip{display:flex;gap:3px;margin:24px 0 0}.strip a{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;background:${k.card};color:inherit;padding:10px;text-decoration:none}
.time+p{margin-top:8px}.taste{margin:16px 0 0;padding:0;list-style:none}.time{display:flex;gap:2px;margin-top:20px}.time i{height:26px;background:${k.card};border-radius:3px}.time .move{background:${k.muted}}.time .big{background:${k.accent}}article.big svg{border-color:${k.accent}}
.beats{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:26px 20px;margin-top:16px}svg{width:100%;display:block;border:1px solid ${k.card};border-radius:6px}b{display:block;margin:8px 0 4px}dl{display:grid;grid-template-columns:62px 1fr;gap:2px 8px;margin:0}dt{color:${k.muted}}dd{margin:0}</style>
<h1>${esc(p.title ?? "Storyboard")}</h1><p>${clock(end)}, ${esc(p.category)}${p.reference ? `, like ${esc(p.reference)}` : ""}. ${esc(p.goal)}</p>
<nav class="strip">${p.sections.map((s, i) => `<a href="#s${i}" style="flex:${(s.end - s.start).toFixed(2)}">${esc(s.name)}</a>`).join("")}</nav>
<div class="time" role="img" aria-label="Calm, moving and standout beats in order">${p.beats.map((b) => `<i class="${b.big ? "big" : plain(b) ? "" : "move"}" title="${clock(b.start)} ${esc(plain(b) ? "calm" : b.move)}" style="flex:${(b.end - b.start).toFixed(2)}"></i>`).join("")}</div><p>Dark is calm, grey is a designed animation, colour is a standout moment.</p>
<ul class="taste">${taste(p, style).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
${p.sections.map((s, i) => `<h2 id="s${i}">${esc(s.name)}</h2><p>${clock(s.start)} to ${clock(s.end)}. ${esc(s.job)}</p><div class="beats">${beats(s).map(([b, n]) => `<article${b.big ? ' class="big"' : ""}>${sketch(b, k, p.shape === "tall")}<b>${n}. ${clock(b.start)}, ${+(b.end - b.start).toFixed(1)}s</b><dl>${row("Say", b.say)}<dt>See</dt><dd>${esc(b.show)}</dd>${row("Text", b.text)}${row("Moves", b.motion)}${b.big ? row("Stands out", b.big) : ""}${row("Sound", b.sound)}${row("Music", b.music)}${row("Leaves", b.out)}${row("Why", b.why)}</dl></article>`).join("")}</div>`).join("")}</html>`;
}
