// What this person likes, learned a little at a time: a weight from -1 to 1 for every effect, sound, song, style and note,
// kept apart for each kind of video, in <home>/weights.json. Borrowed from how a neural network learns:
//   small steps    each comment moves a weight part of the way, so one bad day cannot wipe out a good effect
//   shared lessons what they say about documentaries counts a little everywhere else too
//   shared credit  a word about the whole video moves everything in it, but only slightly
//   trying things  mostly favourites, with something new now and then, so videos do not all look the same
// No model is trained and nothing leaves their computer.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const STEP = 0.3, WHOLE = 0.1, OUT = -0.5; // OUT: about three times disliked and never liked. It stops being offered
const file = (home) => join(home, "weights.json"), r2 = (x) => Math.round(x * 100) / 100;
export const weights = (home) => (existsSync(file(home)) ? JSON.parse(readFileSync(file(home), "utf8")) : {});
export const weight = (all, key, kind) => Math.max(-1, Math.min(1, (all[kind]?.[key] ?? 0) + (all.any?.[key] ?? 0)));

// keys they spoke about, and the rest of the video if they judged the whole of it
export function learn(home, { liked = [], disliked = [], rest = [], good, kind }) {
  const all = weights(home), named = new Set([...liked, ...disliked]);
  const move = (key, yes, step) => {
    for (const [k, by] of kind ? [[kind, step], ["any", step / 2]] : [["any", step]]) (all[k] ??= {})[key] = r2((all[k][key] ?? 0) + by * ((yes ? 1 : -1) - (all[k][key] ?? 0)));
  };
  for (const key of new Set(liked)) move(key, true, STEP);
  for (const key of new Set(disliked)) move(key, false, STEP);
  if (good !== undefined) for (const key of new Set(rest)) if (!named.has(key)) move(key, good, WHOLE);
  mkdirSync(home, { recursive: true });
  writeFileSync(file(home), JSON.stringify(all, null, 1));
  return all;
}

// swoosh-01 to swoosh-20 are one sound to a listener, so they share a weight
export const soundKey = (name) => `sound:${name.replace(/-\d+[a-z]?$/, "")}`;

// The order to offer things in. `fit` is how well each answers what was asked; `past` how often they have used it.
// Every fourth place goes to something they have never used or judged.
export function rank(list, { key, fit = () => 0, past = () => 0 }, all, kind) {
  const scored = list.map((x) => ({ x, w: weight(all, key(x), kind), n: past(x) })).map((s) => ({ ...s, order: s.w - 0.15 * Math.log2(1 + s.n) + fit(s.x) })).sort((a, b) => b.order - a.order);
  const ok = scored.filter((s) => s.w > OUT), from = ok.length ? ok : scored, out = [];
  while (from.length) {
    const fresh = out.length % 4 === 3 ? from.findIndex((s) => !s.n && !s.w) : 0;
    out.push(from.splice(Math.max(0, fresh), 1)[0]);
  }
  return out.map(({ x, w }) => ({ ...x, weight: w }));
}

const plain = (key) => key.replace(/^(\w+):/, "$1 ").replace(/^note shared\/|^note yours\//, "note ");
// the strongest likes and dislikes, for the AI to plan from and for them to read
export function sayTaste(home, kind, most = 6) {
  const all = weights(home), keys = [...new Set([...Object.keys(all.any ?? {}), ...Object.keys(all[kind] ?? {})])];
  const list = keys.map((k) => [k, weight(all, k, kind)]).filter(([, w]) => Math.abs(w) >= 0.1).sort((a, b) => b[1] - a[1]);
  const show = (l) => l.slice(0, most).map(([k, w]) => `${plain(k)} (${w > 0 ? "+" : ""}${r2(w)})`).join(", ");
  const up = list.filter(([, w]) => w > 0), down = list.filter(([, w]) => w < 0).reverse();
  return [up.length && `They like${kind ? ` in ${kind} videos` : ""}: ${show(up)}.`, down.length && `Less of: ${show(down)}.`].filter(Boolean).join(" ");
}
