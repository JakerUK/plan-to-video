// Animated graphics for the MCP: the model fills in a kind and some words, code does the design and the movement.
// Every look comes from the person's own style file, so the same request is on brand for anybody.
//   graphics: [{ "kind": "list", "start": 12, "end": 20, "title": "Two jobs", "items": [{ "text": "Voice to text", "at": 13 }] }]
// Times here are seconds from the start of the graphic (draft.mjs converts them). All graphics that are not in the cache
// share one HyperFrames render, then each is kept as its own file, so changing one word redoes one graphic.
import assert from "node:assert";
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const FPS = 30;
// The dots drift by exactly one dot every LOOP frames. Once a graphic has finished moving, its picture repeats, so only the
// moving part and one loop are ever drawn in the browser, however long it stays on screen.
const LOOP = 120;
const DESIGN = 1; // raise when the look below changes, so old cached graphics are not reused
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const r3 = (t) => +t.toFixed(3);

// Where things may go: clear of the captions, and in a tall video clear of the buttons apps lay over it.
export const FRAME = { wide: { w: 1920, h: 1080, x: 200, y: 90, bw: 1520, bh: 830 }, tall: { w: 1080, h: 1920, x: 90, y: 270, bw: 840, bh: 1080 } };

// The biggest type that fits the box, from the average width of a letter. Longer words get smaller, never cut off.
const size = (text, width, max, lines = 1) => {
  const longest = Math.max(...String(text).split(/\s+/).map((w) => w.length));
  return Math.floor(Math.min(max, (width * lines * (lines > 1 ? 0.86 : 1)) / (0.56 * Math.max(String(text).length, 1)), width / (0.6 * longest)));
};

const COUNT = { title: [0, 0], list: [1, 5], flow: [2, 4], bars: [2, 5], compare: [2, 2], count: [0, 0], keys: [1, 4], say: [0, 0], image: [0, 0], photo: [0, 0], callout: [1, 3], window: [0, 0] };
export const KINDS = Object.keys(COUNT).filter((k) => k !== "window");

// Says what is wrong in words the model can act on, before anything is rendered.
export function valid(g) {
  const name = `graphic "${g.title ?? g.text ?? g.kind}"`;
  assert(Object.hasOwn(COUNT, g.kind), `kind is one of ${KINDS.join(", ")}`);
  const items = g.items ?? [], [least, most] = COUNT[g.kind];
  assert(items.length >= least && items.length <= most, `${name}: ${g.kind} takes ${least === most ? least : `${least} to ${most}`} items`);
  if (["title", "say", "count"].includes(g.kind)) assert(g.kind === "count" ? Number.isFinite(g.value) : g.text, `${name}: needs ${g.kind === "count" ? "a number in value" : "text"}`);
  if (g.kind === "callout") assert(items.every((i) => Array.isArray(i.spot) && i.spot.length === 2 && i.spot.every((v) => v >= 0 && v <= 1)), `${name}: every item needs spot, [across, down] from 0 to 1, where it is in the picture`);
  if (g.kind === "photo") assert(!g.spot || (g.spot.length === 2 && g.spot.every((v) => v >= 0 && v <= 1)), `${name}: spot is [across, down] from 0 to 1, where it starts close`);
  if (["image", "photo", "callout"].includes(g.kind)) assert(g.file, `${name}: needs a file`);
  if (g.kind === "bars") assert(items.every((i) => Number.isFinite(i.value) && i.value >= 0), `${name}: every item needs a value`);
  for (const [what, text, max] of [["title", g.title, 60], ["text", g.text, g.kind === "say" ? 160 : 70], ["sub", g.sub, 90], ["becomes", g.becomes, 120], ...items.flatMap((i) => [["item", i.text, 44], ["note", i.note, 70]])])
    assert(!text || String(text).length <= max, `${name}: ${what} is over ${max} characters: say it shorter`);
  assert(items.every((i) => i.text), `${name}: every item needs text`);
  return g;
}

// the look someone chose for a piece of text. Only these reach the subtitle file and the graphic page
export function dress(x = {}) {
  const out = {};
  if (Number.isFinite(x.size) && x.size !== 100) out.size = Math.min(200, Math.max(50, x.size));
  if (/^#[\da-f]{6}$/i.test(x.colour)) out.colour = x.colour;
  if (x.font) out.font = String(x.font).replace(/[^\w .-]/g, "").slice(0, 40);
  if (["top", "middle", "bottom"].includes(x.place)) out.place = x.place;
  return out;
}

// { html, js } for one graphic. `at` is its start on the shared page; n makes ids unique.
function draw(g, n, at, S, F) {
  const tall = F === FRAME.tall, M = S.move, D = S.time, E = S.ease, js = [];
  const long = g.length;
  let settled = 0; // when the last movement ends
  const T = (t, secs = 0) => {
    const from = Math.min(Math.max(t, 0), long - 0.05);
    settled = Math.max(settled, from + secs);
    return r3(at + from);
  };
  let k = 0;
  // things fade in; a livelier style also lets them travel
  const show = (html, t, cls = "", style = "") => {
    const id = `g${n}-${k++}`;
    js.push(`tl.fromTo("#${id}",{opacity:0${M ? `,y:${36 * M}` : ""}},{opacity:1${M ? ",y:0" : ""},duration:${D},ease:"${E}"},${T(t, D)});`);
    return `<div id="${id}" class="${cls}" style="${style}">${html}</div>`;
  };
  const items = g.items ?? [];
  // items with no time of their own arrive evenly over the first part
  const when = items.map((i, m) => i.at ?? 0.35 + (m * Math.min(long * 0.6, items.length * 0.9)) / Math.max(items.length, 1));
  const head = (max = tall ? 76 : 68) => (g.title ? show(esc(g.title), 0, "head", `font-size:${size(g.title, F.bw, max, tall ? 2 : 1)}px`) : "");
  const accent = (i) => (i.accent ? `color:${S.c.anchorText}` : "");
  const number = (el, to, t, secs) => {
    const places = (String(to).split(".")[1] ?? "").length;
    js.push(`{const o={v:0};tl.to(o,{v:${to},duration:${secs},ease:"power2.out",onUpdate:()=>{document.querySelector("${el}").textContent=o.v.toLocaleString("en-GB",{minimumFractionDigits:${places},maximumFractionDigits:${places}})}},${T(t, secs)});}`);
  };

  const kinds = {
    title: () => `<div class="mid">${show(esc(g.text), 0.05, "big", `font-size:${size(g.text, F.bw, tall ? 150 : 148, g.text.length > 24 || tall ? 2 : 1)}px;${accent(g)}`)}${g.sub ? show(esc(g.sub), g.sub_at ?? 0.5, "sub") : ""}</div>`,

    list: () => `<div class="col">${head()}${items.map((i, m) => show(`<b>${esc(i.text)}</b>${i.note ? `<span>${esc(i.note)}</span>` : ""}`, when[m], `row${i.accent ? " on" : ""}`)).join("")}</div>`,

    // a line is drawn from one step to the next
    flow: () => `<div class="col">${head()}<div class="flow">${items.map((i, m) => {
      const line = m ? `<div class="line"><u id="l${n}-${m}"></u></div>` : "";
      if (m) js.push(`tl.fromTo("#l${n}-${m}",{scale${tall ? "Y" : "X"}:0},{scale${tall ? "Y" : "X"}:1,duration:.4,ease:"power2.inOut"},${T(when[m] - 0.3, 0.4)});`);
      return line + show(`<b>${esc(i.text)}</b>${i.note ? `<span>${esc(i.note)}</span>` : ""}`, when[m], `step${i.accent ? " on" : ""}`);
    }).join("")}</div></div>`,

    bars: () => {
      const most = Math.max(...items.map((i) => i.value)) || 1;
      return `<div class="col">${head()}${items.map((i, m) => {
        js.push(`tl.fromTo("#b${n}-${m}",{scaleX:0},{scaleX:1,duration:.9,ease:"power3.out"},${T(when[m], 0.9)});`);
        number(`#v${n}-${m}`, i.value, when[m], 0.9);
        return show(`<label>${esc(i.text)}</label><div class="track"><u id="b${n}-${m}" class="${i.accent ? "on" : ""}" style="width:${r3(Math.max(1, (i.value / most) * (tall ? 100 : 78)))}%"></u>${tall ? "</div>" : ""}<em>${esc(g.prefix)}<i id="v${n}-${m}">0</i>${esc(g.unit)}</em>${tall ? "" : "</div>"}`, when[m], "bar");
      }).join("")}${g.sub ? show(esc(g.sub), when.at(-1) + 0.6, "sub") : ""}</div>`;
    },

    compare: () => `<div class="col">${head()}<div class="two">${items.map((i, m) => show(`<b style="font-size:${size(i.text, tall ? 700 : 600, 84, 2)}px;${accent(i)}">${esc(i.text)}</b>${i.note ? `<span>${esc(i.note)}</span>` : ""}`, when[m], `side${i.accent ? " on" : ""}`)).join("")}</div></div>`,

    count: () => {
      number(`#c${n}`, g.value, 0.15, Math.min(1.4, long * 0.4));
      const text = `${g.prefix ?? ""}${g.value.toLocaleString("en-GB")}${g.unit ?? ""}`;
      return `<div class="mid">${show(`${esc(g.prefix)}<i id="c${n}">0</i>${esc(g.unit)}`, 0.05, "big num", `font-size:${size(text, F.bw, 260)}px;${accent(g)}`)}${g.sub ? show(esc(g.sub), g.sub_at ?? 0.6, "sub") : ""}</div>`;
    },

    // keys go down, come up, and the result appears: shows a shortcut instead of describing it
    keys: () => {
      const down = g.down ?? Math.min(0.8, long * 0.3), up = g.up ?? Math.min(down + 1.2, long * 0.7);
      js.push(`tl.to(".k${n}",{backgroundColor:"${S.c.ink}",color:"${S.c.ground}",y:8,duration:.12},${T(down)});tl.to(".k${n}",{backgroundColor:"${S.c.card}",color:"${S.c.ink}",y:0,duration:.12},${T(up, 0.12)});`);
      return `<div class="mid">${head(60)}${show(items.map((i) => `<div class="key k${n}">${esc(i.text)}</div>`).join(""), 0.1, "keys")}${g.text ? show(esc(g.text), up + 0.15, "typed") : ""}${g.sub ? show(esc(g.sub), 0.4, "sub") : ""}</div>`;
    },

    // spoken words, some struck out, then what they become
    say: () => {
      const bare = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ""), gone = new Set((g.cut ?? []).flatMap((w) => w.split(/\s+/)).map(bare));
      const swap = g.becomes ? (g.becomes_at ?? long * 0.55) : null, strike = g.cut_at ?? (swap ?? long) * 0.55;
      const words = g.text.split(/\s+/).map((w) => (gone.has(bare(w)) ? `<s class="x${n}">${esc(w)}</s>` : `<span>${esc(w)}</span>`)).join(" ");
      if (gone.size) js.push(`tl.to(".x${n}",{color:"${S.c.muted}",textDecorationColor:"${S.c.anchor}",duration:.25},${T(strike, 0.25)});`);
      let html = show(words, 0.05, "said", `font-size:${size(g.text, F.bw, 84, 3)}px`);
      if (swap !== null) {
        js.push(`{const o={n:0},s=${JSON.stringify(g.becomes).replaceAll("<", "\\u003c")};tl.to(o,{n:s.length,duration:${Math.min(1.2, (long - swap) * 0.5)},ease:"none",onUpdate:()=>{document.querySelector("#y${n}").textContent=s.slice(0,Math.round(o.n))}},${T(swap + 0.2, (long - swap) * 0.5)});}`);
        html += show(`<i id="y${n}"></i>`, swap, "typed wide");
      }
      return `<div class="mid">${head(60)}${html}</div>`;
    },

    image: () => `<div class="mid">${show(`<img src="${esc(g.src)}" alt="">`, 0.05, "pic")}${g.text ? show(esc(g.text), 0.4, "cap", accent(g)) : ""}${g.sub ? show(esc(g.sub), 0.6, "sub") : ""}</div>`,

    // a real photo fills the frame. With `spot` it starts close on one thing, waits until `down`, then one slow pull back
    // shows the whole picture by `up`, and rests. The size changes evenly to the eye, and never shows past the edge.
    photo: () => {
      const ratio = g.ratio || 16 / 9, w = Math.max(F.w, F.h * ratio), h = w / ratio, [fx, fy] = g.spot ?? [0.5, 0.5], [cx, cy] = g.centre ?? [0.5, 0.5];
      const inside = (v, least) => Math.min(0, Math.max(least, v)), Z = g.spot ? 1 / Math.min(1, Math.max(0.12, g.close ?? 0.3)) : 1;
      const a = [inside(F.w / 2 - fx * w * Z, F.w - w * Z), inside(F.h * 0.45 - fy * h * Z, F.h - h * Z)], b = [inside(F.w / 2 - cx * w, F.w - w), inside(F.h / 2 - cy * h, F.h - h)];
      const from = g.down ?? Math.min(0.8, long * 0.2), secs = Math.max(0.5, (g.up ?? long * 0.8) - from), put = (z, x, y) => `translate(${r3(x)}px,${r3(y)}px) scale(${r3(z)})`;
      if (Z > 1) js.push(`{const o={p:0},el=document.querySelector("#p${n}");tl.to(o,{p:1,duration:${r3(secs)},ease:"sine.inOut",onUpdate:()=>{const z=Math.pow(${Z},1-o.p),k=(${Z}-z)/${Z - 1};el.style.transform="translate("+(${a[0]}+${b[0] - a[0]}*k)+"px,"+(${a[1]}+${b[1] - a[1]}*k)+"px) scale("+z+")"}},${T(from, secs)});}`);
      return `<img id="p${n}" class="photo" src="${esc(g.src)}" alt="" style="width:${r3(w)}px;height:${r3(h)}px;transform:${put(Z, ...a)}">${g.sub ? show(esc(g.sub), 0.4, "credit") : ""}`;
    },

    // the picture dims, a dotted ring closes round one thing and enlarges it, and a dotted line pulls its name out to the side.
    // Learned from two studied videos: BBC, "Coffee and what it does to your body" at 0:26, and Epic Spaceman, black holes, at 1:41.
    callout: () => {
      const ratio = g.ratio || 16 / 9, w = Math.min(tall ? F.bw : 980, (tall ? 620 : F.bh) * ratio), h = w / ratio, x = F.x + (tall ? (F.bw - w) / 2 : 0), y = F.y + (tall ? 130 : (F.bh - h) / 2);
      const gap = 200, Z = 1.7, R = (i) => (i.size ?? 0.09) * w, order = items.map((_, m) => m).sort((a, b) => items[a].spot[1] - items[b].spot[1]);
      const lx = tall ? F.x : F.x + w + 110, lw = tall ? F.bw : F.x + F.bw - lx, ly = [];
      // wide: names sit level with what they point at, never on top of each other. Tall: one at a time, its name under the picture
      order.forEach((m, k) => (ly[m] = tall ? y + h + 120 : Math.max(k ? ly[order[k - 1]] + gap : 0, y + items[m].spot[1] * h)));
      const over = tall ? 0 : Math.max(0, ly[order.at(-1)] + 70 - (F.y + F.bh));
      const marks = items.map((i, m) => {
        const cx = x + i.spot[0] * w, cy = y + i.spot[1] * h, rr = R(i), tx = tall ? cx : lx - 24, ty = ly[m] - over, a = Math.atan2(ty - cy, tx - cx), t = when[m], id = `${n}-${m}`, turn = 2 * Math.PI * rr;
        const sx = cx + Math.cos(a) * (rr + 12), sy = cy + Math.sin(a) * (rr + 12), far = Math.hypot(tx - sx, ty - sy);
        js.push(`tl.fromTo("#h${id}",{attr:{r:0}},{attr:{r:${r3(rr)}},duration:.35,ease:"power3.out"},${T(t, 0.35)});tl.fromTo("#r${id}",{strokeDashoffset:${r3(turn)}},{strokeDashoffset:0,duration:.45,ease:"power2.inOut"},${T(t, 0.45)});tl.fromTo("#t${id}",{strokeDashoffset:${r3(far)}},{strokeDashoffset:0,duration:.35,ease:"power2.out"},${T(t + 0.4, 0.35)});tl.fromTo("#e${id}",{attr:{r:0}},{attr:{r:8},duration:.2},${T(t + 0.7, 0.2)});`);
        if (tall && m < items.length - 1) js.push(`tl.to(["#a${id}","#n${id}"],{opacity:0,duration:.2},${T(when[m + 1] - 0.15, 0.2)});`);
        const dots = `stroke-width="6" stroke-linecap="round" stroke-dasharray="0.1 15" stroke="${i.accent ? S.c.anchor : S.c.ink}" fill="none"`, wipe = `stroke="#fff" stroke-width="20" fill="none"`;
        return {
          art: `<g id="a${id}"><clipPath id="c${id}"><circle id="h${id}" cx="${cx}" cy="${cy}" r="0"/></clipPath><g clip-path="url(#c${id})"><rect x="${cx - rr}" y="${cy - rr}" width="${2 * rr}" height="${2 * rr}" fill="${S.c.card}"/><image href="${esc(g.src)}" x="${cx - i.spot[0] * w * Z}" y="${cy - i.spot[1] * h * Z}" width="${w * Z}" height="${h * Z}"/></g><mask id="mr${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${F.w}" height="${F.h}"><circle id="r${id}" cx="${cx}" cy="${cy}" r="${rr}" ${wipe} stroke-dasharray="${turn}" transform="rotate(${(a * 180) / Math.PI + 180} ${cx} ${cy})"/></mask><mask id="mt${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${F.w}" height="${F.h}"><path id="t${id}" d="M${sx} ${sy}L${tx} ${ty}" ${wipe} stroke-dasharray="${far}"/></mask><circle cx="${cx}" cy="${cy}" r="${rr}" ${dots} mask="url(#mr${id})"/><path d="M${sx} ${sy}L${tx} ${ty}" ${dots} mask="url(#mt${id})"/><circle id="e${id}" cx="${tx}" cy="${ty}" r="0" fill="${i.accent ? S.c.anchor : S.c.ink}"/></g>`,
          name: `<div class="name" id="n${id}" style="${tall ? `left:${F.x}px;top:${ty + 34}px;width:${F.bw}px;transform:none;text-align:${i.spot[0] < 0.34 ? "left" : i.spot[0] > 0.66 ? "right" : "center"}` : `left:${lx}px;top:${ty}px;width:${lw}px`}">${show(`<b style="font-size:${size(i.text, lw, tall ? 76 : 52, 2)}px;${accent(i)}">${esc(i.text)}</b>${i.note ? `<span>${esc(i.note)}</span>` : ""}`, t + 0.6)}</div>`,
        };
      });
      js.push(`tl.fromTo("#d${n}",{opacity:0},{opacity:.66,duration:.35},${T(Math.min(...when), 0.35)});`);
      return `<div class="shot" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">${show(`<img src="${esc(g.src)}" alt="">`, 0)}</div><svg class="over" viewBox="0 0 ${F.w} ${F.h}"><rect id="d${n}" x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="${S.c.ground}"/>${marks.map((m) => m.art).join("")}</svg>${marks.map((m) => m.name).join("")}`;
    },

    // the frame a screen recording sits in; ffmpeg lays the recording inside `box`
    window: () => `<div class="win" style="left:${g.box.x - 10}px;top:${g.box.y - 56}px;width:${g.box.w + 20}px;height:${g.box.h + 66}px"><header><i></i><i></i><i></i><span>${esc(g.title)}</span></header></div>`,
  };
  const own = dress(g), worn = [own.size && `transform:scale(${own.size / 100})`, own.colour && `color:${own.colour}`, own.font && `font-family:'${own.font}',sans-serif`].filter(Boolean).join(";");
  return { html: `<section style="${worn}" class="clip g" id="g${n}" data-start="${r3(at)}" data-duration="SPAN" data-track-index="1">${kinds[g.kind]()}</section>`, js: js.join("\n"), settled };
}

const LEVEL = { light: [0, 0.35, "power1.out"], medium: [1, 0.5, "power3.out"], heavy: [1.8, 0.6, "back.out(1.3)"] };
// a brand colour can be too dark to read as words on the background: lighten it for text only
const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const blend = (a, b, t) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("")}`;

export function theme(style, home) {
  const base = JSON.parse(readFileSync(join(HERE, "styles", "calm-dark.json"), "utf8"));
  const c = { ...base.colors, ...Object.fromEntries(Object.entries(style.colors ?? {}).filter(([, v]) => /^#[\da-f]{6}$/i.test(v))) };
  c.anchorText = [0, 0.15, 0.3, 0.45, 0.6].map((t) => blend(c.anchor, c.ink, t)).find((x) => ratio(x, c.ground) >= 4.5) ?? c.ink;
  const [move, time, ease] = LEVEL[style.animation] ?? LEVEL.light;
  // a font file in <home>/fonts wins; otherwise a name HyperFrames can find by itself
  const folder = join(home, "fonts"), files = existsSync(folder) ? readdirSync(folder).filter((f) => /\.(ttf|otf|woff2?)$/i.test(f)) : [];
  const clean = (f) => String(f ?? "").replace(/["'\\;{}<>\r\n]/g, "");
  const names = [style.graphicFont, style.captionFont, style.font].filter(Boolean).map(clean);
  const own = names.map((name) => [name, files.find((f) => f.toLowerCase().startsWith(name.toLowerCase().replace(/ /g, "")))]).find(([, f]) => f);
  return { c, move, time, ease, font: own?.[0] ?? clean(style.font ?? "Inter"), fontFile: own && join(folder, own[1]), weight: Number(style.weight) || 600, radius: Math.min(Number(style.radius ?? 24), 48), background: style.background ?? "plain", overlay: style.overlay && style.overlay !== "none" ? basename(String(style.overlay)) : undefined };
}

// grain or dirt printed on the animations themselves, never on footage, recordings (only the paper behind their window), subtitles or words laid over a video.
// style.overlay names a folder of see-through pictures in <home>/overlays/, or is "grain": plain film grain, made here.
// It stays still while an animation is on screen, and the next animation gets another sheet, or one turned over.
export function dust(list, name, home) {
  if (!name) return list;
  const dir = join(home, "overlays", name), files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.(png|webp)$/i.test(f)).sort() : [];
  assert(files.length || name === "grain", `no overlay called ${name}: put see-through pictures in ${dir}`);
  const count = files.length || 24, last = [];
  return list.map((g) => {
    // picked by what it says, so a changed card leaves the far ones as they were drawn
    const mark = createHash("sha1").update(JSON.stringify(g)).digest();
    let pick = mark.readUInt16BE() % count;
    while (last.slice(-Math.min(3, count - 1)).includes(pick) && count > 1) pick = (pick + 1) % count;
    last.push(pick);
    const file = files.length ? join(dir, files[pick]) : undefined;
    return { ...g, dust: { pick, turn: mark[2] % 4, ...(file ? { file, made: statSync(file).mtimeMs } : {}) } };
  });
}
const film = (seed) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><filter id="n" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="${seed + 1}"/><feColorMatrix values="1.6 0 0 0 -.3 1.6 0 0 0 -.3 1.6 0 0 0 -.3 0 0 0 0 .22"/></filter><rect width="1920" height="1080" filter="url(#n)"/></svg>`)}`;

export function page(list, S, shape = "wide") {
  const F = FRAME[shape], tall = shape === "tall", c = S.c;
  let at = 0;
  const loop = S.background === "dots" ? LOOP : 1;
  const parts = list.map((g, n) => {
    const p = draw(g, n, at, S, F);
    const frames = Math.min(Math.round(g.length * FPS), Math.ceil(p.settled * FPS) + 1 + loop);
    const from = at;
    at += frames / FPS;
    const grain = g.dust ? `<img id="dust${n}" class="clip dust" alt="" src="${g.dust.src ?? film(g.dust.pick)}" style="transform:translate(-50%,-50%) rotate(${tall ? 90 : 0}deg) scale(${g.dust.turn & 1 ? -1 : 1},${g.dust.turn & 2 ? -1 : 1})${g.dust.src ? "" : ";mix-blend-mode:hard-light"}" data-start="${r3(from)}" data-duration="${r3(frames / FPS)}" data-track-index="2">` : "", drawn = p.html.replace("SPAN", r3(frames / FPS));
    return { ...p, frames, html: g.kind === "window" ? grain + drawn : drawn + grain }; // behind a recording's window, over anything else
  });
  const font = S.fontFile ? `@font-face{font-family:"${S.font}";font-weight:100 900;src:url(data:font/${extname(S.fontFile).slice(1)};base64,${readFileSync(S.fontFile).toString("base64")})}` : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=${F.w}, height=${F.h}"/>
<script src="gsap.min.js"></script><style>
${font}
*{margin:0;padding:0;box-sizing:border-box}html,body{width:${F.w}px;height:${F.h}px;overflow:hidden;background:${c.ground}}
#root{position:relative;width:${F.w}px;height:${F.h}px;overflow:hidden;background:${c.ground};color:${c.ink};font-family:"${S.font}",sans-serif;font-weight:${S.weight};letter-spacing:-.02em}
#dots{position:absolute;inset:-340px;background:radial-gradient(circle,${blend(c.ground, c.ink, 0.13)} 2px,transparent 2.6px) 0 0/34px 34px}
.g{position:absolute;inset:0}.dust{position:absolute;left:50%;top:50%;width:1920px;height:1080px;max-width:none}i{font-style:normal}s,u{text-decoration:none;display:inline-block}
.mid,.col{position:absolute;left:${F.x}px;top:${F.y}px;width:${F.bw}px;height:${F.bh}px;display:flex;flex-direction:column;justify-content:center}
.mid{align-items:center;text-align:center;gap:34px}.col{gap:${tall ? 26 : 22}px}
.big{line-height:1.06;letter-spacing:-.035em;text-wrap:balance}.num{font-variant-numeric:tabular-nums}
.head{line-height:1.1;margin-bottom:${tall ? 26 : 22}px;text-wrap:balance;letter-spacing:-.03em}
.sub{font-size:${tall ? 48 : 46}px;font-weight:400;color:${c.muted};line-height:1.3;letter-spacing:-.01em;text-wrap:balance}
.cap{font-size:${tall ? 72 : 68}px;line-height:1.1}
.row,.step,.side,.typed{background:${c.card};border:2px solid ${c.line};border-radius:${S.radius}px}
.on{border-color:${c.anchor}}
.row b,.step b,.side b{font-weight:${S.weight};display:block;line-height:1.15}.row span,.step span,.side span{font-weight:400;color:${c.muted};display:block;line-height:1.3;letter-spacing:-.01em}
.row{padding:${tall ? "30px 40px" : "22px 40px"}}.row b{font-size:${tall ? 50 : 46}px}.row span{font-size:${tall ? 42 : 34}px;margin-top:4px}
.flow{display:flex;${tall ? "flex-direction:column;" : ""}align-items:stretch}.step{flex:1 1 0;min-width:0;padding:40px 34px;${tall ? "" : "min-height:240px;"}display:flex;flex-direction:column;justify-content:center;text-align:center}.step b{font-size:${tall ? 54 : 46}px}.step span{font-size:${tall ? 42 : 34}px;margin-top:10px}
.line{flex:none;display:flex;align-items:center;justify-content:center;${tall ? "height:56px" : "width:72px"}}.line u{background:${c.anchor};${tall ? "width:4px;height:100%;transform-origin:50% 0" : "height:4px;width:100%;transform-origin:0 50%"}}
.bar{display:${tall ? "grid;grid-template-columns:1fr auto;row-gap:10px" : "flex"};align-items:center;gap:${tall ? "10px 28px" : "32px"};margin:10px 0}.bar label{${tall ? "" : "width:330px;flex:none;"}font-size:42px;line-height:1.1}.bar .track{flex:1;display:flex;align-items:center;gap:28px;${tall ? "grid-row:2;grid-column:1/3;" : ""}height:60px}.bar u{flex:none;height:100%;background:${c.ink};border-radius:${Math.min(S.radius / 2, 14)}px;transform-origin:0 50%}.bar u.on{background:${c.anchor}}.bar em{font-style:normal;font-size:44px;font-variant-numeric:tabular-nums;white-space:nowrap}
.two{display:flex;${tall ? "flex-direction:column;" : ""}gap:32px}.side{flex:1 1 0;min-width:0;min-height:${tall ? 300 : 380}px;padding:48px;display:flex;flex-direction:column;justify-content:center;text-align:center;gap:18px}.side span{font-size:38px}
.keys{display:flex;gap:28px;justify-content:center}.key{min-width:${tall ? 180 : 210}px;height:160px;padding:0 36px;display:flex;align-items:center;justify-content:center;font-size:52px;background:${c.card};border:2px solid ${c.ink};border-radius:${S.radius}px}
.typed{padding:32px 48px;font-size:48px;line-height:1.3;min-width:${tall ? 700 : 800}px;min-height:130px}.typed.wide{width:100%;text-align:left}
.said{line-height:1.4}.said s{text-decoration:line-through;text-decoration-color:transparent;text-decoration-thickness:6px;display:inline}
.pic img{max-width:${F.bw}px;max-height:${Math.round(F.bh * 0.62)}px;display:block}
.photo{position:absolute;left:0;top:0;transform-origin:0 0;max-width:none}.credit{position:absolute;left:${tall ? F.x : 64}px;bottom:${tall ? 520 : 48}px;font-size:${tall ? 34 : 26}px;font-weight:400;letter-spacing:0;color:#fff;text-shadow:0 1px 8px rgba(0,0,0,.8)}
.shot{position:absolute}.shot>div,.shot img{width:100%;height:100%;display:block;border-radius:16px}.over{position:absolute;inset:0;width:100%;height:100%}.name{position:absolute;transform:translateY(-50%)}.name b{display:block;line-height:1.1;font-weight:${S.weight}}.name span{display:block;margin-top:8px;font-size:${tall ? 40 : 32}px;font-weight:400;line-height:1.3;color:${c.muted};letter-spacing:-.01em}
.win{position:absolute;background:${blend(c.card, c.ink, 0.05)};border:2px solid ${blend(c.line, c.ink, 0.08)};border-radius:20px;box-shadow:0 30px 80px rgba(0,0,0,.6)}.win header{height:54px;display:flex;align-items:center;gap:12px;padding:0 22px;font-size:24px;font-weight:400;color:${c.muted};letter-spacing:0}.win header i{width:14px;height:14px;border-radius:7px;background:${blend(c.line, c.ink, 0.2)}}.win header span{margin-left:16px}
</style></head><body><div id="root" data-composition-id="main" data-start="0" data-duration="${r3(at)}" data-width="${F.w}" data-height="${F.h}">
${S.background === "dots" ? '<div id="dots"></div>' : ""}
${parts.map((p) => p.html).join("\n")}
</div><script>
const tl=gsap.timeline({paused:true});
${S.background === "dots" ? `tl.fromTo("#dots",{x:0},{x:${r3((at * FPS * 34) / LOOP)},duration:${r3(at)},ease:"none",modifiers:{x:(x)=>(parseFloat(x)%34)+"px"}},0);` : ""}
${parts.map((p) => p.js).join("\n")}
tl.set({},{},${r3(at)});window.__timelines=window.__timelines||{};window.__timelines["main"]=tl;
</script></body></html>`;
  return { html, frames: parts.map((p) => p.frames), loop };
}

const run = (cmd, args, cwd) => new Promise((done, fail) => execFile(cmd, args, { cwd, maxBuffer: 1 << 26, env: { ...process.env, HYPERFRAMES_SKIP_UPDATE_CHECK: "1" } }, (e, out, err) => (e ? fail(new Error(`${out}\n${err || e.message}`.slice(-1500))) : done(out))));

export function hyperframes() {
  const pkg = join(HERE, "node_modules", "hyperframes", "package.json"), gsap = join(HERE, "node_modules", "gsap", "dist", "gsap.min.js");
  assert(existsSync(pkg) && existsSync(gsap), `graphics need one free install: run "npm install" in ${HERE}`);
  const { bin } = JSON.parse(readFileSync(pkg, "utf8"));
  return { cli: join(dirname(pkg), typeof bin === "string" ? bin : bin.hyperframes), gsap };
}

// Returns the file for each graphic, in order. `length` is in seconds; `src`, if any, is a full path to a picture.
export async function graphics(list, { style = {}, home, shape = "wide", cache, dry }) {
  const S = theme(style, home);
  list.forEach(valid);
  const all = dust(list, S.overlay, home).map((g) => {
    const frames = Math.max(1, Math.round(g.length * FPS));
    const item = { ...g, length: frames / FPS };
    const name = `g-${createHash("sha1").update(JSON.stringify([DESIGN, item, shape, S])).digest("hex").slice(0, 16)}`;
    return { item, frames, file: join(cache, `${name}.mp4`) };
  });
  // only the names: the studio window shows what is already drawn and stands in for the rest
  if (dry) return { files: all.map((g) => (existsSync(g.file) ? g.file : null)), made: 0 };
  const todo = [...new Map(all.filter((g) => !existsSync(g.file)).map((g) => [g.file, g])).values()];
  if (todo.length) {
    const { cli, gsap } = hyperframes();
    mkdirSync(cache, { recursive: true });
    const work = mkdtempSync(join(cache, "page-")); // always a fresh folder: Windows may still hold files of the last one
    copyFileSync(gsap, join(work, "gsap.min.js"));
    todo.forEach(({ item }, n) => {
      if (item.dust?.file) copyFileSync(item.dust.file, join(work, (item.dust.src = `dust-${n}${extname(item.dust.file)}`)));
      if (!item.file) return;
      const pic = `pic-${n}${extname(item.file).toLowerCase()}`;
      copyFileSync(item.file, join(work, pic));
      item.src = pic;
      if (["callout", "photo"].includes(item.kind)) {
        const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", item.file], { encoding: "utf8" }).trim().split(",").map(Number);
        item.ratio = w / h;
      }
    });
    const { html, frames, loop } = page(todo.map((t) => t.item), S, shape);
    writeFileSync(join(work, "index.html"), html);
    const render = () => run(process.execPath, [cli, "render", ".", "-o", "all.mp4", "-f", String(FPS), "--quiet"], work);
    await render().catch(render); // the browser now and then fails to start: one more try before giving up
    let at = 0;
    for (const [n, t] of todo.entries()) {
      const drawn = frames[n], part = `${t.file}.part.mp4`;
      await run("ffmpeg", ["-v", "error", "-y", "-ss", (at / FPS).toFixed(4), "-i", join(work, "all.mp4"), "-an", "-vf", `trim=end_frame=${drawn}${t.frames > drawn ? `,loop=loop=-1:size=${loop}:start=${drawn - loop}` : ""},setpts=N/${FPS}/TB`, "-frames:v", String(t.frames), "-c:v", "libx264", "-preset", "veryfast", "-crf", "14", "-g", "30", "-pix_fmt", "yuv420p", part]);
      renameSync(part, t.file);
      at += drawn;
    }
    try { rmSync(work, { recursive: true, force: true }); } catch { /* still held open: harmless */ }
  }
  return { files: all.map((g) => g.file), made: todo.length };
}
