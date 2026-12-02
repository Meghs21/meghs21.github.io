/* The Paper Gun: Meghna's portfolio.
   Slips come from data/portfolio.json (hand-written) + GitHub repos
   (data/github.json, rebuilt daily by the deploy workflow, then refreshed live in the browser). */
(() => {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const FIRE_MS = reduce ? 320 : 85;
  const BURST_MS = 95;
  const GLIDE_MS = reduce ? 380 : 700;

  // paper colours handed out in order as new kinds of slip appear; [colour, darkPaper]
  const PALETTE = [
    ["#ff5fa8", 0], ["#ffd23f", 0], ["#3f6bff", 1], ["#3fe0a8", 0], ["#ff8a2a", 0],
    ["#8b5cff", 1], ["#c8f03c", 0], ["#5cc8ff", 0], ["#1c1c22", 1], ["#ffffff", 0],
  ];

  const layer = $("#layer"), tray = $("#tray"), gun = $("#gun"), countEl = $("#count");
  const kinds = new Map();         // id -> kind
  let bigIds = [], tagIds = [];
  let colorI = 0, shotN = 0, bigI = 0, tagI = 0, sprayed = 0;

  // tray state
  let order = [];                  // kind ids in the order they arrived
  const owners = new Map();        // id -> arranged slip element
  const claimed = new Set();       // ids whose first copy is on its way to the tray
  let slots = new Map();           // id -> {x, y, s}
  const flying = new Set();
  let raf = 0, last = 0;

  const rand = (a, b) => a + Math.random() * (b - a);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------------- data ---------------- */

  async function getJSON(url, ms = 4000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal, cache: "no-cache" });
      return r.ok ? await r.json() : null;
    } catch { return null; } finally { clearTimeout(t); }
  }

  const shapeRepo = (r) => ({
    name: r.name, description: r.description, url: r.html_url ?? r.url, homepage: r.homepage,
    language: r.language, topics: r.topics || [], stars: r.stargazers_count ?? r.stars ?? 0,
    pushed_at: r.pushed_at, created_at: r.created_at, fork: !!r.fork, archived: !!r.archived,
  });

  // Live GitHub first (cached for the visit), then the copy the deploy workflow baked in.
  async function loadRepos(user) {
    const key = "gh-repos-" + user;
    try {
      const c = JSON.parse(sessionStorage.getItem(key) || "null");
      if (c && Date.now() - c.at < 30 * 60e3) return { repos: c.repos, at: c.at, live: true };
    } catch {}
    const live = await getJSON(`https://api.github.com/users/${user}/repos?per_page=100&type=owner&sort=pushed`, 3500);
    if (Array.isArray(live)) {
      const repos = live.map(shapeRepo);
      try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), repos })); } catch {}
      return { repos, at: Date.now(), live: true };
    }
    const baked = await getJSON("data/github.json");
    if (baked && Array.isArray(baked.repos)) return { repos: baked.repos.map(shapeRepo), at: Date.parse(baked.synced_at), live: false };
    return null;
  }

  function prettyName(name) {
    const words = name.replace(/[-_.]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim().split(/\s+/);
    let out = "";
    for (const w of words) {
      const next = out ? out + " " + w : w;
      if (next.length > 12) break;
      out = next;
    }
    if (!out) out = words[0].slice(0, 11) + "…";
    return out;
  }

  const fmtDate = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  async function buildKinds() {
    const cfg = await getJSON("data/portfolio.json");
    if (!cfg) throw new Error("data/portfolio.json missing");
    const gh = await loadRepos(cfg.github);
    const byName = new Map((gh?.repos || []).map((r) => [r.name.toLowerCase(), r]));

    const add = (k) => { kinds.set(k.id, k); (k.big ? bigIds : tagIds).push(k.id); };

    const curated = cfg.slips.map((s) => ({ ...s, big: true, links: [...(s.links || [])] }));
    const linked = new Set(curated.filter((s) => s.repo).map((s) => s.repo.toLowerCase()));

    // curated slips pick up a live-demo link from their repo's homepage if they don't have one
    for (const s of curated) {
      const r = s.repo && byName.get(s.repo.toLowerCase());
      if (r?.homepage && !s.links.some((l) => /demo|live/i.test(l.label))) s.links.unshift({ label: "Live demo", url: r.homepage });
    }

    // new repos turn into slips by themselves
    const hide = new Set((cfg.hide_repos || []).map((n) => n.toLowerCase()));
    const fresh = (gh?.repos || [])
      .filter((r) => !r.fork && !r.archived && !hide.has(r.name.toLowerCase()) && !linked.has(r.name.toLowerCase())
        && !r.topics.includes("hide-from-portfolio"))
      .sort((a, b) => (b.topics.includes("portfolio") - a.topics.includes("portfolio")) || (Date.parse(b.pushed_at) - Date.parse(a.pushed_at)))
      .slice(0, cfg.max_new_repos ?? 8);

    const work = curated.filter((s) => s.group === "work");
    let n = work.length;
    const repoSlips = fresh.map((r) => {
      n += 1;
      const isNew = Date.now() - Date.parse(r.created_at || r.pushed_at) < 45 * 864e5;
      const links = [{ label: "GitHub", url: r.url }];
      if (r.homepage) links.unshift({ label: "Live demo", url: r.homepage });
      return {
        id: "gh-" + r.name, group: "work", big: true, fromGitHub: true,
        word: prettyName(r.name),
        sub: `${isNew ? "New" : "Repo"} · ${r.language || "Code"}`,
        kicker: `Project ${String(n).padStart(2, "0")} · from GitHub · updated ${fmtDate(r.pushed_at)}`,
        title: r.name,
        text: r.description || "Fresh on GitHub. A proper write-up is coming soon.",
        links,
      };
    });

    // order: hand-picked projects, new repos, then about / process / contact
    [...work, ...repoSlips, ...curated.filter((s) => s.group !== "work")].forEach(add);
    (cfg.tags || []).forEach((t) => add({ id: "tag-" + t, group: "tags", big: false, word: t, kicker: "Toolbox", title: t, text: `Part of the toolbox: ${t}.` }));

    const sync = $("#sync");
    if (gh) {
      sync.innerHTML = `${gh.live ? "live from" : "synced with"} <a href="https://github.com/${esc(cfg.github)}" target="_blank" rel="noopener">GitHub</a> · ${fmtDate(gh.at)}`;
    }
  }

  /* ---------------- slips ---------------- */

  function paint(k) {
    if (k.color) return;
    const [c, dark] = PALETTE[colorI++ % PALETTE.length];
    k.color = c; k.dark = !!dark;
  }

  function makeSlip(k) {
    const el = document.createElement("div");
    el.className = `slip ${k.big ? "big" : "tag"}${k.dark ? " dark" : ""}${k.word.length > 9 ? " long" : ""}${(k.sub || "").length > 18 ? " longsub" : ""}`;
    el.style.setProperty("--paper", k.color);
    el.innerHTML = `<div class="slip-in"><b>${esc(k.word)}</b>${k.big && k.sub ? `<i>${esc(k.sub)}</i>` : ""}</div>`;
    layer.appendChild(el);
    return el;
  }

  function muzzle() {
    const r = document.getElementById("muzzle").getBoundingClientRect();
    return { x: r.left + r.width / 2 + scrollX, y: r.top + r.height / 2 + scrollY };
  }

  function spawn(id) {
    const k = kinds.get(id);
    paint(k);
    const el = makeSlip(k);
    const m = muzzle();
    const a = rand(150, 190) * Math.PI / 180;
    const sp = reduce ? rand(6, 9) : rand(9, 17);
    const p = {
      el, k, x: m.x - 30, y: m.y, vx: Math.cos(a) * sp, vy: -Math.sin(a) * sp,
      rot: rand(-30, 30), spin: rand(-7, 7) * (reduce ? .3 : 1), flip: 0, scale: .55,
      t: 0, phase: rand(0, 6.28), life: reduce ? rand(250, 400) : rand(700, 1100), state: "fly",
    };
    flying.add(p);
    render(p);
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }

  function render(p) {
    p.el.style.transform = `translate(${p.x}px, ${p.y}px) perspective(520px) rotate(${p.rot}deg) rotateX(${p.flip}deg) scale(${p.scale})`;
  }

  function tick(now) {
    const dt = Math.min(250, now - last); last = now;   // real time, so slow devices don't stretch the flight
    for (const p of flying) {
      if (p.state === "fly") {
        // integrate in ~1-frame steps; the per-frame numbers (gravity .28, drag .975, cap 5) assume 60fps
        for (let rem = dt; rem > 0; rem -= 16.667) {
          const f = Math.min(rem, 16.667) / 16.667;
          p.t += f * 16.667;
          p.vy = Math.min(p.vy + 0.28 * f, 5);
          p.vx *= Math.pow(0.975, f);
          p.x += p.vx * f + Math.sin(p.t / 95 + p.phase) * 1.4 * f;
          p.y += p.vy * f;
          p.rot += p.spin * f;
          p.scale = Math.min(1, p.scale + 0.06 * f);
        }
        p.flip = 55 * Math.sin(p.t / 130 + p.phase);
        if (p.t >= p.life) startGlide(p, now);
      } else {
        const slot = slots.get(p.k.id);
        const u = Math.min(1, (now - p.g0) / GLIDE_MS);
        const e = 1 - Math.pow(1 - u, 3);
        if (slot) {
          p.x = p.sx + (slot.x - p.sx) * e;
          p.y = p.sy + (slot.y - p.sy) * e;
          p.scale = p.ss + (slot.s - p.ss) * e;
        }
        p.rot = p.srot * (1 - e);
        p.flip = p.sflip * (1 - e);
        if (u >= 1) { flying.delete(p); land(p); continue; }
      }
      render(p);
    }
    raf = flying.size ? requestAnimationFrame(tick) : 0;
  }

  function startGlide(p, now) {
    const id = p.k.id;
    p.twin = claimed.has(id);
    if (!p.twin) {
      claimed.add(id);
      order.push(id);
      layoutTray();
    }
    p.state = "glide"; p.g0 = now;
    p.sx = p.x; p.sy = p.y; p.ss = p.scale; p.sflip = p.flip;
    p.srot = ((p.rot % 360) + 540) % 360 - 180;
  }

  function land(p) {
    const id = p.k.id, el = p.el;
    if (p.twin) {
      el.classList.add("fade");
      setTimeout(() => el.remove(), 320);
      const o = owners.get(id);
      if (o) { o.classList.remove("hop"); void o.offsetWidth; o.classList.add("hop"); }
      return;
    }
    owners.set(id, el);
    placeOwner(id);
    el.style.transition = "none";       // snap from the flight transform to the tray one, no tween
    el.style.transform = "";
    el.classList.add("in-tray");
    void el.offsetWidth;
    el.style.transition = "";
    el.tabIndex = 0;
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", `${p.k.word}, ${p.k.sub || p.k.kicker}. Show details`);
    const open = () => showCard(p.k);
    el.addEventListener("click", open);
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); open(); } });
  }

  function placeOwner(id) {
    const el = owners.get(id), s = slots.get(id);
    if (!el || !s) return;
    el.style.setProperty("--x", s.x + "px");
    el.style.setProperty("--y", s.y + "px");
    el.style.setProperty("--s", s.s);
  }

  // flow the tray left to right in rows, all the same height; shrink until everything fits
  function layoutTray() {
    const r = tray.getBoundingClientRect();
    const ox = r.left + scrollX, oy = r.top + scrollY;
    const W = r.width, Hmax = Math.max(r.height, 200), GAP = 10;
    // phones/tablets: the tray grows downward instead of shrinking slips below 44px
    const grow = matchMedia("(max-width: 860px)").matches;
    let H = Math.min(58, W / 4.6);
    let pos, bottom = 0;
    for (let guard = 0; guard < 40; guard++) {
      pos = new Map();
      let x = 0, y = 0;
      for (const id of order) {
        const big = kinds.get(id).big;
        const w = big ? H * 220 / 84 : H * 88 / 64;
        if (x > 0 && x + w > W) { x = 0; y += H + GAP; }
        pos.set(id, { x: ox + x + w / 2, y: oy + y + H / 2, s: big ? H / 84 : H / 64 });
        x += w + GAP;
      }
      bottom = order.length ? y + H : 0;
      if (bottom <= Hmax || H < 24 || (grow && H * 0.93 < 44)) break;
      H *= 0.93;
    }
    tray.style.height = grow && bottom > r.height ? bottom + 12 + "px" : "";
    slots = pos;
    for (const id of owners.keys()) placeOwner(id);
  }

  /* ---------------- firing ---------------- */

  function nextId() {
    shotN += 1;
    if (shotN % 4 === 0 && tagIds.length) return tagIds[tagI++ % tagIds.length];
    return bigIds[bigI++ % bigIds.length];
  }

  function kick() {
    gun.animate(
      [{ transform: "translateX(0)" }, { transform: "translateX(14px)", offset: .22 }, { transform: "translateX(-3px)", offset: .7 }, { transform: "translateX(0)" }],
      { duration: reduce ? 120 : 220, easing: "ease-out" }
    );
  }

  function fire(id) {
    if (!kinds.size) return;
    spawn(id ?? nextId());
    sprayed += 1;
    countEl.textContent = sprayed;
    kick();
  }

  let holdTimer = 0, holdBtn = null;
  function startHold(btn) {
    if (holdTimer) return;
    holdBtn = btn || null;
    holdBtn?.classList.add("pressed");
    gun.classList.add("firing");
    fire();
    holdTimer = setInterval(() => fire(), FIRE_MS);
  }
  function stopHold() {
    if (!holdTimer) return;
    clearInterval(holdTimer); holdTimer = 0;
    holdBtn?.classList.remove("pressed"); holdBtn = null;
    if (!bursting) gun.classList.remove("firing");
  }

  let bursting = 0;
  function burst(ids, gap = BURST_MS) {
    bursting += 1;
    gun.classList.add("firing");
    ids.forEach((id, i) => setTimeout(() => {
      fire(id);
      if (i === ids.length - 1) setTimeout(() => { bursting -= 1; if (!bursting && !holdTimer) gun.classList.remove("firing"); }, 120);
    }, i * gap));
  }

  function cleanUp() {
    stopHold();
    for (const p of flying) p.el.remove();
    flying.clear();
    layer.querySelectorAll(".slip").forEach((el) => { el.classList.add("fade"); setTimeout(() => el.remove(), 320); });
    order = []; owners.clear(); claimed.clear();
    layoutTray();
    sprayed = 0; countEl.textContent = "0";
    hideCard();
  }

  /* ---------------- detail card ---------------- */

  const card = $("#card");
  function showCard(k) {
    paint(k);
    card.style.setProperty("--paper", k.color);
    $("#cardKicker").textContent = k.kicker || k.sub || "";
    $("#cardTitle").textContent = k.title || k.word;
    $("#cardText").textContent = k.text || "";
    $("#cardLinks").innerHTML = (k.links || []).map((l) => {
      const ext = /^https?:/.test(l.url);
      return `<a href="${esc(l.url)}"${ext ? ' target="_blank" rel="noopener"' : ""}>${esc(l.label)} ↗</a>`;
    }).join("");
    card.hidden = false;
    card.style.animation = "none"; void card.offsetWidth; card.style.animation = "";
  }
  function hideCard() { card.hidden = true; }

  /* ---------------- wiring ---------------- */

  const spray = $("#spray");
  spray.addEventListener("pointerdown", (e) => { if (e.button === 0) { e.preventDefault(); startHold(spray); } });
  spray.addEventListener("click", (e) => { if (e.detail === 0) burst(Array.from({ length: 6 }, nextId)); }); // keyboard Enter
  gun.addEventListener("pointerdown", (e) => { if (e.button === 0) { e.preventDefault(); startHold(); } });
  gun.addEventListener("keydown", (e) => { if (e.key === "Enter") burst(Array.from({ length: 6 }, nextId)); });
  ["pointerup", "pointercancel", "blur"].forEach((ev) => addEventListener(ev, stopHold));
  spray.addEventListener("pointerleave", stopHold);
  gun.addEventListener("pointerleave", stopHold);
  gun.addEventListener("contextmenu", (e) => e.preventDefault());

  addEventListener("keydown", (e) => {
    if (e.code === "Space" && !e.target.closest?.("input, textarea, .slip, a")) {
      e.preventDefault();
      if (!e.repeat) startHold(spray);
    }
    if (e.key === "Escape") hideCard();
  });
  addEventListener("keyup", (e) => {
    if (e.code === "Space") {
      if (!e.target.closest?.("input, textarea, .slip, a")) e.preventDefault(); // stop the focused button "clicking" too
      stopHold();
    }
  });

  $("#clean").addEventListener("click", cleanUp);
  $("#cardClose").addEventListener("click", hideCard);

  document.querySelectorAll("[data-group]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    const ids = [...kinds.values()].filter((k) => k.group === a.dataset.group).map((k) => k.id);
    if (!ids.length) return;
    burst(ids);
    showCard(kinds.get(ids[0]));
  }));

  let rz = 0;
  addEventListener("resize", () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(layoutTray); });

  buildKinds().then(() => {
    layoutTray();
    setTimeout(() => burst(Array.from({ length: reduce ? 8 : 20 }, nextId), reduce ? 200 : BURST_MS), 700);
  }).catch((err) => console.error(err));
})();
