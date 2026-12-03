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

  const fullName = (name) => name.replace(/[-_.]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  // short enough for a 220px slip: whole words up to 12 letters, else a clean cut with "…"
  function prettyName(name) {
    const full = fullName(name);
    if (full.length <= 12) return full;
    const words = full.split(/\s+/);
    if (words[0].length > 12) return words[0].slice(0, 11) + "…";
    const joined = words.map((w) => w.replace(/^./, (c) => c.toUpperCase())).join("");
    return joined.length <= 12 ? joined : full.slice(0, 11).trim() + "…";
  }

  const fmtDate = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  async function buildKinds() {
    const cfg = await getJSON("data/portfolio.json");
    if (!cfg) throw new Error("data/portfolio.json missing");
    const gh = await loadRepos(cfg.github);
    const byName = new Map((gh?.repos || []).map((r) => [r.name.toLowerCase(), r]));

    const add = (k) => { kinds.set(k.id, k); (k.big ? bigIds : tagIds).push(k.id); };

    const curated = cfg.slips.map((s) => ({ ...s, big: true, links: [...(s.links || [])] }));
    // a repo already shown anywhere (a slip's "repo", or any github.com/<user>/<repo> link in the data) isn't repeated
    const linked = new Set(curated.filter((s) => s.repo).map((s) => s.repo.toLowerCase()));
    const re = new RegExp(`github\\.com/${cfg.github}/([\\w.-]+)`, "gi");
    for (const m of JSON.stringify(cfg).matchAll(re)) linked.add(m[1].toLowerCase());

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
        word: prettyName(r.name), name: fullName(r.name),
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

    if (gh) {
      const html = `${gh.live ? "live from" : "synced with"} <a href="https://github.com/${esc(cfg.github)}" target="_blank" rel="noopener">GitHub</a> · ${fmtDate(gh.at)}`;
      $("#sync").innerHTML = html;
      $("#sync2").innerHTML = "· " + html;
    }
    // hand out paper colours in order up front, so a slip and its card below always match
    for (const k of kinds.values()) paint(k);
    return cfg;
  }

  /* ---------------- sections below the hero ---------------- */

  const paperAt = (i) => PALETTE[i % (PALETTE.length - 1)]; // skip white for solid cards
  const isExt = (u) => /^https?:/.test(u);
  const linkAttrs = (u) => (isExt(u) ? ' target="_blank" rel="noopener"' : "");
  const chipset = (items) => (items?.length ? `<ul class="chipset">${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "");
  const btns = (links) => (links?.length ? `<div class="btns">${links.map((l) => `<a href="${esc(l.url)}"${linkAttrs(l.url)}>${esc(l.label)} ↗</a>`).join("")}</div>` : "");
  const flow = (steps, color) => `<ol class="flow" style="--paper:${color}">${steps.map((s, i) => `<li><span><b>${String(i + 1).padStart(2, "0")}</b>${esc(s)}</span></li>`).join("")}</ol>`;
  const trophy = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 6h20v12a10 10 0 0 1-20 0z" fill="currentColor" opacity=".9"/><path d="M14 10H6v4a8 8 0 0 0 8 8M34 10h8v4a8 8 0 0 1-8 8" fill="none" stroke="currentColor" stroke-width="3"/><path d="M21 28h6v8h-6zM14 38h20v5H14z" fill="currentColor"/></svg>`;

  function renderSections(cfg) {
    const all = [...kinds.values()];

    // solo projects (hand-written slips)
    const curated = all.filter((k) => k.group === "work" && !k.fromGitHub);
    $("#projects").innerHTML = curated.map((k) => {
      const links = [...(k.links || [])];
      if (k.video) links.push({ label: "Watch demo video", url: k.video });
      return `<article class="proj reveal${k.dark ? " dark" : ""}" style="--paper:${k.color}">
        <div class="proj-slip"><b>${esc(k.word)}</b><i>${esc(k.sub)}</i></div>
        ${k.image ? `<div class="proj-img"><img src="${esc(k.image)}" alt="Screenshot of ${esc(k.title)}" loading="lazy"></div>` : ""}
        <div class="proj-body">
          <p class="meta">${esc(k.kicker)}${k.period ? " · " + esc(k.period) : ""}</p>
          <h3>${esc(k.title)}</h3>
          <p class="txt">${esc(k.text)}</p>
          ${k.impact ? `<p class="impact">${esc(k.impact)}</p>` : ""}
          ${k.pipeline ? `<p class="flow-title">PIPELINE</p>${flow(k.pipeline, k.color)}` : ""}
          ${chipset(k.stack)}
          ${btns(links)}
        </div>
      </article>`;
    }).join("");

    // new repos straight from GitHub
    const fresh = all.filter((k) => k.fromGitHub);
    $("#freshWrap").hidden = !fresh.length;
    $("#fresh").innerHTML = fresh.map((k) => `<article class="mini reveal${k.dark ? " dark" : ""}" style="--paper:${k.color}">
        ${k.sub.startsWith("New") ? '<span class="new-badge">NEW</span>' : ""}
        <p class="meta">${esc(k.kicker.replace(/^Project \d+ · /, ""))}</p>
        <h4>${esc(k.name)}</h4><p>${esc(k.text)}</p>
        <div class="links">${(k.links || []).map((l) => `<a href="${esc(l.url)}"${linkAttrs(l.url)}>${esc(l.label)} ↗</a>`).join("")}</div>
      </article>`).join("");

    // team builds & open source
    $("#team").innerHTML = (cfg.team_projects || []).map((p, i) => {
      const [c, dark] = paperAt(i + 3);
      return `<article class="mini reveal${dark ? " dark" : ""}" style="--paper:${c};--tilt:${i % 2 ? 2 : -2}deg">
        <p class="meta">${esc(p.kind)}</p><h4>${esc(p.name)}</h4><p>${esc(p.text)}</p>${chipset(p.stack)}
        <div class="links">${(p.links || []).map((l) => `<a href="${esc(l.url)}"${linkAttrs(l.url)}>${esc(l.label)} ↗</a>`).join("")}</div>
      </article>`;
    }).join("");

    // experience
    $("#exp").innerHTML = (cfg.experience || []).map((e, i) => {
      const [c, dark] = paperAt(i * 3 + 1);
      return `<article class="exp reveal">
        <div class="exp-side"><span class="period">${esc(e.period)}</span><span class="badge-slip${dark ? " dark" : ""}" style="--paper:${c}">${esc(e.badge)}</span></div>
        <div><h3>${esc(e.role)}</h3><p class="org">${esc(e.org)}</p>
          <ul class="pts">${e.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
          ${e.pipeline ? `<p class="flow-title">AGENTIC WORKFLOW PIPELINE</p>${flow(e.pipeline, c)}` : ""}
          ${chipset(e.stack)}${btns(e.links)}
        </div>
      </article>`;
    }).join("");

    // hackathon wins
    $("#winList").innerHTML = (cfg.wins || []).map((w, i) => {
      const [c, dark] = paperAt(i ? 5 : 1);
      return `<article class="win reveal${dark ? " dark" : ""}" style="--paper:${c};--tilt:${i ? 2 : -2}deg">
        <span class="hole t"></span><span class="hole b"></span>
        <div class="stub">${trophy}<div><div class="place">${esc(w.place)}</div><div class="when">${esc(w.when)}</div></div></div>
        <div class="win-body"><h3>${esc(w.name)}</h3><p class="org">${esc(w.org)}</p>
          <p>${esc(w.text)}</p><p class="deliv"><strong>What I built:</strong> ${esc(w.deliverables)}</p>${btns(w.links)}</div>
      </article>`;
    }).join("");

    // about
    const a = cfg.about || {};
    $("#aboutCopy").innerHTML = (a.paragraphs || []).map((p) => `<p>${esc(p)}</p>`).join("")
      + btns([{ label: "More on GitHub", url: `https://github.com/${cfg.github}` }, { label: "Resume (PDF)", url: cfg.resume }]);
    $("#timeline").innerHTML = (a.timeline || []).map((t, i) => `<li class="reveal" style="--paper:${paperAt(i * 2)[0]}">
        <span class="when">${esc(t.when)}</span><strong>${esc(t.what)}</strong>
        <small>${esc(t.where)}${t.link ? ` · <a href="${esc(t.link)}" target="_blank" rel="noopener">post ↗</a>` : ""}</small></li>`).join("");

    // process steps reuse the process slips
    $("#steps").innerHTML = all.filter((k) => k.group === "process").map((k, i) =>
      `<article class="step reveal${k.dark ? " dark" : ""}" style="--paper:${k.color};--tilt:${i % 2 ? 2 : -2}deg">
        <span class="n">${esc(k.sub.toUpperCase())}</span><h4>${esc(k.word)}</h4><p>${esc(k.text)}</p></article>`).join("");

    // skills as little paper tags
    let n = 0;
    $("#skills").innerHTML = (cfg.skills || []).map((g) => `<div class="skill-row reveal"><span>${esc(g.group)}</span><div class="tags">${
      g.items.map((s) => { const [c, dark] = paperAt(n++); return `<span class="${dark ? "dark" : ""}" style="--paper:${c};--r:${((n * 37) % 5) - 2}deg">${esc(s)}</span>`; }).join("")
    }</div></div>`).join("");

    // reveal on scroll
    const io = "IntersectionObserver" in window ? new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
    }), { rootMargin: "0px 0px -8% 0px" }) : null;
    document.querySelectorAll(".reveal").forEach((el, i) => {
      el.style.transitionDelay = `${(i % 3) * 70}ms`;
      io ? io.observe(el) : el.classList.add("in");
    });
  }

  // In-page links (#work, #wins, …). Smooth-scroll, but never get stuck: if the browser
  // isn't animating (background tab, throttled pane, slow device), jump straight there.
  function goTo(id, smooth = true) {
    const t = id === "top" ? document.body : document.getElementById(id);
    if (!t) return false;
    (t.closest("section, main") || t).querySelectorAll(".reveal").forEach((el) => el.classList.add("in"));
    const goal = id === "top" ? 0 : Math.max(0, t.getBoundingClientRect().top + scrollY - 20);
    const jump = () => {
      const root = document.documentElement;
      root.style.scrollBehavior = "auto";
      scrollTo(0, goal);
      root.style.scrollBehavior = "";
    };
    if (!smooth || reduce) { jump(); return true; }
    scrollTo({ top: goal, behavior: "smooth" });
    // a normal smooth scroll is done well within 900ms; if we're not there by then, it stalled
    setTimeout(() => { if (Math.abs(scrollY - goal) > 4) jump(); }, 900);
    return true;
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
    const id = decodeURIComponent(a.getAttribute("href").slice(1));
    if (id && goTo(id)) {
      e.preventDefault();
      history.pushState(null, "", "#" + id);
    }
  });
  addEventListener("popstate", () => goTo(location.hash.slice(1) || "top", false));

  // copy email + mailto contact form
  $("#copyMail").addEventListener("click", async (e) => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText("meghnamandawra@gmail.com"); b.firstChild.textContent = "Copied!"; }
    catch { b.firstChild.textContent = "Select it ↖"; }
    setTimeout(() => (b.firstChild.textContent = "Copy"), 1800);
  });
  $("#form").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const subject = encodeURIComponent(`Portfolio message from ${f.get("name")}`);
    const body = encodeURIComponent(`Name: ${f.get("name")}\nEmail: ${f.get("email")}\n\n${f.get("message")}`);
    location.href = `mailto:meghnamandawra@gmail.com?subject=${subject}&body=${body}`;
    $("#formNote").textContent = "Your email app should open now with the message ready to send.";
  });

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

  buildKinds().then((cfg) => {
    renderSections(cfg);
    // opened with a link like …/#wins: the sections only exist now, so jump there again
    if (location.hash.length > 1) goTo(decodeURIComponent(location.hash.slice(1)), false);
    layoutTray();
    setTimeout(() => burst(Array.from({ length: reduce ? 8 : 20 }, nextId), reduce ? 200 : BURST_MS), 700);
  }).catch((err) => console.error(err));
})();
