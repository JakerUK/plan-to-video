// The knowledge library: short notes, searched by keyword so only the relevant ones reach the model.
// A note may say `types:` (kinds of video), `source:` (a link) and `status: trial`: new advice stays on trial until it
// has been in enough videos that passed. See library/README.md.
// Shared: every style in references/library, library/*.md, docs/*.md and the script guide, split at their headings.
// Private: <home>/library/*.md, and the styles with their own templates (kits.mjs).
// ponytail: keyword scoring over a few hundred notes; embeddings if search starts missing things
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { kits, sayKit } from "./kits.mjs";
import { rank, weight, weights } from "./taste.mjs";

const STOP = new Set("a an and the to of in on for is it my me i how do does with what make video".split(" "));
const tokens = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ing|es|s)$/, ""));

function notes(root, home) {
  const folders = [[join(root, "library"), "shared"], [join(root, "docs"), "shared"], [join(home, "library"), "yours"]];
  const files = folders.flatMap(([dir, from]) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => [join(dir, f), from, f]) : []));
  const script = join(root, ".claude", "skills", "write-script", "SKILL.md");
  if (existsSync(script)) files.push([script, "shared", "write-script.md"]);
  const own = kits(home).map((k) => ({ id: `yours/${k.id}`, title: k.name, tags: `${k.genre} ${k.category} ${k.parts.join(" ")}`, text: `${sayKit(k)} It has real templates: build it with in_style, id "${k.id}".`, from: `yours: a style they can build in` }));
  return [...own, ...files.filter(([, , name]) => name !== "README.md").flatMap(([file, from, name]) =>
    readFileSync(file, "utf8").replace(/^---[\s\S]*?\n---\r?\n/, "").split(/^(?=##? )/m).flatMap((part) => {
      const [head, ...rest] = part.split(/\r?\n/);
      const META = /^(tags|types|source|status):\s*/;
      const meta = Object.fromEntries(rest.filter((l) => META.test(l)).map((l) => [l.match(META)[1], l.replace(META, "").trim()]));
      const tags = `${meta.tags ?? ""} ${meta.types ?? ""}`;
      const text = rest.filter((l) => !META.test(l)).join("\n").trim();
      return text.length > 40 ? [{ id: `${from}/${name}#${head.replace(/^#+ /, "")}`, title: head.replace(/^#+ /, ""), tags: `${tags} ${name.slice(0, -3)}`, text, source: meta.source, trial: meta.status === "trial", from: `${from}: ${name}` }] : [];
    }))];
}

// A style from references/library counts as proven only with all four. Views alone prove nothing.
//   reach 3x its channel's usual, or `picked` (a link to an editing award or a respected editor's praise)
//   pace measured and sound listened to; `why`, two or more [seconds, reason]; `approved`, the date a person
//   said yes, or `trusted`, the date fill.mjs double checked it against the taste a person taught it
export function lacking(e) {
  const out = [];
  if (!(e.reach?.views >= 3 * e.reach?.usual) && !e.picked) out.push("outside proof");
  if (e.measured?.changes_per_min == null) out.push("pace not measured");
  if (!e.notes?.sound || /^not studied/i.test(e.notes.sound) || e.tags?.sound?.includes("not-studied")) out.push("sound not studied");
  if (!(e.why?.length >= 2)) out.push("no timed reasons");
  if (!e.approved && !e.trusted) out.push("nobody has approved it");
  return out;
}

// Looks a person wants only when they name them: never offered by kind, mood or length. Their single effects stay open to all.
const HELD = JSON.parse(readFileSync(new URL("references/styles.json", import.meta.url), "utf8")).only_when_asked.split(" ");
export const open = (look, asked = "") => !HELD.includes(look) || asked.toLowerCase().replace(/[^a-z0-9]+/g, "-").includes(look);

const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
export function styles(root) {
  const dir = join(root, "references", "library"), groups = JSON.parse(readFileSync(join(root, "references", "tags.json"), "utf8"));
  return readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".json")).map((f) => {
    const e = JSON.parse(readFileSync(join(dir, f), "utf8")), n = e.notes, missing = lacking(e);
    const own = [e.category, e.style, ...Object.values(e.tags).flat()];
    const also = Object.values(groups).flatMap((g) => Object.entries(g)).filter(([t]) => own.includes(t)).flatMap(([, words]) => words);
    const text = [
      missing.length ? `NOT PROVEN YET (${missing.join(", ")}): tell the person before leaning on it.` : `Proven. ${e.why.map(([t, r]) => `${clock(t)} ${r}`).join("; ")}`,
      n.summary, ...(e.craft ? Object.entries(e.craft).map(([k, v]) => `${k}: ${v}`) : [`Opening: ${n.hook}`, `Pace: ${n.pacing}`, `Pictures: ${n.visuals}`, ...(missing.includes("sound not studied") ? [] : [`Sound: ${n.sound}`])]),
      ...(e.effects ? [`Effects to build:\n${e.effects.map((x) => `- ${clock(x.at)} ${x.name}: ${x.looks} Build: ${x.build} Sound: ${x.sound}`).join("\n")}`] : []),
      ...(e.story ? [`Script: ${e.story.map(([t, job]) => `${clock(t)} ${job}`).join("; ")}`] : []),
      ...(e.studied?.parts?.length > 1 ? [`Cuts a minute: ${e.studied.parts.filter((p) => p.cuts_a_minute != null).map((p) => `${p.kind} ${p.cuts_a_minute}`).join(", ")}`] : []),
      `Borrow: ${e.borrow.join("; ")}`, `Avoid: ${e.avoid.join("; ")}`,
      ...(e.replayed ? [`Most replayed near ${e.replayed.at.map(clock).join(", ")}: look there first`] : []),
    ].join("\n");
    return { id: `style/${f.replaceAll("\\", "/")}`, title: `${e.title} (${e.creator})`, tags: [...own, ...also].join(" "), text, words: [...Object.values(n), ...e.borrow].join(" "), source: e.url, from: `style: ${e.tags.length[0]}, ${e.category}${e.style ? `, ${e.style}` : ""}`, category: e.category, look: e.style, length: e.tags.length[0], proven: !missing.length, style: true, effects: e.effects ?? [] };
  });
}

// Their own notes come first when they fit, then a craft note that answers the whole question, then styles, proven ones first. Give a category or length to browse.
export function search(query, root, home, { limit = 4, chars = 3600, category, length, look } = {}) {
  const wanted = [...new Set(tokens(query))];
  const taste = weights(home);
  const every = styles(root), library = every.filter((s) => open(s.look, `${query} ${look}`)), known = new Set(every.map((s) => s.source).filter(Boolean));
  const browse = category || length || look;
  const all = browse ? library.filter((s) => (!category || s.category === category) && (!length || s.length === length) && (!look || s.look === look)) : [...library, ...notes(root, home).filter((n) => n.from.startsWith("yours") || !known.has(n.source))];
  const found = all
    .map((n) => {
      const title = tokens(n.title), tags = tokens(n.tags), body = new Set(tokens(n.words ?? n.text));
      const score = wanted.reduce((s, w) => s + (title.includes(w) ? 4 : 0) + (tags.includes(w) ? 4 : 0) + (body.has(w) ? 1 : 0), 0);
      // what they like moves a note a little, never enough to beat relevance
      const liked = weight(taste, n.id.startsWith("yours/") ? `style:${n.id.slice(6)}` : `note:${n.id}`, category) + (n.look ? weight(taste, `style:${n.look}`, category) : 0);
      const trial = n.trial && liked < 0.25; // three good videos earn trust, for this person
      const exact = !n.style && wanted.length > 0 && wanted.every((w) => title.includes(w) || tags.includes(w));
      return { ...n, score, trial, exact, order: score + 2 * Math.max(-1, Math.min(1, liked)) - (trial ? 1 : 0) + (n.proven ? 3 : 0) };
    })
    .filter((n) => browse || n.score > 1);
  const best = Math.max(0, ...found.map((n) => n.score));
  const mine = (n) => n.from.startsWith("yours") && n.score >= best / 2;
  let room = browse ? limit : limit - 1; // leave space for a craft note beside the styles
  return found
    .sort((a, b) => mine(b) - mine(a) || b.exact - a.exact || b.order - a.order)
    .filter((n) => !n.style || room-- > 0)
    .slice(0, limit)
    .map((n) => ({ ...n, text: n.text.length > chars ? `${n.text.slice(0, chars)} …` : n.text }));
}

// Single effects, one layer up: what a moment has to do, then the different ways good videos do it: what this person likes
// and has not worn out first, with something new now and then (taste.mjs).
const USED = (home) => join(home, "effects.json");
const counts = (home) => (existsSync(USED(home)) ? JSON.parse(readFileSync(USED(home), "utf8")) : {});
const every = (root) => styles(root).flatMap((s) => s.effects.map((e) => ({ ...e, url: /youtu/.test(s.source) ? `${s.source}&t=${e.at}` : `${s.source} at ${clock(e.at)}`, video: s.title })));
export const GROUPS = (root) => JSON.parse(readFileSync(join(root, "references", "effects.json"), "utf8")).groups;
export function effects(ids, root, home, like = "", kind, most = 8) {
  const groups = GROUPS(root), past = counts(home), wanted = new Set(tokens(like));
  const near = (e) => new Set(tokens(`${e.name} ${e.does} ${e.looks}`).filter((w) => wanted.has(w))).size;
  const all = every(root).map((e) => ({ ...e, past: past[e.name] ?? 0, near: near(e) }));
  const order = (list) => rank(list, { key: (e) => `effect:${e.name}`, past: (e) => e.past, fit: (e) => 0.1 * Math.min(3, e.near) }, weights(home), kind);
  return ids.filter((id) => groups[id]).map((id) => ({ id, ...groups[id], list: order(all.filter((e) => e.groups.includes(id))).slice(0, most) }));
}
export const effectNames = (root) => every(root).map((e) => e.name);
// the library effects named in a plan
export const named = (moves, root) => { const names = new Set(effectNames(root)); return [...new Set(moves.map((m) => String(m).trim().toLowerCase()))].filter((m) => names.has(m)); };
// counted once they have said yes to it
export function spent(moves, root, home) {
  const past = counts(home), now = named(moves, root);
  for (const m of now) past[m] = (past[m] ?? 0) + 1;
  if (now.length) writeFileSync(USED(home), JSON.stringify(past, null, 1));
}
