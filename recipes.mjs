// From one sentence to a timed story: the structure that suits this kind of video.
//   node recipes.mjs "energetic SaaS product demo, 30 seconds, organic sounds" [--bpm 124] [--json]
// --bpm puts every beat on the music. --json prints plan fields to start plan.json from. Recipes: references/recipes.json
import { readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { timeline } from "./story.mjs";

const blocks = JSON.parse(readFileSync(new URL("references/blocks.json", import.meta.url), "utf8"));
export const recipes = JSON.parse(readFileSync(new URL("references/recipes.json", import.meta.url), "utf8"));
const tidy = (s) => ` ${s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9.]+/g, " ").replace(/\btop \d+\b/, "top 10").trim()} `;
const has = (text, list) => list.filter((w) => text.includes(` ${w} `) || text.includes(` ${w}s `));

// Longer matches count more, so "ai tool" beats "app". A sentence that names only the kind of video gets its first recipe.
export function pick(sentence) {
  const text = tidy(sentence);
  const demo = has(text, ["demo", "launch", "promo", "product"]).length;
  const scored = recipes.map((r) => ({ r, score: has(text, r.match).reduce((n, w) => n + w.length, 0) + (demo && r.category === "product-demo" ? 12 : 0) }));
  const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
  return best.score ? best.r : null;
}

// How lively, how long and which effects. Anything not said is reported as assumed, so the user can correct it once.
export function read(sentence, recipe) {
  const text = tidy(sentence), said = [];
  const choose = (name, options, otherwise) => {
    const hit = Object.entries(options).find(([, w]) => has(text, w).length);
    if (hit) said.push(name);
    return hit?.[0] ?? otherwise;
  };
  const energy = choose("energy", { low: ["low energy", "calm", "slow", "relaxed", "gentle"], high: ["energy", "energetic", "fast", "hype", "punchy", "lively", "animations"] }, "medium");
  const shape = choose("shape", { wide: ["wide", "horizontal", "landscape", "16 9"], tall: ["short", "reel", "tiktok", "vertical", "portrait", "9 16"] }, "wide");
  const sfx = choose("sfx", { "8bit": ["8bit", "8 bit", "retro", "arcade"], cartoon: ["cartoon", "funny", "silly"], organic: ["organic", "real sound", "natural"] }, "organic");
  const long = text.match(/ (\d+(?:\.\d+)?) ?(s|secs?|seconds?|m|mins?|minutes?) /);
  if (long) said.push("length");
  const seconds = long ? long[1] * (long[2][0] === "m" ? 60 : 1) : shape === "tall" ? Math.min(45, recipe.seconds[0]) : recipe.seconds[has(text, ["short", "quick", "teaser"]).length ? 0 : has(text, ["long", "in depth", "deep"]).length ? 2 : 1];
  return { energy, shape, sfx, seconds, said };
}
const LIVELY = { low: { animation: "light", bpm: 90, change: 4 }, medium: { animation: "medium", bpm: 108, change: 2.5 }, high: { animation: "heavy", bpm: 124, change: 1.5 } };

export function draft(sentence, { bpm } = {}) {
  const recipe = pick(sentence);
  if (!recipe) return null;
  const want = read(sentence, recipe), lively = LIVELY[want.energy];
  const beat = 60 / (bpm ?? lively.bpm);
  const snap = (t, unit) => +(Math.max(1, Math.round(t / (beat * unit))) * beat * unit).toFixed(3);
  // every beat of the story starts on a bar of music, or on half a bar in short films
  const unit = want.seconds < 40 ? 2 : 4, duration = snap(want.seconds, 4);
  const beats = recipe.beats.map(({ at, ...b }) => ({ ...b, start: at ? snap(Math.min((at / 100) * duration, b.role === "promise" ? 40 : Infinity), unit) : 0 }));
  return { recipe, want, change: lively.change, bpm: bpm ?? lively.bpm, plan: { format: recipe.format, shape: want.shape, style: recipe.style, animation: lively.animation, sfx: want.sfx, duration, story: { promise: "", ...(recipe.format === "demo" && { thread: "" }), beats } } };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { bpm: { type: "string" }, json: { type: "boolean" } } });
  const d = draft(positionals.join(" "), { bpm: values.bpm ? +values.bpm : undefined });
  if (!d) {
    console.log(`No recipe fits. Name the kind of video: ${recipes.map((r) => r.id).join(", ")}`);
    process.exitCode = 1;
  } else if (values.json) console.log(JSON.stringify(d.plan, null, 2));
  else {
    const { recipe: r, want, plan } = d, list = (name, a) => console.log(`\n${name}\n${a.map((x) => `- ${x}`).join("\n")}`);
    const studied = readdirSync(new URL("references/library/", import.meta.url), { recursive: true }).filter((f) => f.startsWith(r.category) && f.endsWith(".json")).length;
    console.log(`${r.id}: ${plan.duration.toFixed(1)}s, ${want.shape}, ${want.energy} energy, ${want.sfx} effects, ${plan.style}, ${plan.animation} animation, music near ${d.bpm} bpm`);
    console.log(`Assumed, so confirm with the user: ${["energy", "length", "shape", "sfx"].filter((k) => !want.said.includes(k)).join(", ") || "nothing"}`);
    console.log(`Something new on screen about every ${d.change}s, then still long enough to read.`);
    console.log("\nSTORY");
    for (const b of timeline(plan)) console.log(`- ${b.start.toFixed(1)}s ${b.role} (energy ${b.energy}, music ${b.music}): ${b.shows}`);
    list("DO", r.do);
    list("AVOID", r.avoid);
    list("ASK THE USER FOR, IF MISSING", r.needs);
    list("READY-MADE VISUALS (npx hyperframes add <name>; cautions in references/blocks.json)", blocks.filter((b) => b.genres.includes(r.category)).slice(0, 8).map((b) => `${b.name}: ${b.job}`));
    console.log(`\nEvidence: ${Array.isArray(r.based_on) ? r.based_on.join(", ") : "editing judgement, not yet checked against studied videos"}. ${studied} ${r.category} videos in the library.`);
    console.log(`Next: node refs.mjs brief "${positionals.join(" ")}" --category ${r.category}`);
  }
}
