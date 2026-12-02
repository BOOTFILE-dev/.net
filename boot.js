"use strict";
// The web host: the kiosk page with no server behind it. It runs before the painter (painter.js), which reads the page's
// token from its meta tag as it loads and asks its host through window.HOST.exchange wherever a host gives one
// (LANES seam 3): so this mints the token, gives the exchange at once, and answers each request once the host core is
// open in the page as WebAssembly (core.js), its store the bundle fetched as static files beside this page. What the
// host writes is kept in IndexedDB and given back at the next open; the page's media URLs, which carry no exchange, are
// answered from the same host by the service worker (sw.js), as a scheme handler answers them on an OS host, and where no
// service worker can take the page (a browser that gives an extension's page none, or blocks them), each is a blob URL of
// that host's answer. A module that traps is instantiated anew and its host opened again on the bundle and what IndexedDB
// keeps, a bounded number of times before the page loads again. The page loads again too where the site it was loaded
// from is no longer the one served (the painter's `follows`), once what the host wrote is kept (`HOST.kept`).
// Who is signed in is the page's person port's (person.js: SHELL's floor signs no one in; a host that signs a person in
// serves its own): the host opens on whoever it says, and a sign-in or sign-out the exchange asks of it on an event's
// answer (X-Shell-Person) is its to perform.
(() => {
  const base = new URL(".", document.currentScript.src);
  const root = "/bundle";
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  document.querySelector('meta[name="boot-token"]').content = token;
  /** A request as its page's host is asked it: from this page's own address, as HTTP names the Host. */
  const here = request => ({ ...request, headers: { ...request.headers, Host: location.host } });
  /** The site this page was assembled as (`<meta name="site">`), carried on every file of it the page loads, so a host
   * that caches what it serves answers each site's files apart: a page loading again for a new site never runs an old
   * site's module, bundle or service worker. */
  const site = document.querySelector('meta[name="site"]')?.content || "";
  const at = path => {
    const url = new URL(path.split("/").map(encodeURIComponent).join("/"), base);
    if (site) url.searchParams.set("site", site);
    return url;
  };
  const fetched = async path => {
    const r = await fetch(at(path));
    if (!r.ok) throw new Error(`${path} · ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  /** The module compiled as it streams in, where the server says it is WebAssembly. */
  const compiled = () => WebAssembly.compileStreaming(fetch(at("core.wasm"))).catch(() => fetched("core.wasm").then(b => WebAssembly.compile(b)));
  /** Every file the bundle carries (bundle.json), fetched from the bundle folder beside this page, and the manifest it
   * names in place of its MANIFEST.json (a host keeping its manifest under its own name), none where it names none. */
  const bundled = async () => {
    const { files, manifest } = JSON.parse(new TextDecoder().decode(await fetched("bundle.json")));
    return { manifest, files: await Promise.all(files.map(async path => [path, await fetched(`bundle/${path}`)])) };
  };

  // ── what the host writes: kept in IndexedDB, by its path inside the store ──
  /** The database the host keeps in. */
  const KEPT = "shell";
  const db = (name = KEPT) => new Promise((resolve, reject) => {
    const asked = indexedDB.open(name, 1);
    asked.onupgradeneeded = () => asked.result.createObjectStore("kept");
    asked.onsuccess = () => resolve(asked.result);
    asked.onerror = () => reject(asked.error);
  });
  const stored = async () => {
    const d = await db(), all = d.transaction("kept").objectStore("kept");
    const [keys, values] = await Promise.all([all.getAllKeys(), all.getAll()].map(r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); })));
    d.close();
    return keys.map((k, i) => [k, values[i]]);
  };
  const unread = e => (console.warn(`kept files unread · ${e.message}`), []);
  const unkept = e => console.warn(`written files unkept · ${e.message}`);
  let held = new Map();
  /** Each file the host wrote that reads otherwise than what is kept, kept, and each kept that it holds no longer (a reset
   * set it aside, its undo put another in its place) let go · nothing from a module that trapped, which reads as holding
   * none. */
  const keep = async host => {
    const now = host.kept();
    if (host.trapped) return;
    const holds = new Set(now.map(([k]) => k));
    const changed = now.filter(([k, v]) => !held.has(k) || held.get(k).length !== v.length || held.get(k).some((b, i) => b !== v[i]));
    const gone = [...held.keys()].filter(k => !holds.has(k));
    if (!changed.length && !gone.length) return;
    const d = await db(), tx = d.transaction("kept", "readwrite");
    for (const [k, v] of changed) { tx.objectStore("kept").put(v, k); held.set(k, v); }
    for (const k of gone) { tx.objectStore("kept").delete(k); held.delete(k); }
    await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    d.close();
  };

  // ── the page's media: the service worker asks the host that holds the page ──
  const intercepted = async () => {
    if (!navigator.serviceWorker) return "no service worker in this context";
    const taking = (async () => {
      await navigator.serviceWorker.register(at("sw.js"), { scope: base.pathname });
      const worker = await navigator.serviceWorker.ready;
      if (navigator.serviceWorker.controller) return null;
      // A worker already active takes a page that loaded around it (a reload that bypassed it) when asked.
      const taken = new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(null), { once: true }));
      worker.active.postMessage("claim");
      return taken;
    })();
    return Promise.race([taking, new Promise(resolve => setTimeout(resolve, 5000, "no service worker took the page in 5 s"))]);
  };

  /** The person port, and who it says is signed in: `config`'s person and role, none where no one is. */
  const port = import(at("person.js"));
  const signedIn = async () => {
    const who = await (await port).who();
    if (!who) return {};
    const { principal, alias, role } = who;
    return { person: alias === undefined ? { principal } : { principal, alias }, ...(role === undefined ? {} : { role }) };
  };
  const opened = (async () => {
    const [{ open }, module, { files, manifest }, kept, lost, person] = await Promise.all([import(at("core.js")), compiled(), bundled(), stored().catch(unread),
      intercepted().catch(e => e.message), signedIn().catch(e => (console.warn(`no one signed in · ${e.message}`), {}))]);
    if (lost) console.warn(`no service worker answers the page's media · ${lost} · each is a blob URL of the host's answer instead`);
    /** A host opened on a new instance of the module, on the bundle and on what is `kept`: the page's first, and each a
     * trap asks for after it, the module compiled and the bundle fetched once for all of them. */
    const fresh = async kept => {
      held = new Map(kept);
      const clock = new Date().toISOString().replace(/\.\d+Z$/, "Z");
      const host = await open({ module, root, files, kept, config: { token, clock, hosts: [location.host], ...(manifest ? { manifest: `${root}/${manifest}` } : {}), ...person } });
      await keep(host).catch(unkept);
      return host;
    };
    const live = { host: await fresh(kept), lost, fresh, reopening: null };
    window.HOST.timeline = live.host.timeline;
    if (live.host.trap) window.HOST.trap = () => live.host.trap();
    return live;
  })();

  // ── a module that traps: the host opened again on a new instance, on the bundle and what IndexedDB keeps ──
  /** Fresh hosts one request may ask for, the module trapping in each, before the page loads again. */
  const RETRIES = 2;
  /** The host after `host`, whose module trapped: one opening, said once, for every request that finds it trapped. */
  const reopened = (live, host) => {
    if (live.host !== host) return Promise.resolve();
    live.reopening ??= (async () => {
      console.warn(`${host.trapped} · its host opened again on the bundle and what IndexedDB keeps`);
      live.host = await live.fresh(await stored().catch(unread));
      window.HOST.reopened += 1;
    })().finally(() => { live.reopening = null; });
    return live.reopening;
  };
  let reloading = false;
  /** The page loaded again where a request's module traps in every host opened again, once a minute at most: a module
   * that traps at each open answers 500 and stays, rather than loading the page for ever. */
  const reload = why => {
    if (reloading) return;
    reloading = true;
    let last = 0;
    try { last = Number(sessionStorage.getItem("shell-reloaded")) || 0; } catch {}
    if (Date.now() - last < 60000) return console.error(`${why} · in every host opened again since the page last loaded for it: the page stays`);
    try { sessionStorage.setItem("shell-reloaded", String(Date.now())); } catch {}
    console.error(`${why} · in ${RETRIES} hosts opened again too: the page loads again`);
    location.reload();
  };
  /** `request` answered by the page's host · [the host that answered, its answer] · where its module traps, a host opened
   * again and asked again, up to RETRIES times: a GET as it was, and an event whose stepping trapped never stepped again,
   * the scene asked in its place. */
  const answered = async request => {
    const live = await opened;
    for (let tries = 0; ; tries++) {
      const host = live.host, healthy = !host.trapped, answer = host.exchange(here(request));
      if (!host.trapped) return [host, answer];
      if (healthy && request.method !== "GET") request = { method: "GET", path: "/api/scene", headers: request.headers };
      if (tries === RETRIES) {
        reload(host.trapped);
        return [host, answer];
      }
      await reopened(live, host).catch(e => console.warn(`no host opened again · ${e.message}`));
    }
  };

  // Where no service worker takes the page, each media URL a scene names becomes a blob URL of the host's own answer,
  // made once, its file's name kept as its fragment for the painter, which reads a cursor's kind by it.
  const blobs = new Map();
  const blobbed = (host, url) => {
    if (!blobs.has(url)) {
      const r = host.exchange(here({ method: "GET", path: url, headers: {} }));
      if (r.status !== 200) return url;
      const bytes = "bytes" in r ? Uint8Array.from(atob(r.bytes), c => c.charCodeAt(0)) : new TextEncoder().encode(r.text);
      blobs.set(url, `${URL.createObjectURL(new Blob([bytes], { type: r.headers["Content-Type"] }))}#${url.split("?")[0].split("/").pop()}`);
    }
    return blobs.get(url);
  };
  navigator.serviceWorker?.addEventListener("message", async e => {
    const [, answer] = await answered({ method: "GET", path: e.data.path, headers: {} });
    const body = "bytes" in answer ? Uint8Array.from(atob(answer.bytes), c => c.charCodeAt(0)) : new TextEncoder().encode(answer.text);
    e.ports[0].postMessage({ status: answer.status, headers: answer.headers, body }, [body.buffer]);
  });
  /** What the host wrote after the last POST, kept: what a page loading again (the painter following its site) waits on. */
  let keeping = Promise.resolve();
  window.HOST = {
    exchange: async request => {
      const [host, answer] = await answered(request), { lost } = await opened, timeline = window.HOST.timeline;
      // The decider ready: the module's start (timeline.began) to the first scene it answers, as startup is measured.
      if (request.path.startsWith("/api/scene") && !("scene" in timeline)) timeline.scene = performance.now();
      if (request.method === "POST") keeping = keep(host).catch(unkept);
      const asked = answer.headers?.["X-Shell-Person"];
      if (asked) port.then(p => (asked === "signin" ? p.signIn() : p.signOut())).catch(e => console.warn(`${asked} · ${e.message}`));
      if (lost && typeof answer.text === "string") answer.text = answer.text.replace(/"(\/api\/asset\/[^"]*)"/g, (_, url) => `"${blobbed(host, url)}"`);
      return answer;
    },
    /** How many hosts the page opened again, each after its module trapped. */
    reopened: 0,
    /** Settles once what the host wrote is kept in IndexedDB, for a page about to load again. */
    kept: () => keeping,
  };
})();
