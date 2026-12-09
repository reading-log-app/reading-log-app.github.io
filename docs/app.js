// Reading Log: home (Continue Reading, fonti, Currently Reading) e liste di Reader.
// I dati arrivano dal Worker; la chiave personale si imposta una volta aprendo
// https://reading-log-app.github.io/#key=... e resta nel localStorage del dispositivo.

const API = "https://reading-log.ivana-dicarlo.workers.dev";
const SOURCES = [
  { id:"longform", title:"Long-form", color:"#c2562e", grad:"#8f3517",
    url:"https://read.readwise.io/filter/in%3Ainbox%20AND%20category%3Aarticle%20AND%20tag__not%3Aavvelenata" },
  { id:"newsletters", title:"Newsletters", color:"#2f5fd0", grad:"#1d3c8c",
    url:"https://read.readwise.io/filter/in%3Ainbox%20AND%20category%3Aemail" },
  { id:"deepstash", title:"Deepstash", color:"#2f7d5c", grad:"#1b4d38", sub:"App" },
  { id:"podcast", title:"Podcast / video", color:"#4a5568", grad:"#2a313d", sub:"Informative" },
  { id:"bible", title:"Bible", color:"#9a7b3c", grad:"#5e4a22", sub:"Daily reading" },
];
const PAGE = 40;

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
const ICON = {
  refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>`,
  back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>`,
};

// ---------- key ----------
(function takeKey() {
  const m = location.hash.match(/key=([a-f0-9]+)/);
  if (m) { store.set("rl_key", m[1]); history.replaceState(null, "", location.pathname); }
})();
const KEY = store.get("rl_key");

// ---------- state ----------
const S = { lib: null, view: "home", sel: null, shown: PAGE, loading: false, error: null };
try { S.lib = JSON.parse(store.get("rl_library") || "null"); } catch {}

async function load(refresh = false) {
  S.loading = true; S.error = null; render();
  try {
    const r = await fetch(`${API}/api/library${refresh ? "?refresh=1" : ""}`, { headers: { Authorization: `Bearer ${KEY}` }, cache: "no-store" });
    if (r.status === 401) throw new Error("This device has no valid key.");
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
    S.lib = d; store.set("rl_library", JSON.stringify(d));
  } catch (e) { S.error = e.message || "Could not load your library."; }
  S.loading = false; render();
}

// ---------- helpers ----------
const today = () => new Date().toLocaleDateString("en-GB", { weekday:"long", day:"numeric", month:"long" });
const srcSub = s => s.id === "longform" ? `${S.lib?.longform.count ?? "–"} in Reader`
  : s.id === "newsletters" ? `${S.lib?.newsletters.count ?? "–"} in Reader` : s.sub;
function selected() {
  const s = S.sel; if (!s || !S.lib) return null;
  if (s.kind === "book") { const b = S.lib.books.find(x => x.id === s.id); return b && { title:b.title, by:b.author, img:b.cover, url:b.readerUrl, book:true }; }
  // Long-form e Newsletters: si leggono più documenti per sessione, "Start" apre il filtro di Reader
  const src = SOURCES.find(x => x.id === s.id); return { title:src.title, by:srcSub(src), url:src.url || null, start:true };
}
const cover = (b, cls = "") => b.cover ? `<img loading="lazy" src="${esc(b.cover)}" alt="" class="${cls}">` : `<div class="noc ${cls}">${esc(b.title)}</div>`;

// ---------- views ----------
function home() {
  const lib = S.lib;
  const recent = []; // "Continue Reading" si riempie con le sessioni salvate (passo successivo)
  return `
    <header class="head"><div><h1>Reading Log</h1><div class="sub">${today()}</div></div>
      <button class="refresh ${S.loading ? "spin" : ""}" data-act="refresh" aria-label="Refresh">${ICON.refresh}</button></header>
    ${S.error ? `<div class="err">${esc(S.error)}</div>` : ""}
    ${recent.length ? `<div class="sec">Continue Reading</div><div class="up">${recent.join("")}</div>` : ""}
    <div class="sec">From Reader &amp; more</div>
    <div class="tiles">${SOURCES.map(s => `<button class="tile ${S.sel?.kind === "src" && S.sel.id === s.id ? "on" : ""}" data-src="${s.id}" style="background:linear-gradient(160deg, ${s.color}, ${s.grad})">${s.title}<small>${esc(srcSub(s) || "")}</small></button>`).join("")}</div>
    <div class="sec">Currently Reading <small>${lib ? lib.books.length : ""}</small></div>
    <div class="grid">${lib ? lib.books.map(b => `<button data-book="${esc(b.id)}" class="${S.sel?.kind === "book" && S.sel.id === b.id ? "on" : ""}">${cover(b)}<div class="t clamp2">${esc(b.title)}</div><div class="a">${esc(b.author)}</div></button>`).join("")
      : Array.from({ length: 9 }, () => `<div><div class="skel" style="aspect-ratio:2/3"></div></div>`).join("")}</div>`;
}

function sourcePage(id) {
  const src = SOURCES.find(s => s.id === id), list = S.lib?.[id];
  const items = list ? list.items.slice(0, S.shown) : [];
  return `
    <div class="show"><div class="bg" style="background:linear-gradient(160deg, ${src.color}, ${src.grad})"></div>
      <button class="bk" data-act="home" aria-label="Back">${ICON.back}</button>
      <div class="art" style="background:linear-gradient(160deg, ${src.color}cc, ${src.grad})">${src.title.replace("-", "-<br>")}</div>
      <h1>${src.title}</h1><div class="s">${list ? `${list.count} to read · Reader` : ""}</div></div>
    ${items.map(d => `<div class="ep">
        ${d.image ? `<img loading="lazy" src="${esc(d.image)}" alt="">` : `<div class="ph">${esc((d.site || d.author || "?")[0])}</div>`}
        <div><div class="d">${esc(d.site || d.author || "")}</div><div class="t clamp2">${esc(d.title)}</div>
        <div class="m">${d.minutes ? `${d.minutes} min read` : ""}${d.author && d.site ? ` · ${esc(d.author)}` : ""}</div></div></div>`).join("")}
    ${list && list.items.length > S.shown ? `<button class="more" data-act="more">Show more</button>` : ""}`;
}

function bottom() {
  const it = selected(); if (!it) return "";
  return `<div class="bottom"><div class="in">${it.img ? `<img src="${esc(it.img)}" alt="" class="${it.square ? "sq" : ""}">` : ""}
    <div class="t clamp2">${esc(it.title)}<small>${esc(it.by || "")}</small></div>
    ${it.url ? `<a class="go" href="${esc(it.url)}" target="_blank" rel="noopener">${it.start ? "Start" : "Open"}</a>` : ""}</div></div>`;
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
  app.innerHTML = (S.view === "home" ? home() : sourcePage(S.view)) + bottom();
}

// ---------- events ----------
document.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.act === "refresh") return load(true);
  if (b.dataset.act === "home") return history.state?.view ? history.back() : goHome();
  if (b.dataset.act === "more") { S.shown += PAGE; return render(); }
  if (b.dataset.book) { S.sel = { kind:"book", id:b.dataset.book }; return render(); }
  if (b.dataset.src) {
    const id = b.dataset.src;
    S.sel = { kind:"src", id };
    if (id === "longform" || id === "newsletters") {
      history.pushState({ view:id }, "");
      S.view = id; S.shown = PAGE; render(); return window.scrollTo(0, 0);
    }
    return render();
  }
});

// indietro del browser (swipe su iOS) dalle liste torna alla home invece di uscire dall'app
function goHome() { S.view = "home"; S.sel = null; render(); window.scrollTo(0, 0); }
window.addEventListener("popstate", () => { if (S.view !== "home") goHome(); });

// Chrome su iOS: con la barra degli strumenti ritratta il fondo del layout finisce sotto lo schermo
// e la barra in basso resta tagliata. La si alza della parte che non si vede.
function fitBottom() {
  const vv = window.visualViewport; if (!vv) return;
  const hidden = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  document.documentElement.style.setProperty("--vv-gap", hidden + "px");
}
window.visualViewport?.addEventListener("resize", fitBottom);
window.visualViewport?.addEventListener("scroll", fitBottom);
fitBottom();

render();
if (KEY) load();
