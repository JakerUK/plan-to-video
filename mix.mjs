// The look of one video as a mix: a genre as the base, parts borrowed from others, and the small things the person likes.
// It is kept in <video folder>/mix.json. The AI gets what several videos in the genre share, never one video to copy.
import assert from "node:assert";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { kits, sayKit } from "./kits.mjs";
import { lacking, open } from "./library.mjs";
import { amounts } from "./plan.mjs";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const house = () => process.env.PLAN_TO_VIDEO_HOME || join(homedir(), ".plan-to-video");
// each part: which tags count for it, which short notes describe it
export const PARTS = {
  opening: [["hook"], ["hook"]], pacing: [["pace"], ["pacing", "cuts"]], sound: [["sound"], ["sfx", "music", "sound"]],
  captions: [["graphics"], ["text"]], graphics: [["graphics"], ["animation", "visuals"]], transitions: [["transitions"], ["cuts"]],
};
const plain = (id) => id.split("/").at(-1).replace(/\.md$/, "").replaceAll("-", " ");

function load(home) {
  const dir = join(ROOT, "references", "library"), notes = join(home, "library");
  const videos = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".json")).map((f) => json(join(dir, f)));
  const mine = existsSync(notes) ? readdirSync(notes).filter((f) => f.endsWith(".md")).map((f) => ({ id: `mine/${f.slice(0, -3)}`, text: readFileSync(join(notes, f), "utf8") })) : [];
  // a style with its own templates is built with them, not described
  const own = kits(home).map((k) => ({ id: `mine/${k.id}`, kit: k, text: `# ${k.name}\n${sayKit(k)} Parts: ${k.parts.join(", ")}.\nIt has its own working templates: call in_style with id "${k.id}" and build with them. That replaces the cut, edit and render tools.` }));
  return { videos, mine: [...own, ...mine] };
}
const inside = (videos, id) => videos.filter((e) => (id === e.category && open(e.style)) || id === `${e.category}/${e.style}`);

// what a picker shows: the few big genres, each with its named styles, then the person's own notes
export function genres(home = house()) {
  const { videos, mine } = load(home);
  const one = (id) => { const all = inside(videos, id); return { id, name: plain(id), videos: all.length, examples: all.slice(0, 3).map((e) => ({ title: e.title, creator: e.creator, url: e.url })) }; };
  return [
    ...[...new Set(videos.map((e) => e.category))].sort().map((c) => ({ ...one(c), styles: [...new Set(videos.filter((e) => e.category === c).map((e) => e.style).filter(Boolean))].sort().map((s) => one(`${c}/${s}`)) })),
    ...mine.map((n) => ({ id: n.id, name: n.text.match(/^# (.+)/m)?.[1].trim() ?? plain(n.id), mine: true, ...(n.kit && Object.fromEntries(["about", "genre", "category", "parts", "needs", "shape", "preview", "poster"].map((k) => [k, n.kit[k]]))) })),
  ];
}

export function checkMix(mix, home = house()) {
  const { videos, mine } = load(home), text = (v, most) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, most);
  const known = (id) => inside(videos, id).length > 0 || mine.some((n) => n.id === id);
  const need = (id, also) => (assert(known(id) || also, `no genre or style called ${id}. Genres: ${[...new Set(videos.map((e) => e.category))].sort().join(", ")}`), id);
  return {
    base: need(mix.base),
    borrow: (mix.borrow ?? []).map(({ part, from }) => (assert(Object.hasOwn(PARTS, part), `part is one of ${Object.keys(PARTS).join(", ")}`), { part, from: need(from) })),
    likes: (mix.likes ?? []).slice(0, 12).map(({ from, note }) => { assert(text(note, 200), "say what they like about it"); return { ...(from ? { from: need(from, videos.some((e) => e.url === from)) } : {}), note: text(note, 200) }; }),
    ...(mix.amount && { amount: amounts(mix.amount) }),
  };
}
export const saveMix = (dir, mix, home) => { const ok = checkMix({ amount: readMix(dir)?.amount, ...mix }, home); writeFileSync(join(dir, "mix.json"), JSON.stringify(ok, null, 1)); return ok; };
export const readMix = (dir) => (existsSync(join(dir, "mix.json")) ? json(join(dir, "mix.json")) : null);
export const sayMix = (m) => [`${plain(m.base)} as the base`, ...m.borrow.map((b) => `${b.part} from ${plain(b.from)}`), ...(m.likes.length ? [`${m.likes.length} liked detail${m.likes.length > 1 ? "s" : ""}`] : [])].join(", ");

// how a genre does one part: what several of its videos share, then how two or three of them put it
function habit(videos, id, part, voices) {
  const all = inside(videos, id), [groups, keys] = PARTS[part], seen = {};
  for (const e of all) for (const t of new Set(groups.flatMap((g) => e.tags[g] ?? []))) if (t !== "not-studied") seen[t] = (seen[t] ?? 0) + 1;
  const shared = part === "captions" ? [] : Object.entries(seen).filter(([, n]) => n > 1 && n >= all.length / 3).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t, n]) => `${t.replaceAll("-", " ")} (${n} of ${all.length})`);
  const cuts = part === "pacing" ? all.map((e) => e.measured?.changes_per_min).filter(Boolean).sort((a, b) => a - b) : [];
  // studied and proven videos speak first; a sound nobody has listened to is not described
  const lines = all.map((e) => ({ e, say: keys.filter((k) => e.craft?.[k] || (e.notes[k] && !(k === "sound" && e.tags.sound?.includes("not-studied")))).slice(0, 2).map((k) => e.craft?.[k] ?? e.notes[k]).join(" ") }))
    .filter((x) => x.say && !/^(not studied|none)/i.test(x.say)).sort((a, b) => !a.e.craft - !b.e.craft || lacking(a.e).length - lacking(b.e).length).slice(0, voices);
  return [`${part}: ${shared.length ? `shared by many: ${shared.join(", ")}.` : "no clear shared habit yet."}${cuts.length ? ` ${cuts.length > 1 ? `${cuts[0]} to ${cuts.at(-1)}` : cuts[0]} cuts a minute in the ${cuts.length} measured.` : ""}`, ...lines.map((x) => `  - ${x.say.length > 220 ? `${x.say.slice(0, 219).replace(/\s+\S*$/, "")}…` : x.say}`)].join("\n");
}

export function direction(mix, home = house()) {
  const { videos, mine } = load(home), own = (id) => mine.find((n) => n.id === id)?.text.trim().slice(0, 1500);
  const taken = new Set(mix.borrow.map((b) => b.part));
  return [
    `Style for this video: ${sayMix(mix)}.`,
    "Work from what the genre's videos have in common, in this person's own look. Never rebuild one video, shot for shot or its wording. Their own rules win.",
    own(mix.base) ? `Base, from their notes:\n${own(mix.base)}` : `Base, ${plain(mix.base)} (${inside(videos, mix.base).length} videos):\n${Object.keys(PARTS).filter((p) => !taken.has(p)).map((p) => habit(videos, mix.base, p, 2)).join("\n")}`,
    ...mix.borrow.map((b) => (own(b.from) ? `Borrow only the ${b.part} from their note:\n${own(b.from)}` : `Borrow only the ${b.part} from ${plain(b.from)}:\n${habit(videos, b.from, b.part, 3)}`)),
    ...(mix.likes.length ? [`They like, so make sure these show:\n${mix.likes.map((l) => { const e = videos.find((v) => v.url === l.from); return `- ${l.note}${l.from ? ` (seen in ${e ? e.title : plain(l.from)})` : ""}`; }).join("\n")}`] : []),
  ].join("\n");
}
