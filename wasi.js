// WASI preview1 as a page gives it to the host core (hosts/web/core): every function the module imports, and
// nothing more. Its file system is the core's own store, read through the module's exports (shell_web_kind, _read
// and _names), so a file the exchange or the product reads by its path is the bundle file the page gave it; the one
// folder it opens is `/`, and it opens nothing for writing, since every file the host writes is the store's, kept in
// memory. Its clock is the page's, its randomness the page's crypto, and its standard streams the caller's.

const E = { ok: 0, badf: 8, inval: 28, nametoolong: 37, noent: 44, nosys: 52, notdir: 54, rofs: 69 };
const TYPE = { chr: 2, dir: 3, file: 4 };
const CREAT = 1, DIRECTORY = 2, TRUNC = 8, FD_WRITE = 1n << 6n, ALL = (1n << 64n) - 1n;

/** The WASI imports of a module whose exports `exports()` answers once it is instantiated · `io` holds what its standard
 * input reads (`stdin`, bytes, read from `at`) and is told each run of bytes it writes to its standard output (`out`) and
 * error (`err`), each read as it is used, so a caller gives each run an input of its own. */
export function wasi(exports, io) {
  const utf8 = new TextEncoder(), text = new TextDecoder();
  // Each open file and folder by its descriptor: 0 to 2 the standard streams, 3 the root every path is opened from.
  const fds = new Map([[0, { stream: true }], [1, { stream: true }], [2, { stream: true }], [3, { path: "/", dir: true }]]);
  let next = 4;
  const x = () => exports();
  const view = () => new DataView(x().memory.buffer);
  const bytes = (at, len) => new Uint8Array(x().memory.buffer, at, len);
  /** A path's text placed in the module's memory for an export to read: (pointer, length), let go by `free`. */
  const placed = path => {
    const raw = utf8.encode(path), at = x().shell_alloc(Math.max(raw.length, 1));
    bytes(at, raw.length).set(raw);
    return [at, raw.length];
  };
  const free = ([at, len]) => x().shell_dealloc(at, Math.max(len, 1));
  /** What the store holds at `path`: a file's size, -2 a folder, -1 nothing. */
  const kind = path => {
    const p = placed(path);
    try { return Number(x().shell_web_kind(...p)); } finally { free(p); }
  };
  /** The path `rel` names from the folder open at `dirfd`, each `.` and `..` resolved by name · null for no folder. */
  const joined = (dirfd, rel) => {
    const base = fds.get(dirfd);
    if (!base?.dir) return null;
    const parts = [];
    for (const part of `${base.path}/${rel}`.split("/")) {
      if (part === "..") parts.pop(); else if (part !== "" && part !== ".") parts.push(part);
    }
    return "/" + parts.join("/");
  };
  const named = (at, len) => text.decode(bytes(at, len).slice());
  /** A filestat at `at`: its device, inode, type, links, size and three times, 64 bytes. */
  const stat = (at, size) => {
    const v = view();
    for (let i = 0; i < 64; i += 8) v.setBigUint64(at + i, 0n, true);
    v.setUint8(at + 16, size === null ? TYPE.chr : size === -2 ? TYPE.dir : TYPE.file);
    v.setBigUint64(at + 24, 1n, true);
    v.setBigUint64(at + 32, BigInt(Math.max(size ?? 0, 0)), true);
  };
  const nothing = (count, size) => { view().setUint32(count, 0, true); view().setUint32(size, 0, true); return E.ok; };

  /** Now on clock `id`, in nanoseconds: the page's wall clock (0) or its monotonic one (1) · null for any other. */
  const now = id => id === 0 ? BigInt(Date.now()) * 1000000n : id === 1 ? BigInt(Math.round(performance.now() * 1e6)) : null;

  const imports = {
    // The module is given no arguments, as no environment: its root is the page, which hands it everything else.
    args_get: () => E.ok,
    args_sizes_get: nothing,
    environ_get: () => E.ok,
    environ_sizes_get: nothing,
    // A sleep (a clock subscription, 48 bytes each) held until its deadline, since a page's thread may not block; the
    // earliest deadline answers, with every subscription then due as an event (32 bytes each), as poll does.
    poll_oneoff: (subs, events, count, done) => {
      const v = view(), due = [];
      for (let i = 0; i < count; i++) {
        const at = subs + i * 48, id = v.getUint32(at + 16, true), wait = v.getBigUint64(at + 24, true);
        const start = now(id);
        if (v.getUint8(at + 8) !== 0 || start === null) return E.inval;
        due.push([v.getBigUint64(at, true), id, v.getUint16(at + 40, true) & 1 ? wait : start + wait]);
      }
      const first = due.reduce((a, d) => (d[2] - now(d[1]) < a[2] - now(a[1]) ? d : a), due[0]);
      while (first && now(first[1]) < first[2]);
      const fired = due.filter(([, id, deadline]) => now(id) >= deadline);
      fired.forEach(([userdata], i) => {
        const at = events + i * 32;
        for (let b = 0; b < 32; b += 8) view().setBigUint64(at + b, 0n, true);
        view().setBigUint64(at, userdata, true);
      });
      view().setUint32(done, fired.length, true);
      return E.ok;
    },
    clock_time_get: (id, _precision, at) => {
      const ns = now(id);
      if (ns === null) return E.inval;
      view().setBigUint64(at, ns, true);
      return E.ok;
    },
    random_get: (at, len) => {
      for (let i = 0; i < len; i += 65536) crypto.getRandomValues(bytes(at + i, Math.min(65536, len - i)));
      return E.ok;
    },
    fd_prestat_get: (fd, at) => {
      if (fd !== 3) return E.badf;
      view().setUint8(at, 0);
      view().setUint32(at + 4, 1, true);
      return E.ok;
    },
    fd_prestat_dir_name: (fd, at, len) => {
      if (fd !== 3) return E.badf;
      if (len < 1) return E.nametoolong;
      bytes(at, 1)[0] = 0x2f;
      return E.ok;
    },
    fd_fdstat_get: (fd, at) => {
      const f = fds.get(fd);
      if (!f) return E.badf;
      const v = view();
      v.setUint8(at, f.stream ? TYPE.chr : f.dir ? TYPE.dir : TYPE.file);
      v.setUint16(at + 2, 0, true);
      v.setBigUint64(at + 8, f.stream ? ALL : ALL & ~FD_WRITE, true);
      v.setBigUint64(at + 16, ALL & ~FD_WRITE, true);
      return E.ok;
    },
    fd_filestat_get: (fd, at) => {
      const f = fds.get(fd);
      if (!f) return E.badf;
      stat(at, f.stream ? null : kind(f.path));
      return E.ok;
    },
    path_filestat_get: (dirfd, _flags, at, len, into) => {
      const path = joined(dirfd, named(at, len));
      if (path === null) return E.badf;
      const size = kind(path);
      if (size === -1) return E.noent;
      stat(into, size);
      return E.ok;
    },
    path_open: (dirfd, _dirflags, at, len, oflags, rights, _inheriting, _fdflags, into) => {
      const path = joined(dirfd, named(at, len));
      if (path === null) return E.badf;
      if (oflags & (CREAT | TRUNC) || BigInt.asUintN(64, rights) & FD_WRITE) return E.rofs;
      const size = kind(path);
      if (size === -1) return E.noent;
      if (oflags & DIRECTORY && size !== -2) return E.notdir;
      const fd = next++;
      fds.set(fd, size === -2 ? { path, dir: true } : { path, at: 0n, held: placed(path) });
      view().setUint32(into, fd, true);
      return E.ok;
    },
    fd_read: (fd, iovs, count, into) => {
      const f = fds.get(fd);
      if (!f || f.dir || fd === 1 || fd === 2) return E.badf;
      let read = 0;
      for (let i = 0; i < count; i++) {
        const v = view(), buf = v.getUint32(iovs + 8 * i, true), len = v.getUint32(iovs + 8 * i + 4, true);
        let n;
        if (f.stream) {
          n = Math.min(len, io.stdin.length - io.at);
          bytes(buf, n).set(io.stdin.subarray(io.at, io.at + n));
          io.at += n;
        } else {
          n = Number(x().shell_web_read(...f.held, f.at, buf, len));
          if (n < 0) return E.noent;
          f.at += BigInt(n);
        }
        read += n;
        if (n < len) break;
      }
      view().setUint32(into, read, true);
      return E.ok;
    },
    fd_write: (fd, iovs, count, into) => {
      if (fd !== 1 && fd !== 2) return E.badf;
      let written = 0;
      for (let i = 0; i < count; i++) {
        const v = view(), buf = v.getUint32(iovs + 8 * i, true), len = v.getUint32(iovs + 8 * i + 4, true);
        (fd === 1 ? io.out : io.err)(bytes(buf, len).slice());
        written += len;
      }
      view().setUint32(into, written, true);
      return E.ok;
    },
    fd_readdir: (fd, at, len, cookie, into) => {
      const f = fds.get(fd);
      if (!f?.dir) return E.badf;
      if (!f.names) {
        const p = placed(f.path), list = x().shell_web_names(...p);
        free(p);
        if (!list) return E.notdir;
        const raw = new Uint8Array(x().memory.buffer, list);
        f.names = JSON.parse(text.decode(raw.slice(0, raw.indexOf(0))));
        x().shell_free(list);
      }
      // Each entry: the cookie of the next, an inode, its name's length and its type, 24 bytes, then its name.
      const pieces = [];
      for (let i = Number(cookie); i < f.names.length; i++) {
        const name = utf8.encode(f.names[i]), head = new DataView(new ArrayBuffer(24));
        head.setBigUint64(0, BigInt(i + 1), true);
        head.setBigUint64(8, BigInt(i + 1), true);
        head.setUint32(16, name.length, true);
        head.setUint8(20, kind(joined(fd, f.names[i])) === -2 ? TYPE.dir : TYPE.file);
        pieces.push(new Uint8Array(head.buffer), name);
      }
      let used = 0;
      for (const piece of pieces) {
        const n = Math.min(piece.length, len - used);
        bytes(at + used, n).set(piece.subarray(0, n));
        used += n;
        if (used === len) break;
      }
      view().setUint32(into, used, true);
      return E.ok;
    },
    fd_close: fd => {
      const f = fds.get(fd);
      if (!f || fd < 4) return E.badf;
      if (f.held) free(f.held);
      fds.delete(fd);
      return E.ok;
    },
    path_readlink: (dirfd, at, len) => {
      const path = joined(dirfd, named(at, len));
      if (path === null) return E.badf;
      return kind(path) === -1 ? E.noent : E.inval;
    },
    path_create_directory: () => E.rofs,
    path_rename: () => E.rofs,
    // A reset's moves and its undo's removals are the store's in memory (`memory::rename`, `memory::remove`): the disk is read-only.
    path_unlink_file: () => E.rofs,
    path_remove_directory: () => E.rofs,
    poll_oneoff: () => E.nosys,
    // The page runs the core on its one thread, so a spinning channel's yield (std's `thread::yield_now`) has no other to
    // give way to: it returns at once.
    sched_yield: () => E.ok,
    proc_exit: code => { throw new Error(`the host core exited ${code}`); },
  };
  return { wasi_snapshot_preview1: imports };
}
