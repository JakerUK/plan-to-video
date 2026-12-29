// Fills the library by itself. It runs each night on GitHub, and needs GEMINI_API_KEY.
//   node fill.mjs find      collect award-winning videos that are on YouTube into references/queue.json
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const at = (p) => new URL(p, import.meta.url);
const read = (p, or) => (existsSync(at(p)) ? JSON.parse(readFileSync(at(p), "utf8")) : or);
const write = (p, v) => writeFileSync(at(p), JSON.stringify(v, null, 1) + "\n");
const QUEUE = "references/queue.json", WEBBY = "https://winners.webbyawards.com";
export const videoId = (s) => String(s).match(/(?:youtube\.com\/(?:watch\?(?:[^"'\s]*&(?:amp;)?)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/)?.[1];

// Awards given for the making of a video, or for the video itself. Never views.
const AWARDS = [
  "creators/creator-excellence/best-editing", "creators/creator-excellence/best-longform-video", "creators/creator-excellence/best-shortform-video",
  "video-film/performance-craft/best-editing", "video-film/general-video-film/how-to-explainer-diy", "video-film/general-video-film/animation",
  "video-film/branded-entertainment/animation-branded", "video-film/series-channels/animation-series-channels", "video-film/general-video-film/documentary-shortform",
  "video-film/general-video-film/science-education", "podcasts/features/best-video-series", "social/social-video-short-form/how-to-explainer-diy",
  "advertising-media-pr/craft/best-video-editing", "advertising-media-pr/craft/best-use-of-animation-or-motion-graphics",
];
const page = async (url) => {
  const r = await fetch(url, { headers: { "user-agent": "plan-to-video library (reads award lists)" }, signal: AbortSignal.timeout(20000) }).catch((e) => ({ ok: false, status: e.message }));
  await new Promise((r) => setTimeout(r, 400));
  if (!r.ok) console.log(`no answer from ${url}: ${r.status}`);
  return r.ok ? r.text() : "";
};
// YouTube's own public card: the real title and channel, and proof that the video is still up
const card = async (id) => { const r = await fetch(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`); return r.ok ? r.json() : null; };

async function find() {
  const queue = read(QUEUE, []), seen = new Set(queue.map((q) => q.award)), known = new Set(queue.map((q) => q.id));
  // the award site lists every entry in its sitemap, for robots like this one
  const all = [...new Set([...(await page(`${WEBBY}/sitemap.xml`)).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]))];
  for (const award of AWARDS) {
    const links = all.filter((l) => l.includes(`/${award}/`) && +(l.match(/\/(20\d\d)\//)?.[1] ?? 0) >= new Date().getFullYear() - 2);
    console.log(`${award}: ${links.length}`);
    for (const url of links.filter((l) => !seen.has(l))) {
      seen.add(url);
      const html = await page(url), id = videoId(html), info = id && !known.has(id) && (await card(id));
      console.log(` ${id ?? "not on YouTube"} ${info?.title ?? ""} ${url.split("/").at(-1)}`);
      if (!info) continue;
      known.add(id);
      const place = html.match(/(Webby Winner|People.s Voice Winner|Nominee|Honoree)/)?.[1] ?? "Listed";
      queue.push({ id, title: info.title, creator: info.author_name, award: url, place: `${place}, ${award.split("/").at(-1).replaceAll("-", " ")}, ${url.match(/\/(20\d\d)\//)[1]}` });
    }
  }
  write(QUEUE, queue);
  console.log(`${queue.length} waiting`);
}

if (process.argv[2] === "find") await find();
