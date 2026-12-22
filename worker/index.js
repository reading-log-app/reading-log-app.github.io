// Worker di reading-log: API per la pagina su GitHub Pages.
// GET /api/library: libri in corso (Literal + Reader shortlist, abbinati agli epub
// di Reader), long-form (articoli in Inbox + Wittgenstein nel Feed), newsletter.
// La risposta resta in cache 15 minuti; ?refresh=1 la rigenera.
// /api/session/*, /api/sessions, /api/push/*: sessioni di lettura e notifica di fine sessione.
// /api/spotify/*, /spotify/callback: playlist di Ivana e avvio della riproduzione.

const CACHE_TTL = 900;

const cors = env => ({
  "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
});
const json = (env, data, status = 200) => Response.json(data, { status, headers: cors(env) });

// ---------- Readwise Reader ----------
async function readerList(env, params) {
  const out = [];
  let cursor = null;
  do {
    const q = new URLSearchParams(params);
    if (cursor) q.set("pageCursor", cursor);
    const r = await fetch(`https://readwise.io/api/v3/list/?${q}`, { headers: { Authorization: `Token ${env.READWISE_TOKEN}` } });
    if (!r.ok) throw new Error(`Reader ${r.status}`);
    const d = await r.json();
    out.push(...d.results.filter(x => !x.parent_id));
    cursor = d.nextPageCursor;
  } while (cursor);
  return out;
}

const minutes = d => d.word_count ? Math.max(1, Math.round(d.word_count / 238)) : null;
const article = d => ({
  id: d.id, title: d.title, author: d.author, site: d.site_name,
  image: d.image_url && !/favicon/.test(d.image_url) ? d.image_url : null,
  minutes: minutes(d), url: d.url, tags: Object.keys(d.tags || {}),
});

// ---------- Literal (API GraphQL non ufficiale) ----------
// Senza User-Agent da curl, Cloudflare davanti a Literal risponde 403.
async function literalCall(query, variables, token) {
  const r = await fetch("https://literal.club/graphql/", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "curl/8.7.1", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ query, variables }),
  });
  if (!r.ok) throw new Error(`Literal ${r.status}`);
  return r.json();
}

async function literalLogin(env) {
  const d = await literalCall("mutation($e:String!,$p:String!){login(email:$e,password:$p){token profile{id}}}",
    { e: env.LITERAL_EMAIL, p: env.LITERAL_PASSWORD });
  if (d.errors) throw new Error("Literal login failed");
  const auth = { token: d.data.login.token, profileId: d.data.login.profile.id };
  await env.KV.put("literal_auth", JSON.stringify(auth));
  return auth;
}

// token e profileId restano in KV; se il token scade si rifà il login una volta
async function literalQuery(env, q, vars = {}) {
  let auth = await env.KV.get("literal_auth", "json") || await literalLogin(env);
  let d = await literalCall(q, { ...vars, p: auth.profileId }, auth.token);
  if (d.errors) {
    auth = await literalLogin(env);
    d = await literalCall(q, { ...vars, p: auth.profileId }, auth.token);
    if (d.errors) throw new Error("Literal query failed");
  }
  return d.data;
}

async function literalReading(env) {
  const q = "query($p:String!){booksByReadingStateAndProfile(limit:100,offset:0,readingStatus:IS_READING,profileId:$p){id title authors{name} cover}}";
  return (await literalQuery(env, q)).booksByReadingStateAndProfile;
}

// reading goal di Literal (la "challenge" annuale), dal più recente, con i libri contati
async function literalGoals(env, refresh = false) {
  if (!refresh) {
    const cached = await env.KV.get("literal_goals", "json");
    if (cached) return cached;
  }
  const q = "{myGoalParticipations(limit:20,offset:0){progress profile{handle} goal{name slug target startDate endDate} books{createdAt book{id title authors{name} cover}}}}";
  const out = (await literalQuery(env, q)).myGoalParticipations.map(g => ({
    name: g.goal.name, target: g.goal.target, progress: g.progress,
    start: g.goal.startDate, end: g.goal.endDate,
    url: `https://literal.club/${g.profile.handle}/goal/${g.goal.slug}`,
    books: g.books.map(x => ({ id: x.book.id, title: x.book.title, author: x.book.authors?.map(a => a.name).join(", ") || "", cover: x.book.cover, at: x.createdAt })),
  })).sort((a, b) => b.start.localeCompare(a.start));
  await env.KV.put("literal_goals", JSON.stringify(out), { expirationTtl: 3600 });
  return out;
}

// ---------- abbinamento Literal <-> Reader ----------
const norm = s => (s || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
const shortTitle = t => t.split(/[.:(]/)[0].trim();

async function library(env) {
  const [lit, epubs, pdfs, articles, feed, emails] = await Promise.all([
    literalReading(env),
    readerList(env, { category: "epub" }),
    readerList(env, { category: "pdf" }),
    readerList(env, { category: "article", location: "new" }),
    readerList(env, { location: "feed" }),
    readerList(env, { category: "email", location: "new" }),
  ]);
  const files = [...epubs, ...pdfs];
  // libri del book club 2027: in Reader col tag bookclub2027 (anche scritto #bookclub2027)
  const club = d => Object.keys(d.tags || {}).some(t => /^#?bookclub2027$/i.test(t));
  const used = new Set();
  const books = lit.map(b => {
    const k = norm(shortTitle(b.title));
    const doc = files.find(d => k && norm(d.title).includes(k));
    if (doc) used.add(doc.id);
    return {
      id: `lit-${b.id}`, title: shortTitle(b.title), author: b.authors.map(a => a.name.replace(/\s*\(.*?\)/g, "")).join(", "),
      // la copertina dell'epub in Reader è quasi sempre più grande (800-1600 px) di quella di Literal (~300 px)
      cover: doc?.image_url || b.cover || null, readerUrl: doc?.url || null, source: "Literal", bookclub: !!doc && club(doc),
    };
  });
  for (const d of files.filter(d => (d.tags && d.tags.shortlist || club(d)) && !used.has(d.id))) {
    books.push({ id: `rdr-${d.id}`, title: shortTitle(d.title), author: d.author, cover: d.image_url, readerUrl: d.url, source: "Reader", bookclub: club(d) });
  }
  const wittgenstein = feed.filter(d => d.site_name === "Wittgenstein");
  const longform = [...articles, ...wittgenstein].sort((a, b) => (b.saved_at || "").localeCompare(a.saved_at || "")).map(article);
  return {
    updated: new Date().toISOString(),
    books,
    longform: { count: longform.length, items: longform },
    newsletters: { count: emails.length, items: emails.map(article) },
  };
}

// ---------- sessioni ----------
// KV "sessions": tutte le righe del log come oggetti (le vecchie importate una volta dal vault),
// servono per Continue Reading e per i suggerimenti. KV "pending": sessione in corso, per la notifica.
const MAX_SESSIONS = 5000;

// ---------- Web Push (VAPID, senza payload: il testo lo mette il service worker) ----------
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function vapid(env, endpoint) {
  const enc = o => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.ALLOWED_ORIGIN };
  const unsigned = `${enc({ typ: "JWT", alg: "ES256" })}.${enc(claims)}`;
  const key = await crypto.subtle.importKey("jwk", JSON.parse(env.VAPID_PRIVATE_JWK), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64u(sig)}, k=${env.VAPID_PUBLIC}`;
}
async function pushAll(env) {
  const subs = await env.KV.get("push_subs", "json") || [];
  const keep = [], results = [];
  for (const sub of subs) {
    const r = await fetch(sub.endpoint, { method: "POST", headers: { Authorization: await vapid(env, sub.endpoint), TTL: "3600", Urgency: "high" } });
    results.push(r.status);
    if (r.status !== 404 && r.status !== 410) keep.push(sub);
  }
  if (keep.length !== subs.length) await env.KV.put("push_subs", JSON.stringify(keep));
  return results;
}

// ---------- Spotify (Authorization Code con PKCE, il refresh token resta in KV) ----------
// Il login passa dal Worker, così funziona anche dalla webapp aggiunta alla Home di iOS.
const SP_SCOPES = "playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state";
const SP_REDIRECT = "https://reading-log.ivana-dicarlo.workers.dev/spotify/callback";
const rand = n => b64u(crypto.getRandomValues(new Uint8Array(n)));

async function spLoginUrl(env) {
  const state = rand(16), verifier = rand(48);
  const challenge = b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  await env.KV.put(`sp_state_${state}`, verifier, { expirationTtl: 900 });
  const q = new URLSearchParams({ client_id: env.SPOTIFY_CLIENT_ID, response_type: "code", redirect_uri: SP_REDIRECT,
    scope: SP_SCOPES, state, code_challenge_method: "S256", code_challenge: challenge });
  return `https://accounts.spotify.com/authorize?${q}`;
}

async function spToken(env, params) {
  const r = await fetch("https://accounts.spotify.com/api/token", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.SPOTIFY_CLIENT_ID, ...params }) });
  const d = await r.json();
  if (!r.ok) throw new Error(`Spotify token: ${d.error_description || d.error || r.status}`);
  if (d.refresh_token) await env.KV.put("sp_refresh", d.refresh_token);
  await env.KV.put("sp_access", d.access_token, { expirationTtl: Math.max(60, d.expires_in - 120) });
  return d.access_token;
}

async function spCallback(env, url) {
  const page = msg => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Reading Log</title><body style="font:17px -apple-system,system-ui;text-align:center;padding:60px 24px">${msg}
<p><a href="${env.ALLOWED_ORIGIN}/" style="color:inherit">Back to Reading Log</a></p></body>`, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  const state = url.searchParams.get("state"), code = url.searchParams.get("code");
  const verifier = state && await env.KV.get(`sp_state_${state}`);
  if (!verifier || !code) return page("<h2>Spotify not connected</h2><p>The link has expired. Try again from the app.</p>");
  await env.KV.delete(`sp_state_${state}`);
  await spToken(env, { grant_type: "authorization_code", code, redirect_uri: SP_REDIRECT, code_verifier: verifier });
  await env.KV.delete("sp_playlists");
  return page("<h2>Spotify connected</h2><p>You can close this page and go back to the app.</p>");
}

async function spCall(env, path, init = {}) {
  let token = await env.KV.get("sp_access");
  if (!token) {
    const refresh = await env.KV.get("sp_refresh");
    if (!refresh) return null;
    token = await spToken(env, { grant_type: "refresh_token", refresh_token: refresh });
  }
  return fetch(`https://api.spotify.com/v1${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) } });
}

// le playlist di Ivana prima, poi quelle salvate; cache 10 minuti
async function spPlaylists(env, refresh) {
  if (!refresh) { const c = await env.KV.get("sp_playlists", "json"); if (c) return c; }
  const me = await spCall(env, "/me");
  if (!me) return { connected: false };
  const myId = (await me.json()).id;
  const items = [];
  for (let next = "/me/playlists?limit=50"; next && items.length < 300;) {
    const r = await spCall(env, next); const d = await r.json();
    items.push(...(d.items || []).filter(Boolean));
    next = d.next ? d.next.replace("https://api.spotify.com/v1", "") : null;
  }
  const list = items.map(p => ({ id: p.id, name: p.name, uri: p.uri, url: p.external_urls?.spotify,
    image: p.images?.[0]?.url || null, mine: p.owner?.id === myId }));
  const out = { connected: true, playlists: [...list.filter(p => p.mine), ...list.filter(p => !p.mine)] };
  await env.KV.put("sp_playlists", JSON.stringify(out), { expirationTtl: 600 });
  return out;
}

// avvia la playlist: prima un dispositivo dello stesso tipo di quello in uso, poi quello attivo, il telefono, il computer
async function spPlay(env, uri, type) {
  const r = await spCall(env, "/me/player/devices");
  if (!r) return { ok: false, reason: "not_connected" };
  const devices = (await r.json()).devices || [];
  const base = d => d.is_active ? 0 : d.type === "Smartphone" ? 1 : d.type === "Computer" ? 2 : 3;
  const rank = d => (d.type === type ? 0 : 4) + base(d);
  const dev = devices.filter(d => !d.is_restricted).sort((a, b) => rank(a) - rank(b))[0];
  if (!dev) return { ok: false, reason: "no_device" };
  const p = await spCall(env, `/me/player/play?device_id=${dev.id}`, { method: "PUT", body: JSON.stringify({ context_uri: uri }) });
  if (p.status >= 300) return { ok: false, reason: `play_${p.status}` };
  return { ok: true, device: dev.name };
}

async function api(request, env, url) {
  const body = request.method === "POST" ? await request.json().catch(() => ({})) : null;
  switch (url.pathname) {
    case "/api/sessions":
      return json(env, await env.KV.get("sessions", "json") || []);
    case "/api/session/start":
      await env.KV.put("pending", JSON.stringify({ endAt: body.endAt, sent: false }));
      return json(env, { ok: true });
    case "/api/session/clear":
      await env.KV.delete("pending");
      return json(env, { ok: true });
    case "/api/session/save": {
      const list = await env.KV.get("sessions", "json") || [];
      list.push(body.entry);
      await env.KV.put("sessions", JSON.stringify(list.slice(-MAX_SESSIONS)));
      await env.KV.delete("pending");
      return json(env, { ok: true });
    }
    case "/api/literal/goals":
      return json(env, await literalGoals(env, url.searchParams.has("refresh")));
    case "/api/config":
      return json(env, { vapid: env.VAPID_PUBLIC, vault: env.VAULT });
    case "/api/spotify/login":
      return json(env, { url: await spLoginUrl(env) });
    case "/api/spotify/playlists":
      // token revocato o scaduto: l'app torna a proporre "Connect Spotify"
      return json(env, await spPlaylists(env, url.searchParams.has("refresh")).catch(() => ({ connected: false })));
    case "/api/spotify/selection":
      // playlist da mostrare nella preparazione (id), scelte da Ivana; vuoto = nessuna scelta ancora
      if (body) { await env.KV.put("sp_selection", JSON.stringify(body.ids || [])); return json(env, { ok: true }); }
      return json(env, await env.KV.get("sp_selection", "json") || []);
    case "/api/systems": {
      // sistema dei tre libri scelto da Ivana per ogni libro in lettura: { idLibro: "learn" | "feel" | "principles" | "bookclub" }
      const map = await env.KV.get("systems", "json") || {};
      if (body) {
        if (["learn", "feel", "principles", "bookclub"].includes(body.sistema)) map[body.id] = body.sistema; else delete map[body.id];
        await env.KV.put("systems", JSON.stringify(map));
      }
      return json(env, map);
    }
    case "/api/spotify/play":
      return json(env, await spPlay(env, body.uri, body.type));
    case "/api/push/subscribe": {
      const subs = (await env.KV.get("push_subs", "json") || []).filter(x => x.endpoint !== body.endpoint);
      subs.push({ endpoint: body.endpoint });
      await env.KV.put("push_subs", JSON.stringify(subs.slice(-5)));
      return json(env, { ok: true });
    }
    case "/api/push/test":
      return json(env, { results: await pushAll(env) });
  }
  return null;
}

export default {
  // ogni minuto: se la sessione in corso è scaduta, manda la notifica una volta sola
  async scheduled(event, env) {
    const p = await env.KV.get("pending", "json");
    if (!p || p.sent || Date.now() < p.endAt) return;
    await env.KV.put("pending", JSON.stringify({ ...p, sent: true }), { expirationTtl: 86400 });
    await pushAll(env);
  },

  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors(env) });
    const url = new URL(request.url);
    // ritorno dal login Spotify: senza chiave, vale lo state salvato in KV
    if (url.pathname === "/spotify/callback") return spCallback(env, url).catch(e => new Response(String(e.message || e), { status: 502 }));
    if ((request.headers.get("Authorization") || "") !== `Bearer ${env.APP_KEY}`) return json(env, { error: "unauthorized" }, 401);

    if (url.pathname === "/api/library" && request.method === "GET") {
      if (!url.searchParams.has("refresh")) {
        const cached = await env.KV.get("library", "json");
        if (cached) return json(env, cached);
      }
      try {
        const data = await library(env);
        await env.KV.put("library", JSON.stringify(data), { expirationTtl: CACHE_TTL });
        return json(env, data);
      } catch (e) {
        return json(env, { error: String(e.message || e) }, 502);
      }
    }
    const res = await api(request, env, url);
    return res || json(env, { error: "not found" }, 404);
  },
};
