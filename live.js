// The edit played straight from its parts, so a change shows at once and nothing is rendered to see it.
// It is a <div> that behaves like a <video>: currentTime, paused, play, pause, and the same events.
// The layout comes from draft.mjs scene(), the same one the export renders.
export function live(box, fail) {
  const el = (tag, set = {}, ...kids) => { const e = Object.assign(document.createElement(tag), set); e.append(...kids); return e; };
  const layer = (name) => el("div", { className: `ly ${name}` });
  const cam = layer("cam"), shots = layer("shots"), cards = layer("cards"), words = layer("words");
  const [one, two] = [0, 1].map(() => el("video", { playsInline: true, preload: "auto" }));
  let main = one, other = two, S = null, t = 0, span = 0, playing = false, frame = 0, ready = 0;
  const filter = el("div", { className: "grade" });
  const lens = layer("lens");
  lens.append(one, two);
  cam.append(lens);
  box.append(filter, cam, shots, cards, words);
  const emit = (name) => box.dispatchEvent(new Event(name));
  const inside = (x) => t >= x.start - 1e-3 && t < x.end - 1e-3;
  const spanAt = (at) => Math.max(0, S.spans.findLastIndex((s) => s.at <= at + 1e-4));
  const source = (s, at) => s.a + (at - s.at) * s.rate;
  const seek = (v, to) => { if (Math.abs(v.currentTime - to) > 0.001) v.currentTime = to; };
  const run = (v, rate = 1) => { v.playbackRate = rate; if (v.paused) v.play().catch(() => {}); };
  const stop = (v) => v.paused || v.pause();

  // ---- how one layer is placed: the same numbers the render's filters get
  function place(node, a, start, end) {
    const { x = 0, y = 0, scale = 100, rotate = 0, opacity = 100, fadeIn = 0, fadeOut = 0, cropL = 0, cropT = 0, cropR = 0, cropB = 0 } = a ?? {};
    const fade = Math.min(1, fadeIn ? (t - start) / fadeIn : 1, fadeOut ? (end - t) / fadeOut : 1);
    node.style.transform = a ? `translate(${(x / S.frame.w) * 100}%, ${(y / S.frame.h) * 100}%) rotate(${rotate}deg) scale(${scale / 100})` : "";
    node.style.opacity = (opacity / 100) * Math.max(0, fade);
    node.style.clipPath = cropL || cropT || cropR || cropB ? `inset(${cropT}% ${cropR}% ${cropB}% ${cropL}%)` : "";
  }

  // the same stretches the export's zoom filter follows
  function zoom(node, list) {
    const r = list?.find(inside);
    if (!r) return (node.style.transform = "");
    const p = Math.max(0, Math.min(1, (t - r.start) / (r.end - r.start))), [scale, x, y] = r.a.map((v, i) => v + (r.b[i] - v) * p * p * (3 - 2 * p));
    node.style.transformOrigin = `${x * 100}% ${y * 100}%`;
    node.style.transform = `scale(${scale})`;
  }

  // ---- the webcam: two players, so the next piece is already there when this one ends
  function webcam() {
    const s = S.spans[span], frameNow = S.frames.find(inside);
    cam.style.visibility = S.camera ? "" : "hidden";
    place(cam, frameNow?.adjust, frameNow?.start, frameNow?.end);
    zoom(lens, S.zoom);
    // a transition borrows the other side of the cut: half before it, half after
    let near = null;
    for (const [side, j] of Object.entries(s.join ?? {})) {
      if (!j) continue;
      const cut = side === "after" ? (S.spans[span + 1]?.at ?? S.seconds) : s.at, half = j.seconds / 2;
      if (Math.abs(t - cut) < half) near = { j, p: (t - cut + half) / j.seconds, late: side === "after", from: side === "after" ? j.to - (cut - t) * j.toRate : j.from + (t - cut) * j.fromRate, rate: side === "after" ? j.toRate : j.fromRate };
    }
    main.style.cssText = "";
    other.style.cssText = near ? "" : "opacity:0";
    if (near) {
      if (Math.abs(other.currentTime - near.from) > (playing ? 0.15 : 0.02)) other.currentTime = near.from;
      playing ? run(other, near.rate) : stop(other);
      // `late` is before the cut: the coming picture fades in over this one. After it, the old one fades away
      const coming = near.late ? other : main, p = near.p;
      other.style.zIndex = near.late ? 1 : -1;
      if (near.j.kind === "dissolve") coming.style.opacity = p;
      if (near.j.kind === "zoom") (coming.style.opacity = p), (coming.style.transform = `scale(${1.5 - p / 2})`);
      if (near.j.kind === "swipe") (other.style.zIndex = 1), (main.style.transform = `translateX(${(near.late ? -p : 1 - p) * 100}%)`), (other.style.transform = `translateX(${(near.late ? 1 - p : -p) * 100}%)`);
      if (near.j.kind === "shake") (other.style.opacity = 0), (cam.style.transform += ` scale(1.064) translate(${3 * Math.sin(t * 95)}%, ${3 * Math.cos(t * 71)}%)`);
    } else {
      stop(other);
      const next = S.spans[span + 1];
      if (next) seek(other, next.a);
    }
    main.muted = false;
    other.muted = true;
  }

  // ---- screen recordings, cards and words
  const pool = new Map();
  function node(key, make) {
    let n = pool.get(key);
    if (!n) pool.set(key, (n = make()));
    n.used = frame;
    return n;
  }
  const video = (src) => el("video", { src, muted: true, playsInline: true, preload: "auto" });
  // a second video layer kept in step with the clock
  function follow(v, want) {
    if (v.tagName !== "VIDEO") return;
    const at = Math.max(0, Math.min(want, (v.duration || want + 1) - 0.04));
    if (!playing) return stop(v), seek(v, at);
    if (Math.abs(v.currentTime - at) > 0.2) v.currentTime = at;
    want < (v.duration || Infinity) ? run(v) : stop(v);
  }
  function pictures() {
    const h = S.frame.h, w = S.frame.w, pc = (n, of) => `${(n / of) * 100}%`;
    const wanted = [];
    S.shots.forEach((s, i) => {
      if (!inside(s)) return;
      const g = node(`shot ${i} ${s.file}`, () => {
        const picture = /\.(png|jpe?g|webp)$|[?]picture/i.test(s.file) ? el("img", { src: s.file }) : video(s.file);
        return el("div", { className: "ly" }, ...(s.box ? [s.back ? video(s.back) : el("div", { className: "ly" })] : []), el("div", { className: "screen" }, el("div", { className: "ly" }, picture)));
      });
      place(g, s.adjust, s.start, s.end);
      if (s.box && s.back) follow(g.firstChild, t - s.start);
      const screen = g.lastChild, inner = screen.firstChild, picture = inner.firstChild;
      zoom(inner, s.zoom);
      if (s.box) Object.assign(screen.style, { left: pc(s.box.x, w), top: pc(s.box.y, h), width: pc(s.box.w, w), height: pc(s.box.h, h) });
      picture.style.objectFit = s.box ? "fill" : "contain";
      picture.style.objectViewBox = s.crop ? `inset(${s.crop[1] * 100}% ${(1 - s.crop[0] - s.crop[2]) * 100}% ${(1 - s.crop[1] - s.crop[3]) * 100}% ${s.crop[0] * 100}%)` : "";
      while (inner.children.length > 1 + (s.hide?.length ?? 0)) inner.lastChild.remove();
      (s.hide ?? []).forEach(([x, y, bw, bh], n) => Object.assign((inner.children[n + 1] ?? inner.appendChild(el("i"))).style, { left: pc(x, 1), top: pc(y, 1), width: pc(bw, 1), height: pc(bh, 1) }));
      follow(picture, s.in + t - s.start);
      wanted.push(g);
    });
    if (shots.children.length !== wanted.length || wanted.some((n, i) => shots.children[i] !== n)) shots.replaceChildren(...wanted);
    const top = [];
    S.graphics.forEach((c, i) => {
      if (!inside(c)) return;
      // a card not drawn yet shows its words until the quiet render behind has made it
      const g = node(`card ${i} ${c.file ?? c.words}`, () => (c.file ? video(c.file) : el("div", { className: "ly standin", textContent: c.words })));
      place(g, c.adjust, c.start, c.end);
      follow(g, t - c.start);
      top.push(g);
    });
    if (cards.children.length !== top.length || top.some((n, i) => cards.children[i] !== n)) cards.replaceChildren(...top);
  }
  const PLACES = { wide: { top: 190, middle: 520, bottom: 860 }, tall: { top: 420, middle: 860, bottom: 1400 } };
  // sizes are those of the full frame; a subtitle font's size is its line, a browser's is smaller
  const size = (px) => `${((px * 0.81) / S.frame.h) * 100}cqh`;
  let said = "";
  function text() {
    const lines = S.text.filter(inside).map((x) => {
      const a = x.adjust ?? {}, p = Math.min(1, (t - x.start) / 0.25), out = Math.min(1, (x.end - t) / 0.15);
      const n = el("div", { className: "title", textContent: x.text });
      const y = (PLACES[S.shape][x.place] ?? PLACES[S.shape].top) + (a.y ?? 0) + 30 * (1 - p);
      Object.assign(n.style, {
        left: `${50 + ((a.x ?? 0) / S.frame.w) * 100}%`, top: `${(y / S.frame.h) * 100}%`, fontSize: size(92),
        fontFamily: `"${x.font ?? S.look.font}", sans-serif`, color: x.colour ?? (x.accent ? (S.look.accent ?? "#a64dff") : (S.look.colour ?? "#fff")),
        transform: `translate(-50%, -50%) rotate(${a.rotate ?? 0}deg) scale(${(a.scale ?? 100) / 100})`,
        opacity: ((a.opacity ?? 100) / 100) * Math.max(0, Math.min(a.fadeIn ? (t - x.start) / a.fadeIn : p, a.fadeOut ? (x.end - t) / a.fadeOut : out)),
      });
      return n;
    });
    const c = S.captions.find(inside), subs = S.look.subs;
    if (c) {
      const n = el("div", { className: `caption ${subs.place ?? "bottom"}`, textContent: c.text });
      Object.assign(n.style, { fontSize: size(0.58 * (subs.size ?? 100)), fontFamily: `"${subs.font ?? S.look.font}", sans-serif`, color: subs.colour ?? S.look.colour ?? "#fff" });
      lines.push(n);
    }
    // most frames change nothing: the page is left alone then
    const key = lines.map((n) => n.outerHTML).join("");
    if (key !== said) (said = key), words.replaceChildren(...lines);
  }
  function draw() {
    if (!S) return;
    frame++;
    webcam();
    pictures();
    text();
    for (const [key, n] of pool) if (n.used !== frame) (n.tagName === "VIDEO" ? [n] : [...n.querySelectorAll("video")]).forEach(stop), n.used < frame - 600 && pool.delete(key);
  }

  // ---- sound: effects and music are scheduled on the sound clock; the voice comes from the webcam players
  let audio, buffers = new Map(), sounding = [], began = 0;
  const load = (src) => buffers.get(src) ?? buffers.set(src, fetch(src).then((r) => r.arrayBuffer()).then((b) => audio.decodeAudioData(b)).catch(() => (fail("Could not play one of the sounds"), null))).get(src);
  const hush = () => { for (const n of sounding.splice(0)) try { n.stop(); } catch {} };
  async function sound() {
    hush();
    if (!playing || !S) return;
    audio ??= new AudioContext();
    audio.resume();
    const list = [...S.sfx.map((x) => x.file), ...(S.music ? [S.music.file] : [])], got = await Promise.all(list.map(load));
    if (!playing) return;
    hush();
    began = audio.currentTime - t;
    const start = (buffer, volume) => {
      const n = audio.createBufferSource(), g = audio.createGain();
      n.buffer = buffer;
      g.gain.value = volume;
      n.connect(g).connect(audio.destination);
      sounding.push(n);
      return [n, g.gain];
    };
    S.sfx.forEach((x, i) => {
      const long = x.seconds ?? got[i]?.duration - x.trim;
      if (!got[i] || x.at + long <= t) return;
      const [n] = start(got[i], x.volume), late = Math.max(0, t - x.at);
      n.start(audio.currentTime + Math.max(0, x.at - t), x.trim + late, Math.max(0.01, long - late));
    });
    const music = S.music && got.at(-1);
    if (music) {
      const full = 10 ** (S.music.gain / 20), [n, gain] = start(music, 0), now = audio.currentTime, out = Math.max(0, S.seconds - 3);
      n.loop = true;
      gain.setValueAtTime(full * Math.min(1, t / 1.5), now);
      if (t < 1.5) gain.linearRampToValueAtTime(full, now + 1.5 - t);
      if (out > t + 1.5) gain.setValueAtTime(full, now + out - t);
      gain.linearRampToValueAtTime(0, now + Math.max(0.05, S.seconds - t));
      n.start(now, t % music.duration);
    }
  }

  // ---- the clock is the webcam player that is showing
  function tick() {
    if (!playing) return;
    let s = S.spans[span];
    if (!main.seeking && main.currentTime >= s.b - 0.5 / S.fps) {
      if (!S.spans[span + 1]) return (t = S.seconds), box.pause(), emit("ended");
      s = S.spans[++span];
      [main, other] = [other, main];
      seek(main, s.a + (near(main, s) ? main.currentTime - s.a : 0));
      stop(other);
      run(main, s.rate);
    }
    if (!main.seeking) t = Math.max(s.at, Math.min(S.seconds, s.at + (main.currentTime - s.a) / s.rate));
    draw();
    if (audio && sounding.length && Math.abs(audio.currentTime - began - t) > 0.15) sound();
    requestAnimationFrame(tick);
  }
  const near = (v, s) => v.currentTime >= s.a && v.currentTime < s.a + 0.3;

  function set(to) {
    if (!S) return;
    t = Math.max(0, Math.min(S.seconds, to));
    span = spanAt(t);
    seek(main, source(S.spans[span], t));
    draw();
    if (playing) sound();
    else if (!main.seeking) queueMicrotask(() => emit("seeked"));
  }
  for (const v of [one, two]) {
    v.addEventListener("seeked", () => { if (v === main) emit("seeked"); });
    v.addEventListener("error", () => fail("This browser cannot play the recording: export to see it"));
  }
  Object.defineProperties(box, {
    currentTime: { get: () => t, set },
    paused: { get: () => !playing },
    seeking: { get: () => main.seeking },
    readyState: { get: () => ready },
    videoWidth: { get: () => S?.frame.w ?? 0 },
    videoHeight: { get: () => S?.frame.h ?? 0 },
  });
  Object.assign(box, {
    play() {
      if (!S || playing) return;
      if (t >= S.seconds - 0.05) set(0);
      playing = true;
      run(main, S.spans[span].rate);
      emit("play");
      sound();
      requestAnimationFrame(tick);
    },
    pause() {
      if (!playing) return;
      playing = false;
      [one, two].forEach(stop);
      hush();
      draw();
      emit("pause");
    },
    // a new edit under the same playhead: it carries on, and only jumps if the footage under it moved
    show(scene) {
      const first = !S;
      S = scene;
      t = Math.min(t, S.seconds);
      span = spanAt(t);
      for (const v of [one, two]) if (v.getAttribute("src") !== S.source) v.src = S.source;
      const want = source(S.spans[span], t);
      if (Math.abs(main.currentTime - want) > (playing ? 0.2 : 0.02)) seek(main, want);
      main.playbackRate = S.spans[span].rate;
      const tall = S.shape === "tall", g = S.grade, eq = `${g.contrast ?? 1}`;
      for (const v of [one, two]) Object.assign(v.style, { objectFit: tall ? "cover" : "contain", objectPosition: tall ? `${S.face * 100}% 50%` : "" });
      // the render's picture correction, as the same curves
      const curve = (c, shift) => `<feFunc${c} type="linear" slope="${eq}" intercept="${0.5 - eq / 2 + (g.brightness ?? 0) + shift}"/>`, gamma = (c) => `<feFunc${c} type="gamma" exponent="${1 / (g.gamma ?? 1)}"/>`, warm = (g.warmth ?? 0) / 2;
      filter.innerHTML = `<svg width="0" height="0"><filter id="tint" color-interpolation-filters="sRGB"><feComponentTransfer>${curve("R", warm)}${curve("G", 0)}${curve("B", -warm)}</feComponentTransfer><feComponentTransfer>${gamma("R")}${gamma("G")}${gamma("B")}</feComponentTransfer><feColorMatrix type="saturate" values="${g.saturation ?? 1}"/></filter></svg>`;
      for (const v of [one, two]) v.style.filter = Object.keys(g).length ? "url(#tint)" : "";
      const made = () => { ready = 4; box.style.setProperty("--r", S.frame.w / S.frame.h); draw(); emit("loadeddata"); if (first) emit("loadedmetadata"); };
      main.readyState > 1 ? made() : main.addEventListener("loadeddata", made, { once: true });
      if (playing) sound();
    },
    // a change still under the person's finger, before it is saved
    nudge(kind, item, adjust) {
      if (!S) return;
      const list = kind === "camera" ? S.frames : S[kind];
      if (kind === "camera") {
        const found = S.frames.find(inside);
        if (found) found.adjust = adjust;
        else S.frames.push({ start: S.spans[span].at, end: S.spans[span + 1]?.at ?? S.seconds, adjust });
      } else if (list?.[item]) list[item].adjust = adjust;
      draw();
    },
    // for the check that the live picture matches the export
    scene: () => S,
  });
  return box;
}
