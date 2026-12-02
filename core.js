// The host core in a page: SHELL's exchange as the WebAssembly module core/ builds, its store the bundle the page
// gives it, held in the module's memory, and a host opened on it that answers one request at a time as JSON in and JSON
// out (LANES seam 3) through the host core's C ABI. Nothing here decides anything a host answers: it hands bytes in and
// out. The page (boot.js) loads it, and so does the web host's law in each engine (`shell host web law`). WASI comes
// from beside it under the same site it was loaded as (its own `?site=`), so a host's cache never pairs it with another
// site's.
const { wasi } = await import(new URL(`./wasi.js${new URL(import.meta.url).search}`, import.meta.url));

const utf8 = new TextEncoder(), text = new TextDecoder();

/** A host opened in a new instance of `module` (a WebAssembly.Module): its store the folder `root` (an absolute path)
 * holding `files` ([its path inside the folder, its bytes]) and `kept` (what the host wrote there at an earlier open,
 * given back as its own), beside each folder of `apart` mounted empty (a state kept apart), opened on `config`
 * (Host::open's: `token`, `clock`, `hosts`, `state` …) · answers the host, and when each step of its start ended. */
export async function open({ module, root, files, kept = [], apart = [], config }) {
  const io = { stdin: new Uint8Array(), at: 0, out: () => {}, err: bytes => console.warn(text.decode(bytes).trimEnd()) };
  let x = null, trapped = null;
  const began = performance.now();
  x = (await WebAssembly.instantiate(module, wasi(() => x, io))).exports;
  const instantiated = performance.now();
  const mem = () => new Uint8Array(x.memory.buffer);
  /** `raw` in a buffer of the module's own, a NUL after it, zeroed as shell_alloc gives one. */
  const placed = raw => {
    const at = x.shell_alloc(raw.length + 1);
    mem().set(raw, at);
    return at;
  };
  const read = at => {
    const m = mem();
    return text.decode(m.slice(at, m.indexOf(0, at)));
  };
  /** An export asked with a text as (pointer, length). */
  const asked = (fn, said, ...rest) => {
    const raw = utf8.encode(said), at = placed(raw);
    try { return fn(at, raw.length, ...rest); } finally { x.shell_dealloc(at, raw.length + 1); }
  };
  /** A file handed to the store at its absolute `path`, which takes the buffer whatever comes of it. */
  const handed = (fn, path, bytes) => {
    const at = x.shell_alloc(bytes.length);
    mem().set(bytes, at);
    if (asked(fn, path, at, bytes.length)) throw new Error(`the store refused ${path}`);
  };
  const mount = folder => { if (asked(x.shell_web_mount, folder)) throw new Error(`no folder mounts at ${folder}`); };
  mount(root);
  apart.forEach(mount);
  for (const [path, bytes] of files) handed(x.shell_web_put, `${root}/${path}`, bytes);
  for (const [path, bytes] of kept) handed(x.shell_web_keep, `${root}/${path}`, bytes);
  const mounted = performance.now();
  const opening = config => {
    const said = utf8.encode(JSON.stringify({ ...config, root })), at = placed(said);
    try { return x.shell_open(at); } finally { x.shell_dealloc(at, said.length + 1); }
  };
  let handle = opening(config);
  const opened = performance.now();
  const host = {
    /** One request answered as JSON text, its headers in the order a server sends them; a module that trapped answers
     * every request after 500, with why, for nothing it holds can be trusted again, and its page opens another (boot.js). */
    ask(request) {
      if (trapped) return JSON.stringify({ status: 500, headers: { "Content-Type": "application/json; charset=utf-8" }, text: JSON.stringify({ error: trapped }) });
      try {
        const raw = utf8.encode(JSON.stringify(request)), at = placed(raw), answer = x.shell_exchange(handle, at);
        x.shell_dealloc(at, raw.length + 1);
        const said = read(answer);
        x.shell_free(answer);
        return said;
      } catch (e) {
        trapped = `the host core trapped · ${e.message}`;
        return host.ask(request);
      }
    },
    /** One request answered, as an OS host's exchange answers it. */
    exchange: request => JSON.parse(host.ask(request)),
    /** The host closed and opened again on `config` in the same store, each folder of `afresh` emptied first. */
    reopen(config, afresh = []) {
      x.shell_close(handle);
      afresh.forEach(mount);
      handle = opening(config);
    },
    /** A file given to the store at its absolute `path` as the host's own. */
    keep: (path, bytes) => handed(x.shell_web_keep, path, bytes),
    /** Every file the host wrote in its store, as it reads now: [its path inside the folder, its bytes] · none from a
     * module that trapped. */
    kept() {
      if (trapped) return [];
      try {
        const at = asked(x.shell_web_kept, root), said = read(at);
        x.shell_free(at);
        return Object.entries(JSON.parse(said)).map(([path, b64]) => [path, Uint8Array.from(atob(b64), c => c.charCodeAt(0))]);
      } catch (e) {
        trapped = `the host core trapped · ${e.message}`;
        return [];
      }
    },
    /** Why the module trapped, null while it has not: a page opens its host again on a new instance (boot.js). */
    get trapped() { return trapped; },
    close() { x.shell_close(handle); },
    /** When each step of the start ended: the module instantiated, the bundle handed in, the host opened. */
    timeline: { began, instantiated, mounted, opened },
    /** The module's memory, in bytes. */
    memory: () => x.memory.buffer.byteLength,
  };
  // What the law's build alone exports (WEB.json `core.law`): CHECK's sessions job, and a trap forced on the module.
  if (x.shell_web_sessions) {
    /** CHECK's sessions job on `input` as its standard input: its exit code, what it wrote, and when each line it wrote
     * to its standard output ended (performance.now()). */
    host.sessions = input => {
      const streams = [[], []], decoders = [new TextDecoder(), new TextDecoder()], stamps = [], kept = { out: io.out, err: io.err };
      const told = i => b => {
        streams[i].push(decoders[i].decode(b, { stream: true }));
        if (i === 0) { const now = performance.now(); for (const c of b) if (c === 10) stamps.push(now); }
      };
      Object.assign(io, { stdin: utf8.encode(input), at: 0, out: told(0), err: told(1) });
      try {
        const began = performance.now(), code = x.shell_web_sessions();
        return { code, began, stamps, stdout: streams[0].join("") + decoders[0].decode(), stderr: streams[1].join("") + decoders[1].decode() };
      } finally {
        Object.assign(io, { stdin: new Uint8Array(), at: 0 }, kept);
      }
    };
  }
  if (x.shell_web_trap) {
    /** The module made to trap now, caught as a trap in any request is. */
    host.trap = () => {
      try { x.shell_web_trap(); } catch (e) { trapped = `the host core trapped · ${e.message}`; }
    };
  }
  return host;
}
