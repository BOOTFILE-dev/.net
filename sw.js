// The web host's request interceptor: each media URL a page of this site asks for (/api/asset/…, /api/wallpaper/…,
// which an <img>, an <audio> or a stylesheet asks with no exchange to carry it) answered by the host core open in that
// very page (boot.js), as a scheme handler answers them on an OS host. It decides nothing and keeps nothing: every other
// request goes to the network untouched.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("message", e => { if (e.data === "claim") e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || !/^\/api\/(asset|wallpaper)\//.test(url.pathname)) return;
  e.respondWith(asked(e.clientId, url.pathname + url.search));
});

/** The response the page `id` names gives `path`, through its host; a request no page holds a host for is unanswered. */
async function asked(id, path) {
  const client = id ? await self.clients.get(id) : null;
  if (!client) return new Response(null, { status: 503, statusText: "no page holds a host" });
  const channel = new MessageChannel();
  const answer = new Promise(resolve => { channel.port1.onmessage = m => resolve(m.data); });
  client.postMessage({ path }, [channel.port2]);
  const { status, headers, body } = await answer;
  return new Response(body, { status, headers });
}
