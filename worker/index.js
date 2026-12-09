// Worker di reading-log: API per la pagina su GitHub Pages. Le route
// (Literal, Reader, Spotify, notifiche push) arrivano nei passi successivi.
const cors = env => ({
  "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
});

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors(env) });
    return Response.json({ error: "not found" }, { status: 404, headers: cors(env) });
  },
};
