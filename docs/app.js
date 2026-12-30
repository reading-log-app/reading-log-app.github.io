// Reading Log: scelta (home, Books, Long-form, Newsletters), preparazione (durata e ascolto),
// sessione in corso, fine sessione con la riga del log aperta in Obsidian (Advanced URI).
// I dati arrivano dal Worker; la chiave personale si imposta una volta aprendo
// https://reading-log-app.github.io/#key=... e resta nel localStorage del dispositivo.

const API = "https://reading-log.ivana-dicarlo.workers.dev";
// versione mostrata in home; uguale al ?v= di app.js e app.css in index.html
const VERSION = "2026.12.30b";
const SOURCES = [
  { id:"books", title:"Books", color:"#3a3a3c", grad:"#1c1c1e" },
  { id:"longform", title:"Long-form", color:"#c2562e", grad:"#8f3517", label:"Long-form article",
    url:"https://read.readwise.io/filter/in%3Ainbox%20AND%20category%3Aarticle%20AND%20tag__not%3Aavvelenata" },
  { id:"newsletters", title:"Newsletters", color:"#2f5fd0", grad:"#1d3c8c", label:"Newsletter",
    url:"https://read.readwise.io/filter/in%3Ainbox%20AND%20category%3Aemail" },
  { id:"deepstash", title:"Deepstash", color:"#2f7d5c", grad:"#1b4d38", sub:"App", label:"Deepstash" },
  { id:"paladin", title:"Paladin", color:"#d98a0b", grad:"#9c5a00", sub:"App", label:"Paladin" },
  { id:"podcast", title:"Podcast / video", color:"#4a5568", grad:"#2a313d", sub:"Informative", label:"Podcast / Informative video" },
  { id:"bible", title:"Bible", color:"#9a7b3c", grad:"#5e4a22", sub:"Daily reading", label:"Bibbia" },
];
// i tre siti di Ivana: passano dalla preparazione come le altre voci, Start apre il sito; icone copiate dai siti in docs/sites
const SITES = [
  { id:"anthology", label:"Anthology", site:true, title:"Anthology", url:"https://anthology-lab.github.io", icon:"sites/anthology.png", color:"#3a3a3c", grad:"#141414" },
  { id:"soul", label:"Soul", site:true, title:"Soul", url:"https://thesouldevotional.github.io", icon:"sites/soul.png", color:"#2a7350", grad:"#164430" },
  { id:"thinkingcapsules", label:"Thinking Capsules", site:true, title:"Thinking Capsules", url:"https://thinkingcapsules.github.io", icon:"sites/thinkingcapsules.png", color:"#2f4f99", grad:"#1a2d5e" },
];
// dalla webapp sulla Home di iOS un link _blank si apre in un browser interno che sospende l'app
// (il timer non parte): i siti si aprono in Chrome, il browser di default, con il suo schema
const homeApp = navigator.standalone === true;
const siteHref = url => homeApp ? url.replace(/^https:\/\//, "googlechromes://") : url;
const siteAttrs = url => homeApp ? `href="${esc(siteHref(url))}"` : `href="${esc(url)}" target="_blank" rel="noopener"`;
function openSite(url) { if (homeApp) location.href = siteHref(url); else window.open(url, "_blank", "noopener"); }

const LISTS = ["books", "longform", "newsletters"]; // tessere che aprono una pagina elenco
const DURATIONS = [10, 15, 20, 30, 45, 60, 90, 120];
const SILENCE = "No music or audio", AUDIO = "Audiobook / Podcast";
const PAGE = 40;
// il sistema dei tre libri della reading list di Ivana (uno per imparare, uno per sentire, uno per i principi)
// più il libro del mese del book club 2027; short è il nome nelle caselle della home
const SYSTEMS = [{ id:"learn", title:"One to learn", short:"Learn", emoji:"🎓", color:"#2f5fd0" }, { id:"feel", title:"One to feel", short:"Feel", emoji:"🫀", color:"#b23a5b" },
  { id:"principles", title:"One for principles", short:"Principles", emoji:"🕊️", color:"#9a7b3c" }, { id:"bookclub", title:"Book club 2027", short:"Book club", emoji:"👥", color:"#2f7d5c" }];

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const json = k => { try { return JSON.parse(store.get(k) || "null"); } catch { return null; } };
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
const ICON = {
  refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>`,
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/></svg>`,
  back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>`,
};

// ---------- key ----------
(function takeKey() {
  const m = location.hash.match(/key=([a-f0-9]+)/);
  if (m) { store.set("rl_key", m[1]); history.replaceState(null, "", location.pathname); }
})();
const KEY = store.get("rl_key");

// ---------- state ----------
// view: home | books | longform | newsletters | setup | pick | session | finish | stats | challenge
const S = {
  lib: json("rl_library"), sessions: json("rl_sessions") || [], config: json("rl_config"),
  view: "home", pick: null, setup: null, fin: null, shown: PAGE, loading: false, error: null,
  run: json("rl_session"), // sessione in corso, sopravvive alla chiusura dell'app
  sp: json("rl_spotify"), // { connected, playlists }
  spSel: json("rl_sp_sel") || [], // id delle playlist da mostrare
  picking: null, // copia della selezione mentre si sceglie
  stats: null, // { from, to, month } periodo della pagina Stats (date ISO; month = "YYYY-MM" se è un mese intero)
  custom: false, // in Stats si vedono le date Da/A
  undo: null, // sessione appena annullata, recuperabile per qualche secondo: { run, fin, view, timer }
  goals: json("rl_goals"), // challenge di Literal
  systems: json("rl_systems") || {}, // { idLibro: "learn" | "feel" | "principles" }, uguale su tutti i dispositivi
  sysPick: null, // voce del sistema per cui si sta scegliendo il libro
};

const call = (path, body) => fetch(API + path, {
  method: body ? "POST" : "GET", keepalive: !!body, cache: "no-store",
  headers: { Authorization: `Bearer ${KEY}`, ...(body ? { "Content-Type": "application/json" } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

async function load(refresh = false) {
  S.loading = true; S.error = null; render();
  try {
    const [r, rs, rc, ry] = await Promise.all([call(`/api/library${refresh ? "?refresh=1" : ""}`), call("/api/sessions"), call("/api/config"), call("/api/systems")]);
    if (r.status === 401) throw new Error("This device has no valid key.");
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
    S.lib = d; store.set("rl_library", JSON.stringify(d));
    if (ry.ok) { S.systems = await ry.json(); store.set("rl_systems", JSON.stringify(S.systems)); }
    if (rs.ok) { S.sessions = await rs.json(); store.set("rl_sessions", JSON.stringify(S.sessions)); }
    if (rc.ok) { S.config = await rc.json(); store.set("rl_config", JSON.stringify(S.config)); pushSubscribe(false); }
    loadSpotify(refresh);
    loadGoals(refresh);
  } catch (e) {
    // fetch fallisce con TypeError quando manca la rete
    S.error = e instanceof TypeError ? (S.lib ? "Offline: showing what's saved on this device." : "Offline, and nothing is saved on this device yet.")
      : e.message || "Could not load your library.";
  }
  S.loading = false; render();
}

async function loadSpotify(refresh) {
  try {
    const [r, rs] = await Promise.all([call(`/api/spotify/playlists${refresh ? "?refresh=1" : ""}`), call("/api/spotify/selection")]);
    if (rs.ok) { S.spSel = await rs.json(); store.set("rl_sp_sel", JSON.stringify(S.spSel)); }
    if (r.ok) { S.sp = await r.json(); store.set("rl_spotify", JSON.stringify(S.sp)); }
    render();
  } catch {}
}

// ---------- helpers ----------
const pad = n => String(n).padStart(2, "0");
const hhmm = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const today = () => new Date().toLocaleDateString("en-GB", { weekday:"long", day:"numeric", month:"long" });
const shortDate = s => new Date(s + "T12:00").toLocaleDateString("en-GB", { day:"numeric", month:"short" });
const norm = s => (s || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
const srcSub = s => s.id === "books" ? `${S.lib?.books.length ?? "–"} in progress`
  : s.id === "longform" ? `${S.lib?.longform.count ?? "–"} in Reader`
  : s.id === "newsletters" ? `${S.lib?.newsletters.count ?? "–"} in Reader` : s.sub;
const cover = (b, cls = "") => b.cover ? `<img loading="lazy" src="${esc(b.cover)}" alt="" class="${cls}">` : `<div class="noc ${cls}">${esc(b.title)}</div>`;

// le righe del log hanno il titolo come lo scrive Ivana ("Francesco (Barbero)"): abbinamento al libro per inizio del titolo
function bookOf(label) {
  const k = norm(label.replace(/\s*\(.*$/, ""));
  if (k.length < 4 || !S.lib) return null;
  return S.lib.books.find(b => { const t = norm(b.title); return t.startsWith(k) || k.startsWith(t); }) || null;
}
const lastFor = label => [...S.sessions].reverse().find(x => x.label === label);
function bookLabel(b) {
  const prev = [...S.sessions].reverse().find(x => bookOf(x.label)?.id === b.id);
  if (prev) return prev.label;
  const surname = (b.author || "").split(",")[0].trim().split(" ").pop();
  return surname ? `${b.title} (${surname})` : b.title;
}

function pickInfo(p) {
  if (p.kind === "book") {
    const b = S.lib?.books.find(x => x.id === p.id); if (!b) return null;
    return { title:b.title, by:b.author, img:b.cover, url:b.readerUrl, label:bookLabel(b), book:true };
  }
  const s = SOURCES.find(x => x.id === p.id) || SITES.find(x => x.id === p.id);
  return { title:s.title, by:s.site ? "Read online" : srcSub(s), url:s.url || null, label:s.label, src:s, site:!!s.site };
}

function recentBooks() {
  const seen = new Set(), out = [];
  for (const x of [...S.sessions].reverse()) {
    const b = bookOf(x.label);
    if (!b || seen.has(b.id)) continue;
    seen.add(b.id);
    if (!x.finished) out.push({ b, x });
    if (out.length === 8) break;
  }
  return out;
}

// libro in alto per ogni voce del sistema: se ce ne sono più d'uno, quello letto più di recente
function systemBook(sys) {
  const books = (S.lib?.books || []).filter(b => S.systems[b.id] === sys);
  if (books.length < 2) return books[0] || null;
  for (const x of [...S.sessions].reverse()) { const b = bookOf(x.label); if (b && books.includes(b)) return b; }
  return books[0];
}
function setSystem(id, sys) {
  if (sys) S.systems[id] = sys; else delete S.systems[id];
  store.set("rl_systems", JSON.stringify(S.systems));
  call("/api/systems", { id, sistema: sys || null }).catch(() => {});
}

// le musiche del log sono nomi scritti a mano, spesso di playlist che non esistono più:
// finché non c'è Spotify restano solo le due voci fisse più "Other…"
const musicOptions = () => [SILENCE, AUDIO];

// ---------- views ----------
const backBtn = () => `<button class="bk" data-act="back" aria-label="Back">${ICON.back}</button><button class="bk hm" data-act="home" aria-label="Home">${ICON.home}</button>`;
const art = s => `<div class="art" style="background:linear-gradient(160deg, ${s.color}cc, ${s.grad})">${s.title.replace("-", "-<br>").replace(" / ", " /<br>")}</div>`;

function home() {
  const lib = S.lib, recent = lib ? recentBooks() : [];
  const run = S.run;
  return `
    <header class="head"><div><h1>Reading Log</h1><div class="sub">v${VERSION} · ${today()}</div></div>
      <button class="refresh ${S.loading ? "spin" : ""}" data-act="refresh" aria-label="Refresh">${ICON.refresh}</button></header>
    ${S.error ? `<div class="err">${esc(S.error)}</div>` : ""}
    ${run ? `<button class="now" data-act="session"><span>Reading now</span><b class="clamp2">${esc(run.title)}</b><small>Until ${hhmm(run.endAt)}</small></button>` : ""}
    ${lib ? `<div class="sys">${SYSTEMS.map(y => { const b = systemBook(y.id); return b
      ? `<button data-book="${esc(b.id)}"><div class="k">${y.short}</div>${cover(b)}<div class="t clamp2">${esc(b.title)}</div><div class="a">${esc(b.author)}</div></button>`
      : `<button data-sys="${y.id}"><div class="k">${y.short}</div><div class="empty">Choose</div></button>`; }).join("")}</div>` : ""}
    ${recent.length ? `<div class="sec">Continue Reading${recent.length > 1 ? `<span class="arr"><button class="mini" data-act="up-prev" aria-label="Previous" disabled>${ICON.back}</button><button class="mini nx" data-act="up-next" aria-label="Next">${ICON.back}</button></span>` : ""}</div><div class="up">${recent.map(({ b, x }) => `
      <button class="card" data-book="${esc(b.id)}"><div class="blur" style="background-image:url('${esc(b.cover || "")}')"></div>
        <div class="in">${cover(b)}<div><div class="k">Last read · ${shortDate(x.date)}</div><div class="t clamp2">${esc(b.title)}</div><div class="a">${esc(b.author)}</div></div></div>
        <div class="last">${x.minutes} min${x.music && x.music !== SILENCE ? ` · ${esc(x.music)}` : ""}</div></button>`).join("")}</div>` : ""}
    <div class="sec">From Reader &amp; more</div>
    <div class="tiles">${SOURCES.filter(s => s.id !== "books").map(s => `<button class="tile" data-src="${s.id}" style="background:linear-gradient(160deg, ${s.color}, ${s.grad})">${s.title}<small>${esc(srcSub(s) || "")}</small></button>`).join("")}</div>
    <div class="sec">Read online</div>
    <div class="tiles">${SITES.map(x => `<button class="tile site" data-src="${x.id}" style="background:linear-gradient(160deg, ${x.color}, ${x.grad})"><span><img src="${x.icon}" alt="">${x.title}</span><small>Read online</small></button>`).join("")}</div>
    <div class="sec">Your reading</div>
    <div class="tiles">
      <button class="tile" data-act="stats" style="background:linear-gradient(160deg, #6b5b95, #3f335e)">Stats<small>${monthName(ymOf(new Date()))}</small></button>
      <button class="tile" data-act="challenge" style="background:linear-gradient(160deg, #94690c, #523a04)">Challenge<small>${S.goals?.[0] ? `${S.goals[0].progress} of ${S.goals[0].target} · ${S.goals[0].end.slice(0, 4)}` : "Literal"}</small></button></div>
    <div class="sec">Currently Reading <small>${lib ? lib.books.length : ""}</small></div>
    <div class="grid">${lib ? lib.books.map(b => `<button data-book="${esc(b.id)}">${cover(b)}<div class="t clamp2">${esc(b.title)}</div><div class="a">${esc(b.author)}</div></button>`).join("")
      : Array.from({ length: 9 }, () => `<div><div class="skel" style="aspect-ratio:2/3"></div></div>`).join("")}</div>
    ${S.undo ? `<div class="toast"><span>Session discarded</span><button data-act="undo">Undo</button></div>` : ""}`;
}

function listPage(id) {
  const src = SOURCES.find(s => s.id === id);
  const head = sub => `
    <div class="show"><div class="bg" style="background:linear-gradient(160deg, ${src.color}, ${src.grad})"></div>
      ${backBtn()}${art(src)}<h1>${src.title}</h1><div class="s">${sub}</div>
      ${id !== "books" ? `<button class="cta light" data-src-start="${id}">Start</button>` : ""}</div>`;
  if (id === "books") {
    const books = S.lib?.books || [];
    return head(`${books.length} in progress · tap a book to start`) + books.map(b => `<button class="ep book" data-book="${esc(b.id)}">
        ${b.cover ? `<img loading="lazy" src="${esc(b.cover)}" alt="">` : `<div class="ph">${esc(b.title[0])}</div>`}
        <div><div class="d">${esc(b.source)}</div><div class="t clamp2">${esc(b.title)}</div><div class="m">${esc(b.author)}</div></div></button>`).join("");
  }
  const list = S.lib?.[id];
  const items = list ? list.items.slice(0, S.shown) : [];
  return head(list ? `${list.count} to read · Reader` : "") + items.map(d => `<div class="ep">
        ${d.image ? `<img loading="lazy" src="${esc(d.image)}" alt="">` : `<div class="ph">${esc((d.site || d.author || "?")[0])}</div>`}
        <div><div class="d">${esc(d.site || d.author || "")}</div><div class="t clamp2">${esc(d.title)}</div>
        <div class="m">${d.minutes ? `${d.minutes} min read` : ""}${d.author && d.site ? ` · ${esc(d.author)}` : ""}</div></div></div>`).join("")
    + (list && list.items.length > S.shown ? `<button class="more" data-act="more">Show more</button>` : "");
}

function hero(it) {
  return it.book
    ? `<div class="hero">${it.img ? `<img src="${esc(it.img)}" alt="" class="hcover">` : `<div class="noc hcover">${esc(it.title)}</div>`}`
    : `<div class="hero">${art(it.src)}`;
}

function setupPage() {
  const it = pickInfo(S.pick); if (!it) return "";
  const st = S.setup, music = musicOptions();
  const canPush = "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
  const startAttrs = `data-act="start" class="cta"`;
  return `
    <div class="page">${backBtn()}
      ${hero(it)}<h1 class="clamp2">${esc(it.title)}</h1><div class="by">${esc(it.by || "")}</div></div>
      <div class="lbl">Started</div>
      <div class="chips"><button class="chip ${st.start ? "" : "on"}" data-act="start-now">Now</button>
        <input type="time" id="startTime" class="chip time ${st.start ? "on" : ""}" value="${st.start || hhmm(Date.now())}"></div>
      <div class="lbl">Duration</div>
      <div class="chips">${DURATIONS.map(m => `<button class="chip ${st.minutes === m ? "on" : ""}" data-min="${m}">${m} min</button>`).join("")}</div>
      ${it.book ? `<div class="lbl">System</div><div class="chips">${SYSTEMS.map(y => `<button class="chip ${S.systems[S.pick.id] === y.id ? "on" : ""}" data-set-sys="${y.id}">${y.title}</button>`).join("")}</div>` : ""}
      ${it.book ? `<label class="tog"><input type="checkbox" id="setPaper" ${st.paper ? "checked" : ""}> Paper book</label>` : ""}
      <div class="lbl">Listening</div>
      <div class="chips">${music.map(m => `<button class="chip ${st.music === m && !st.other && !st.pl ? "on" : ""}" data-music="${esc(m)}">${m === SILENCE ? "Silence" : esc(m)}</button>`).join("")}
        <button class="chip ${st.other ? "on" : ""}" data-act="other">Other…</button></div>
      ${S.sp?.connected && !shownPlaylists().length ? `<button class="note" data-act="sp-pick">Choose the Spotify playlists to show here</button>` : ""}
      ${S.sp?.connected && shownPlaylists().length ? `<div class="lbl">Spotify playlists <button class="mini txt" data-act="sp-pick">Edit</button></div>
        <div class="pls">${shownPlaylists().map(p => `<button class="pl ${st.pl?.id === p.id ? "on" : ""}" data-pl="${esc(p.id)}">
          ${p.image ? `<img loading="lazy" src="${esc(p.image)}" alt="">` : `<div class="ph"></div>`}<span class="clamp2">${esc(p.name)}</span></button>`).join("")}</div>
        <div class="note off">Open Spotify on this device before you start, so the music plays here.</div>` : ""}
      ${!S.sp?.connected ? `<button class="note" data-act="sp-login">Connect Spotify to pick a playlist</button>` : ""}
      ${st.other ? `<input class="field" id="otherMusic" placeholder="Playlist or album" value="${esc(st.otherText || "")}" autocomplete="off">` : ""}
      ${canPush && Notification.permission === "default" ? `<button class="note" data-act="notify">Turn on the alert for when time is up</button>` : ""}
      ${canPush && Notification.permission === "denied" ? `<div class="note off">Notifications are blocked in the iPhone settings for this app.</div>` : ""}
      <div class="dock">${it.site ? `<button data-site-start="1" class="cta">Start · open site</button>` : it.url && !st.paper ? `<a href="${esc(it.url)}" target="_blank" rel="noopener" ${startAttrs}>Start · open in Reader</a>` : `<button ${startAttrs}>Start</button>`}
        <div class="hint">${st.start ? `From ${st.start} · ` : ""}Until ${hhmm(setupStart(st) + st.minutes * 60000)}</div></div>
    </div>`;
}

// scelta del libro per una voce del sistema, fra quelli in lettura
function sysPage() {
  const y = SYSTEMS.find(x => x.id === S.sysPick), all = S.lib?.books || [];
  // per il book club i libri col tag bookclub2027 in Reader; se non ce n'è nessuno, tutti
  const club = y.id === "bookclub" ? all.filter(b => b.bookclub) : [];
  const books = club.length ? club : all;
  return `<div class="page pickhead">${backBtn()}<h1 class="big">${y.title}</h1><div class="by">${club.length ? "Books tagged bookclub2027 in Reader" : "Tap the book you are reading for this"}</div></div>
    <div class="grid">${books.map(b => `<button data-sys-book="${esc(b.id)}" class="${S.systems[b.id] === y.id ? "on" : ""}">${cover(b)}<div class="t clamp2">${esc(b.title)}</div><div class="a">${esc(b.author)}</div></button>`).join("")}</div>`;
}

// nell'ordine della selezione, che è l'ordine scelto da Ivana
const shownPlaylists = () => S.spSel.map(id => (S.sp?.playlists || []).find(p => p.id === id)).filter(Boolean);

function pickPage() {
  const sel = S.picking, all = S.sp?.playlists || [];
  const row = p => `<button class="ep pick ${sel.includes(p.id) ? "on" : ""}" data-pick="${esc(p.id)}">
      <img loading="lazy" src="${esc(p.image || "")}" alt=""><div><div class="t clamp2">${esc(p.name)}</div><div class="m">${p.mine ? "Yours" : "Saved"}</div></div>
      <span class="ck">${sel.includes(p.id) ? "✓" : ""}</span></button>`;
  return `
    <div class="page pickhead">${backBtn()}<h1 class="big">Playlists</h1>
      <div class="by">${sel.length} selected · shown when you start a session</div>
      <button class="cta" data-act="pick-save">Done</button>
      <button class="link center-link" data-act="sp-refresh">Reload from Spotify</button></div>
    ${all.map(row).join("")}`;
}

function sessionPage() {
  const r = S.run, now = Date.now();
  const done = Math.min(r.minutes, Math.floor((now - r.startAt) / 60000));
  const pct = Math.min(100, (now - r.startAt) / (r.endAt - r.startAt) * 100);
  const it = r.book ? { book:true, img:r.img, title:r.title } : { src:[...SOURCES, ...SITES].find(s => s.id === r.pick.id), title:r.title };
  return `
    <div class="page">
      ${hero(it)}<div class="k">Reading</div><h1 class="clamp2">${esc(r.title)}</h1>
        <div class="until">Until ${hhmm(r.endAt)}</div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <div class="by">${done} of ${r.minutes} min · ${r.music === SILENCE ? "Silence" : esc(r.music)}</div></div>
      ${r.pl && r.spotify === "pending" ? `<div class="hint">Starting Spotify…</div>` : ""}
      ${r.pl && r.spotify === "ok" ? `<div class="hint">Playing on ${esc(r.device || "Spotify")}</div>` : ""}
      ${r.pl && r.spotify && !["ok", "pending"].includes(r.spotify) ? `<a class="note" href="${esc(r.pl.url)}" target="_blank" rel="noopener">Spotify didn't start (open the Spotify app first). Open the playlist</a>` : ""}
      ${r.url ? `<a class="cta" ${r.site ? siteAttrs(r.url) : `href="${esc(r.url)}" target="_blank" rel="noopener"`}>Back to ${r.site ? "site" : "Reader"}</a>` : ""}
      <button class="cta ${r.url ? "ghost" : ""}" data-act="finish">Finished early</button>
      <div class="row2"><button class="link" data-act="home">Home</button><button class="link" data-act="cancel">Cancel session</button></div>
    </div>`;
}

function logLine(f) {
  return `🗓️ [[${f.date}]] • ${f.time} • 🕛 ${f.minutes} minutes ↳ 📖 ${f.label} ↳ 🎧 ${f.music}${f.system ? ` ↳ ${SYSTEMS.find(y => y.id === f.system)?.emoji || ""} ${f.system}` : ""}${f.paper ? " ↳ 📄 paper" : ""}${f.finished ? " ↳ finished ✅" : ""}`;
}
function obsidianLink(line) {
  const vault = S.config?.vault; if (!vault) return null;
  return `obsidian://adv-uri?vault=${encodeURIComponent(vault)}&filepath=${encodeURIComponent("logs/reading-log.md")}&mode=append&data=${encodeURIComponent(line)}`;
}

function finishPage() {
  const r = S.run, f = S.fin, line = logLine(f), link = obsidianLink(line);
  return `
    <div class="page">
      <h1 class="big">Did you finish?</h1>
      <div class="by">${esc(r.title)} · started ${f.time}</div>
      <div class="lbl">Minutes read</div>
      <div class="stepper"><button data-step="-5">−</button><input id="finMin" type="number" inputmode="numeric" min="1" value="${f.minutes}"><button data-step="5">+</button></div>
      <div class="lbl">Title in the log</div>
      <input class="field" id="finLabel" value="${esc(f.label)}" autocomplete="off">
      ${r.book ? `<label class="tog"><input type="checkbox" id="finPaper" ${f.paper ? "checked" : ""}> Paper book</label>` : ""}
      ${r.book ? `<label class="tog"><input type="checkbox" id="finDone" ${f.finished ? "checked" : ""}> I finished the book</label>` : ""}
      <div class="lbl">Line</div>
      <div class="line" id="finLine">${esc(line)}</div>
      ${link ? `<a class="cta" id="finSave" href="${esc(link)}" data-act="save">Save to log</a>` : `<div class="err">Vault name missing: reload the app.</div>`}
      <div class="row2"><button class="link" data-act="keep">Keep reading</button><button class="link" data-act="cancel">Discard</button></div>
    </div>`;
}

function render() {
  const app = document.getElementById("app");
  if (!KEY) {
    // l'app aggiunta alla Home ha un archivio separato da Safari: la chiave si può incollare qui
    app.innerHTML = `<div class="center"><div><img src="icon.svg" alt=""><h1>Reading Log</h1><p>Paste your setup link to connect this device.</p>
      <form id="keyform" class="keyform"><input name="k" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://reading-log-app.github.io/#key=…"><button>Connect</button></form></div></div>`;
    document.getElementById("keyform").addEventListener("submit", e => {
      e.preventDefault();
      const m = e.target.k.value.match(/([a-f0-9]{48})/);
      if (!m) return;
      store.set("rl_key", m[1]); location.reload();
    });
    return;
  }
  const v = S.view;
  app.innerHTML = v === "home" ? home() : LISTS.includes(v) ? listPage(v)
    : v === "sys" && S.sysPick ? sysPage()
    : v === "stats" && S.stats ? statsPage() : v === "challenge" ? challengePage()
    : v === "setup" ? setupPage() : v === "pick" && S.picking ? pickPage() : v === "session" && S.run ? sessionPage() : v === "finish" && S.run ? finishPage() : home();
  upArrows();
}

// ---------- stats ----------
// stessi numeri del blocco dataviewjs in logs/reading-log.md; per un mese intero la media
// giornaliera divide per i giorni del mese (come in Obsidian), per un periodo libero per i suoi giorni
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ymOf = d => iso(d).slice(0, 7);
const monthName = ym => new Date(ym + "-15T12:00").toLocaleDateString("en-GB", { month:"long", year:"numeric" });
const lastDay = ym => iso(new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0));
const monthRange = ym => ({ month: ym, from: ym + "-01", to: lastDay(ym) });
const dayCount = (a, b) => Math.round((new Date(b + "T12:00") - new Date(a + "T12:00")) / 864e5) + 1;
function statMonths() {
  const first = S.sessions.reduce((m, x) => x.date < m ? x.date : m, iso(new Date())).slice(0, 7);
  const out = [];
  for (let ym = ymOf(new Date()); ym >= first; ) {
    out.push(ym);
    const d = new Date(ym + "-15T12:00"); d.setMonth(d.getMonth() - 1); ym = ymOf(d);
  }
  return out; // dal più recente
}
// colore di una voce del log: le voci fisse hanno il colore della loro tessera, i libri una tinta dal titolo
const BOOK_HUES = ["#6b5b95", "#c2562e", "#2f7d5c", "#2f5fd0", "#9a7b3c", "#b23a5b", "#3a8fa3", "#7a6a2e"];
function labelColor(label) {
  const src = [...SOURCES, ...SITES].find(x => x.label && (label === x.label || label.startsWith(x.label + " ")));
  if (src) return src.color;
  let h = 0; for (const c of label) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return BOOK_HUES[h % BOOK_HUES.length];
}
const fmtMin = m => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`;
const sumMin = list => list.reduce((n, x) => n + (+x.minutes || 0), 0);

function statsPage() {
  const st = S.stats, months = statMonths(), i = months.indexOf(st.month);
  const list = S.sessions.filter(x => x.date >= st.from && x.date <= st.to);
  const minutes = sumMin(list);
  const days = new Set(list.map(x => x.date)).size;
  const per = {}; list.forEach(x => per[x.label] = (per[x.label] || 0) + (+x.minutes || 0));
  const titles = Object.entries(per).sort((a, b) => b[1] - a[1]);
  const span = st.month && st.month === ymOf(new Date()) ? dayCount(st.from, lastDay(st.month)) : dayCount(st.from, st.to);
  const finished = list.filter(x => x.finished);
  const paperMin = sumMin(list.filter(x => x.paper));
  // minuti per voce del sistema; le sessioni salvate prima del 2026-12-22 non hanno il campo e prendono il sistema attuale del libro
  const sysOf = x => x.system || S.systems[bookOf(x.label)?.id] || null;
  const bySys = [...SYSTEMS, { id:null, short:"Outside the system", color:"#8e8e93" }]
    .map(y => ({ ...y, m: sumMin(list.filter(x => sysOf(x) === y.id)) })).filter(y => y.m);
  const sysMax = Math.max(1, ...bySys.map(y => y.m));
  const card = (emoji, k, v, color, sub = "") => `<div class="scard" style="--c:${color}"><div class="se">${emoji}</div><div class="sv">${v}</div><div class="sk">${k}</div>${sub ? `<div class="ss">${sub}</div>` : ""}</div>`;

  // minuti per giorno del periodo (fino a 62 giorni; oltre, per mese)
  let chart = "";
  const nDays = dayCount(st.from, st.to);
  if (list.length && nDays <= 62) {
    const byDay = {}; list.forEach(x => (byDay[x.date] = byDay[x.date] || []).push(x));
    const max = Math.max(...Object.values(byDay).map(sumMin));
    const cols = [];
    for (let d = new Date(st.from + "T12:00"), k = 0; k < nDays; k++, d.setDate(d.getDate() + 1)) {
      const day = iso(d), xs = byDay[day] || [];
      const segs = xs.map(x => `<i style="height:${(+x.minutes || 0) / max * 100}%;background:${labelColor(x.label)}"></i>`).join("");
      cols.push(`<div class="dc" title="${shortDate(day)} · ${sumMin(xs)} min">${segs}</div>`);
    }
    chart = `<div class="lbl">Minutes per day <small>max ${fmtMin(max)}</small></div>
      <div class="chart days" style="--n:${nDays}">${cols.join("")}</div>
      <div class="axis"><span>${shortDate(st.from)}</span><span>${shortDate(st.to)}</span></div>`;
  }

  // ultimi 12 mesi, il mese scelto evidenziato; si tocca una barra per andarci
  const last = months.slice(0, 12).reverse();
  const mins = last.map(m => sumMin(S.sessions.filter(x => x.date.startsWith(m))));
  const mmax = Math.max(1, ...mins);
  const year = `<div class="lbl">Month by month</div>
    <div class="chart months">${last.map((m, k) => `<button class="mc ${m === st.month ? "on" : ""}" data-month="${m}"><span class="mv">${mins[k] ? Math.round(mins[k] / 60) + "h" : ""}</span><i style="height:${mins[k] / mmax * 100}%"></i><span class="ml">${new Date(m + "-15T12:00").toLocaleDateString("en-GB", { month:"narrow" })}</span></button>`).join("")}</div>`;

  return `
    <div class="page stats">${backBtn()}<h1 class="big">Stats</h1>
      <div class="mnav">
        <button class="mini" data-act="m-prev" ${st.month && i < months.length - 1 ? "" : "disabled"} aria-label="Previous month">${ICON.back}</button>
        <b>${st.month ? monthName(st.month) : `${shortDate(st.from)} – ${shortDate(st.to)}`}</b>
        <button class="mini nx" data-act="m-next" ${st.month && i > 0 ? "" : "disabled"} aria-label="Next month">${ICON.back}</button></div>
      ${S.custom || !st.month ? `<div class="row2 dates"><input class="field" type="date" id="stFrom" value="${st.from}" max="${iso(new Date())}"><input class="field" type="date" id="stTo" value="${st.to}" max="${iso(new Date())}"></div>`
        : `<button class="link center-link" data-act="custom">Custom range</button>`}
      <div class="scards">
        ${card("⌛", "Total time", fmtMin(minutes), "#6b5b95", `${minutes} minutes${paperMin ? ` · ${fmtMin(paperMin)} on paper` : ""}`)}
        ${card("🗓️", "Days logged", days, "#2f7d5c", `of ${span}`)}
        ${card("🧮", "Daily average", `${Math.round(minutes / span)} min`, "#2f5fd0")}
        ${card("📖", "Titles logged", titles.length, "#c2562e")}
        ${card("📚", "Books finished", finished.length, "#9a7b3c", finished.map(x => esc(x.label)).join(" · "))}
        ${card("⏱️", "Sessions", list.length, "#3a8fa3", list.length ? `${Math.round(minutes / list.length)} min each` : "")}</div>
      ${chart}
      ${bySys.length ? `<div class="lbl">By system</div><div class="tbars">${bySys.map(y => `<div class="tb"><div class="tt"><span>${esc(y.short)}</span><b>${fmtMin(y.m)} · ${Math.round(y.m / minutes * 100)}%</b></div><div class="tr"><i style="width:${y.m / sysMax * 100}%;background:${y.color}"></i></div></div>`).join("")}</div>` : ""}
      ${titles.length ? `<div class="lbl">By title</div><div class="tbars">${titles.map(([t, m]) => `<div class="tb"><div class="tt"><span>${esc(t)}</span><b>${fmtMin(m)}</b></div><div class="tr"><i style="width:${m / titles[0][1] * 100}%;background:${labelColor(t)}"></i></div></div>`).join("")}</div>` : `<div class="hint">No sessions in this period.</div>`}
      ${year}
    </div>`;
}
function openStats() { S.stats = monthRange(ymOf(new Date())); S.custom = false; go("stats"); }
// se una data scavalca l'altra, l'altra la segue
function setStats(from, to, moved) {
  if (!from || !to) return;
  if (from > to) moved === "from" ? to = from : from = to;
  const ym = from.slice(0, 7);
  S.stats = from === ym + "-01" && to === lastDay(ym) ? monthRange(ym) : { month: null, from, to };
  render();
}

// ---------- challenge di Literal ----------
async function loadGoals(refresh = false) {
  try {
    const r = await call(`/api/literal/goals${refresh ? "?refresh=1" : ""}`);
    if (r.ok) { S.goals = await r.json(); store.set("rl_goals", JSON.stringify(S.goals)); }
  } catch {}
  if (S.view === "challenge" || S.view === "home") render();
}
function challengePage() {
  const goals = S.goals;
  if (!goals) return `<div class="page">${backBtn()}<h1 class="big">Challenge</h1><div class="hint">Loading from Literal…</div></div>`;
  const now = Date.now();
  return `<div class="page">${backBtn()}<h1 class="big">Challenge</h1><div class="by">Reading goals on Literal</div>${goals[0]?.url ? `<a class="cta" href="${esc(goals[0].url)}" target="_blank" rel="noopener">Open on Literal</a>` : ""}</div>` + goals.map(g => {
    const left = Math.ceil((new Date(g.end) - now) / 864e5), done = g.progress >= g.target;
    const year = new Date(new Date(g.start).getTime() + 864e5).getFullYear();
    return `<div class="goal"><div class="gy">${year}</div><div class="gn"><b>${g.progress}</b> / ${g.target} books</div>
      <div class="bar"><i style="width:${Math.min(100, g.progress / g.target * 100)}%"></i></div>
      <div class="hint">${done ? "Completed" : left > 0 ? `${g.target - g.progress} to go · ${left} days left` : `${g.target - g.progress} short`}</div></div>
      <div class="grid">${[...g.books].sort((a, b) => b.at.localeCompare(a.at)).map(b => `<div>${cover(b)}<div class="t clamp2">${esc(b.title)}</div><div class="a">${esc(b.author)}</div></div>`).join("")}</div>`;
  }).join("");
}

// ---------- navigation ----------
function go(view, push = true) {
  if (push) history.pushState({ view }, "");
  S.view = view; render(); window.scrollTo(0, 0);
}
function goHome() { S.view = "home"; S.pick = null; S.picking = null; render(); window.scrollTo(0, 0); }
// indietro del browser (swipe su iOS): durante una sessione si torna alla sessione, altrimenti alla home
window.addEventListener("popstate", () => {
  if (S.run && (S.view === "session" || S.view === "finish")) return;
  if (S.view === "pick" && S.pick) { S.picking = null; S.view = "setup"; return render(); }
  if (S.view === "setup" && history.state?.view && LISTS.includes(history.state.view)) { S.view = history.state.view; return render(); }
  goHome();
});

function openSetup(pick) {
  S.pick = pick;
  const it = pickInfo(pick), prev = it && lastFor(it.label);
  const music = prev?.music === AUDIO ? AUDIO : SILENCE;
  // carta: se il libro non ha l'epub in Reader, altrimenti come l'ultima sessione dello stesso libro
  const paper = !!it?.book && (!it.url || !!prev?.paper);
  S.setup = { start:null, minutes: DURATIONS.includes(prev?.minutes) ? prev.minutes : 30, music, other: false, otherText: "", pl: null, paper };
  go("setup");
}

// tipo di dispositivo con i nomi di Spotify (l'iPad si presenta come Mac, ma ha il touch)
const deviceType = () => /iPhone|Android.*Mobile/.test(navigator.userAgent) ? "Smartphone"
  : /iPad|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? "Tablet" : "Computer";

// sull'iPhone: timer dell'Orologio col Comando Rapido "RL Timer" (riceve i minuti), poi torna a Reader o al sito
function phoneTimer(back) {
  if (deviceType() !== "Smartphone" || !S.run) return false;
  const min = Math.ceil((S.run.endAt - Date.now()) / 60000);
  if (min < 1) return false;
  location.href = "shortcuts://x-callback-url/run-shortcut?name=" + encodeURIComponent("RL Timer") + "&input=text&text=" + min
    + (back ? "&x-success=" + encodeURIComponent(back) : "");
  return true;
}

// ora di inizio scelta nella preparazione (sessione partita senza l'app): oggi a quell'ora,
// ieri se cadrebbe nel futuro (inizio prima di mezzanotte)
function setupStart(st) {
  const now = Date.now(); if (!st.start) return now;
  const [h, m] = st.start.split(":").map(Number), d = new Date(); d.setHours(h, m, 0, 0);
  return d.getTime() > now + 60000 ? d.getTime() - 86400000 : d.getTime();
}

function startSession() {
  const it = pickInfo(S.pick), st = S.setup, now = setupStart(st), over = now + st.minutes * 60000 <= Date.now();
  const music = st.pl ? st.pl.name : st.other ? (st.otherText.trim() || SILENCE) : st.music;
  const paper = !!it.book && st.paper;
  S.run = { pick:S.pick, title:it.title, img:it.img || null, url: paper ? null : it.url, label:it.label, book:!!it.book, site:it.site, paper,
    minutes:st.minutes, music, startAt:now, endAt:now + st.minutes * 60000,
    pl: st.pl ? { uri:st.pl.uri, url:st.pl.url } : null, spotify: st.pl ? "pending" : null };
  if (st.pl && !over) call("/api/spotify/play", { uri: st.pl.uri, type: deviceType() }).then(r => r.json()).catch(() => ({ reason:"error" })).then(d => {
    if (!S.run) return;
    S.run.spotify = d.ok ? "ok" : d.reason || "error"; S.run.device = d.device;
    store.set("rl_session", JSON.stringify(S.run)); if (S.view === "session") render();
  });
  store.set("rl_session", JSON.stringify(S.run));
  if (!over) call("/api/session/start", { endAt: S.run.endAt }).catch(() => {});
  history.replaceState({ view:"session" }, "");
  if (over) return openFinish(false); // tempo già finito: si passa subito al salvataggio
  S.view = "session"; render(); window.scrollTo(0, 0);
}

function openFinish(early) {
  const r = S.run;
  const elapsed = Math.max(1, Math.round((Date.now() - r.startAt) / 60000));
  S.fin = { date:ymd(r.startAt), time:hhmm(r.startAt), minutes: early ? Math.min(elapsed, r.minutes) : r.minutes,
    label:r.label, music:r.music, system: r.book ? S.systems[r.pick.id] || null : null, paper:!!r.paper, finished:false };
  S.view = "finish"; render(); window.scrollTo(0, 0);
}

function endSession(saved) {
  if (saved) {
    const entry = { ...S.fin };
    S.sessions.push(entry); store.set("rl_sessions", JSON.stringify(S.sessions));
    call("/api/session/save", { entry }).catch(() => {});
  } else call("/api/session/clear", {}).catch(() => {});
  S.run = null; S.fin = null; store.del("rl_session");
}

// "Cancel session" e "Discard": la sessione si può recuperare per 6 secondi con Undo
function cancelSession() {
  if (S.undo) clearTimeout(S.undo.timer);
  S.undo = { run:S.run, fin:S.fin, view:S.view, timer:setTimeout(() => { S.undo = null; if (S.view === "home") render(); }, 6000) };
  endSession(false); goHome();
}
function undoCancel() {
  const u = S.undo; if (!u) return;
  clearTimeout(u.timer); S.undo = null;
  S.run = u.run; store.set("rl_session", JSON.stringify(S.run));
  // il Worker riprende la sessione solo se il tempo non è ancora finito (altrimenti il cron manderebbe subito la notifica)
  if (S.run.endAt > Date.now()) call("/api/session/start", { endAt: S.run.endAt }).catch(() => {});
  if (u.view === "finish") S.fin = u.fin;
  S.view = u.view === "finish" ? "finish" : "session"; render(); window.scrollTo(0, 0);
}

// aggiorna solo riga e link mentre si scrive, senza ridisegnare (il campo perderebbe il focus)
function refreshLine() {
  const line = logLine(S.fin), el = document.getElementById("finLine"), a = document.getElementById("finSave");
  if (el) el.textContent = line;
  if (a) a.href = obsidianLink(line);
}

// ---------- Spotify ----------
// il login si fa in una finestra a parte; tornando nell'app le playlist si ricaricano
async function spotifyLogin() {
  const w = window.open("", "_blank");
  try {
    const d = await (await call("/api/spotify/login")).json();
    if (w) w.location.href = d.url; else location.href = d.url;
  } catch { w?.close(); }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && KEY && !S.sp?.connected) loadSpotify(true); });

// ---------- notifiche ----------
function b64ToBytes(s) {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}
async function pushSubscribe(ask) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !S.config?.vapid) return;
  try {
    if (ask && Notification.permission === "default") await Notification.requestPermission();
    if (Notification.permission !== "granted") return render();
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription()
      || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(S.config.vapid) });
    await call("/api/push/subscribe", { endpoint: sub.endpoint });
  } catch (e) { console.warn("push", e); }
  if (ask) render();
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

// ---------- events ----------
document.addEventListener("click", e => {
  const b = e.target.closest("button, a[data-act]"); if (!b) return;
  const act = b.dataset.act;
  if (act === "refresh") return load(true);
  if (act === "up-prev" || act === "up-next") {
    const up = document.querySelector(".up"), w = up.querySelector(".card").offsetWidth + 12;
    return up.scrollBy({ left: act === "up-next" ? w : -w, behavior: "smooth" });
  }
  if (act === "back") return history.state?.view ? history.back() : goHome();
  if (act === "home") return goHome();
  if (act === "stats") return openStats();
  if (act === "challenge") { go("challenge"); return loadGoals(); }
  if (act === "m-prev" || act === "m-next") {
    const ms = statMonths(), j = ms.indexOf(S.stats.month) + (act === "m-prev" ? 1 : -1);
    if (ms[j]) { S.stats = monthRange(ms[j]); render(); }
    return;
  }
  if (b.dataset.month) { S.stats = monthRange(b.dataset.month); S.custom = false; return render(); }
  if (act === "custom") { S.custom = true; return render(); }
  if (act === "undo") return undoCancel();
  if (act === "more") { S.shown += PAGE; return render(); }
  if (act === "session") { S.view = S.run && Date.now() >= S.run.endAt ? "finish" : "session"; if (S.view === "finish") return openFinish(false); return render(); }
  if (act === "notify") return pushSubscribe(true);
  if (act === "sp-login") return spotifyLogin();
  if (act === "sp-refresh") return loadSpotify(true);
  if (act === "sp-pick") { S.picking = [...S.spSel]; return go("pick"); }
  if (act === "pick-save") {
    S.spSel = S.picking; S.picking = null; store.set("rl_sp_sel", JSON.stringify(S.spSel));
    call("/api/spotify/selection", { ids: S.spSel }).catch(() => {});
    return history.back();
  }
  if (act === "start-now") { S.setup.start = null; return render(); }
  if (act === "other") { S.setup.other = true; S.setup.pl = null; render(); return document.getElementById("otherMusic")?.focus(); }
  if (b.dataset.siteStart) { const url = pickInfo(S.pick).url; startSession(); return phoneTimer(siteHref(url)) || openSite(url); } // prima la sessione, poi il sito
  if (act === "start" && deviceType() === "Smartphone") { e.preventDefault(); const url = S.setup.paper ? null : pickInfo(S.pick).url; startSession(); return phoneTimer(url); }
  if (act === "start") return setTimeout(startSession); // il link intanto apre Reader in una nuova finestra
  if (act === "finish") return openFinish(true);
  if (act === "keep") { S.view = "session"; return render(); }
  if (act === "cancel") return cancelSession();
  if (act === "save") { endSession(true); return setTimeout(goHome, 300); }
  if (b.dataset.min) { S.setup.minutes = +b.dataset.min; return render(); }
  if (b.dataset.music) { S.setup.music = b.dataset.music; S.setup.other = false; S.setup.pl = null; return render(); }
  if (b.dataset.pl) { const p = S.sp.playlists.find(x => x.id === b.dataset.pl); S.setup.pl = S.setup.pl?.id === p.id ? null : p; S.setup.other = false; return render(); }
  if (b.dataset.pick) {
    const id = b.dataset.pick, i = S.picking.indexOf(id);
    if (i >= 0) S.picking.splice(i, 1); else S.picking.push(id);
    b.classList.toggle("on"); b.querySelector(".ck").textContent = i >= 0 ? "" : "✓";
    document.querySelector(".pickhead .by").textContent = `${S.picking.length} selected · shown when you start a session`;
    return;
  }
  if (b.dataset.step) {
    S.fin.minutes = Math.max(1, (+S.fin.minutes || 0) + +b.dataset.step);
    document.getElementById("finMin").value = S.fin.minutes; return refreshLine();
  }
  if (b.dataset.sys) { S.sysPick = b.dataset.sys; return go("sys"); }
  if (b.dataset.sysBook) { setSystem(b.dataset.sysBook, S.sysPick); return history.back(); }
  if (b.dataset.setSys) { const id = S.pick.id; setSystem(id, S.systems[id] === b.dataset.setSys ? null : b.dataset.setSys); return render(); }
  if (b.dataset.book) return openSetup({ kind:"book", id:b.dataset.book });
  if (b.dataset.srcStart) return openSetup({ kind:"src", id:b.dataset.srcStart });
  if (b.dataset.src) {
    const id = b.dataset.src;
    if (LISTS.includes(id)) { S.shown = PAGE; return go(id); }
    return openSetup({ kind:"src", id });
  }
});

// frecce di Continue Reading: spente all'inizio e alla fine dello slider
function upArrows() {
  const up = document.querySelector(".up"); if (!up) return;
  const prev = document.querySelector('[data-act="up-prev"]'), next = document.querySelector('[data-act="up-next"]');
  if (prev) prev.disabled = up.scrollLeft < 4;
  if (next) next.disabled = up.scrollLeft + up.clientWidth > up.scrollWidth - 4;
}
document.addEventListener("scroll", e => { if (e.target.classList?.contains("up")) upArrows(); }, true);

document.addEventListener("input", e => {
  const t = e.target;
  if (t.id === "otherMusic") S.setup.otherText = t.value;
  if (!S.fin) return;
  if (t.id === "finMin") S.fin.minutes = Math.max(1, parseInt(t.value, 10) || 1);
  if (t.id === "finLabel") S.fin.label = t.value.trim();
  if (t.id === "finDone") S.fin.finished = t.checked;
  if (t.id === "finPaper") S.fin.paper = t.checked;
  refreshLine();
});
document.addEventListener("change", e => {
  if (e.target.id === "stFrom") return setStats(e.target.value, S.stats.to, "from");
  if (e.target.id === "stTo") return setStats(S.stats.from, e.target.value, "to");
  if (e.target.id === "setPaper") { S.setup.paper = e.target.checked; return render(); }
  if (e.target.id === "startTime") { S.setup.start = e.target.value || null; return render(); }
  if (e.target.id === "finDone") { S.fin.finished = e.target.checked; refreshLine(); } });

// sessione in corso: all'apertura, al ritorno nell'app e ogni 20 secondi si controlla se il tempo è finito
// (iOS sospende i timer in background, i minuti si contano dagli orari salvati)
function tick() {
  if (!S.run) return;
  if (S.view === "session" && Date.now() >= S.run.endAt) return openFinish(false);
  if (S.view === "session") render();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
setInterval(tick, 20000);

if (S.run) S.view = "session";
render();
tick();
if (KEY) load();
