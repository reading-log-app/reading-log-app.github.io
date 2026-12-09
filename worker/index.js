// Worker di reading-log: API per la pagina su GitHub Pages.
// GET /api/library: libri in corso (Literal + Reader shortlist, abbinati agli epub
// di Reader), long-form (articoli in Inbox + Wittgenstein nel Feed), newsletter.
// La risposta resta in cache 15 minuti; ?refresh=1 la rigenera.
// /api/session/*, /api/sessions, /api/push/*: sessioni di lettura e notifica di fine sessione.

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
async function literalReading(env) {
  const q = "query($p:String!){booksByReadingStateAndProfile(limit:100,offset:0,readingStatus:IS_READING,profileId:$p){id title authors{name} cover}}";
  let auth = await env.KV.get("literal_auth", "json") || await literalLogin(env);
  let d = await literalCall(q, { p: auth.profileId }, auth.token);
  if (d.errors) {
    auth = await literalLogin(env);
    d = await literalCall(q, { p: auth.profileId }, auth.token);
    if (d.errors) throw new Error("Literal query failed");
  }
  return d.data.booksByReadingStateAndProfile;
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
  const used = new Set();
  const books = lit.map(b => {
    const k = norm(shortTitle(b.title));
    const doc = files.find(d => k && norm(d.title).includes(k));
    if (doc) used.add(doc.id);
    return {
      id: `lit-${b.id}`, title: shortTitle(b.title), author: b.authors.map(a => a.name.replace(/\s*\(.*?\)/g, "")).join(", "),
      // la copertina dell'epub in Reader è quasi sempre più grande (800-1600 px) di quella di Literal (~300 px)
      cover: doc?.image_url || b.cover || null, readerUrl: doc?.url || null, source: "Literal",
    };
  });
  for (const d of files.filter(d => (d.tags && d.tags.shortlist) && !used.has(d.id))) {
    books.push({ id: `rdr-${d.id}`, title: shortTitle(d.title), author: d.author, cover: d.image_url, readerUrl: d.url, source: "Reader" });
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
const MAX_SESSIONS = 1000;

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
    case "/api/config":
      return json(env, { vapid: env.VAPID_PUBLIC, vault: env.VAULT });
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
