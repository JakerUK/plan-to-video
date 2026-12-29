// The knowledge library: short notes, searched by keyword so only the relevant ones reach the model.
// A note may say `types:` (kinds of video), `source:` (a link) and `status: trial`: new advice stays on trial until it
// has been in enough videos that passed. See library/README.md.
// Shared: library/*.md, docs/*.md and the script guide, split at their headings. Private: <home>/library/*.md.
// ponytail: keyword scoring over a few hundred notes; embeddings if search starts missing things
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const STOP = new Set("a an and the to of in on for is it my me i how do does with what make video".split(" "));
const tokens = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ing|es|s)$/, ""));

function notes(root, home) {
  const folders = [[join(root, "library"), "shared"], [join(root, "docs"), "shared"], [join(home, "library"), "yours"]];
  const files = folders.flatMap(([dir, from]) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => [join(dir, f), from, f]) : []));
  const script = join(root, ".claude", "skills", "write-script", "SKILL.md");
  if (existsSync(script)) files.push([script, "shared", "write-script.md"]);
  return files.filter(([, , name]) => name !== "README.md").flatMap(([file, from, name]) =>
    readFileSync(file, "utf8").replace(/^---[\s\S]*?\n---\r?\n/, "").split(/^(?=##? )/m).flatMap((part) => {
      const [head, ...rest] = part.split(/\r?\n/);
      const META = /^(tags|types|source|status):\s*/;
      const meta = Object.fromEntries(rest.filter((l) => META.test(l)).map((l) => [l.match(META)[1], l.replace(META, "").trim()]));
      const tags = `${meta.tags ?? ""} ${meta.types ?? ""}`;
      const text = rest.filter((l) => !META.test(l)).join("\n").trim();
      return text.length > 40 ? [{ id: `${from}/${name}#${head.replace(/^#+ /, "")}`, title: head.replace(/^#+ /, ""), tags: `${tags} ${name.slice(0, -3)}`, text, source: meta.source, trial: meta.status === "trial", from: `${from}: ${name}` }] : [];
    }));
}

export function search(query, root, home, limit = 3, chars = 1500) {
  const wanted = [...new Set(tokens(query))];
  const kept = join(home, "scores.json");
  const scores = existsSync(kept) ? JSON.parse(readFileSync(kept, "utf8")) : {};
  return notes(root, home)
    .map((n) => {
      const title = tokens(n.title), tags = tokens(n.tags), body = new Set(tokens(n.text));
      const score = wanted.reduce((s, w) => s + (title.includes(w) ? 4 : 0) + (tags.includes(w) ? 4 : 0) + (body.has(w) ? 1 : 0), 0);
      // a record of helping or not moves a note a little, never enough to beat relevance
      const record = scores[n.id] ?? 0;
      const trial = n.trial && record < 3; // three good videos earn trust, for this person
      return { ...n, score, trial, order: score + Math.max(-2, Math.min(2, record / 3)) - (trial ? 1 : 0) };
    })
    .filter((n) => n.score > 1)
    .sort((a, b) => b.order - a.order)
    .slice(0, limit)
    .map((n) => ({ ...n, text: n.text.length > chars ? `${n.text.slice(0, chars)} …` : n.text }));
}
