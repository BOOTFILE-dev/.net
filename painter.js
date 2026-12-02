"use strict";
// The desktop's painter, which both pages load: the inspector (shell.html) and the kiosk (kiosk.html), the desktop
// alone, which device hosts embed. The product decides every box and paint (crates/shell-desktop/src/pixels.rs); this
// places each region where the product put it, in the order the product painted them, and paints each window's
// document by UI's painter (document.js, loaded before it), and decides nothing. It reads no skin token. It talks to its
// host through the exchange the host gives it, else over HTTP (document.js `exchange`).
const TOKEN = document.querySelector('meta[name="boot-token"]').content;
const $ = id => document.getElementById(id);
const desk = $("desk");
let scene = null, version = -1, rung = "pixels";

/** What a page adds around the painter: the inspector its other rung and its audit, the kiosk nothing. */
const page = {
  session() {},        // each session the host answers
  async other() {},    // the page's own rung, loaded where it shows one other than pixels
  answer() {},         // an event's answer on that rung
  shown() { status("", false); },   // after each load and each answer: the kiosk's failure, if one shows, is over
  painted() {},        // after each render
};

/** The device the page runs on, as its host names it in the page's address (`?form=tv`, FORMS.json): the desktop's,
 * where it names none. */
const FORM = new URLSearchParams(location.search).get("form");
let read = 100;   // the text size the scene shown was asked at
let sizedAt = "";   // the desk size it was asked at
const deskSize = () => `${desk.clientWidth || 1280}x${desk.clientHeight || 800}`;
/** One request to the host (document.js `exchange`), the same headers either way. Every request says how large
 * the desktop is, on a device other than the desktop which device it is, and at a text size other than the product's
 * own which size it is: the product lays the pixel rung out at exactly that size, for that device, at that text size. */
async function api(path, body) {
  const view = deskSize(), method = body === undefined ? "GET" : "POST", size = textSize();
  const headers = { "X-Boot-Token": TOKEN, "X-Boot-Viewport": view, ...(FORM ? { "X-Boot-Form": FORM } : {}),
                    ...(size !== 100 ? { "X-Boot-Text": String(size) } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
  if (path !== "/api/session") { read = size; sizedAt = view; }
  return exchange(method, path, headers, body);
}
/** What went wrong, where the page shows it: the inspector's status line; the kiosk has none, and logs it. */
/** What went wrong, where the page shows it: the inspector's status line; the kiosk, which has none, over the desk, as an
 * alert a screen reader says, until its host answers again. */
function status(text, bad) {
  const line = $("status");
  if (line) { line.textContent = text; line.className = bad ? "bad" : ""; return; }
  let alert = $("failed");
  if (!bad) { alert?.remove(); return; }
  if (!alert) {
    alert = document.createElement("div");
    alert.id = "failed";
    alert.setAttribute("role", "alert");
    document.body.appendChild(alert);
  }
  alert.textContent = `The desktop's host did not answer · ${text}${elsewhere()}`;
  console.warn(text + elsewhere());
}

// ── the pixel rung, as the product painted it: every region at its box, every paint its own ──
/** A region's box as CSS, from the top left of the box it stands in. */
const place = (b, o = [0, 0]) => `left:${b[0] - o[0]}px;top:${b[1] - o[1]}px;width:${b[2]}px;height:${b[3]}px`;
/** A region's place in the desk, and its role and name where the frame gives it one (`role`, `name`): what a person
 * acts on, named as it shows or as GLYPH says it, and each bar and menu holding what is named inside it. */
const at = r => `data-region="${esc(r.region)}" data-box="${r.box.join(",")}"${r.role ? ` role="${esc(r.role)}"` : ""}${r.name ? ` aria-label="${esc(r.name)}"` : ""}`;
/** What each role the frame answers holds, as WAI-ARIA requires a container to own its items: a menu its menu items. */
const OWNED = { menu: "menuitem" };
const img = (src, s, extra = "") => src ? `<img src="${esc(src)}" alt="" draggable="false" style="flex:none;width:${len(s)};height:${len(s)};${extra}">` : "";
/** A role icon of the skin a look paints in, where the host has it (.skins/ASSETS.json). */
function art(key, role) {
  if (!role) return null;
  const media = key === "desktop" ? scene.assets : scene.worn?.[key.slice("view:".length)]?.assets;
  return media?.icons?.[role] || null;
}

// ── the skin's own media (.skins/ASSETS.json): cursors as CSS, sounds on what the reducer did ──
const still = url => url && !/\.ani$/i.test(decodeURIComponent(url.split("?")[0]));
function cursors() {
  const c = scene.assets?.cursors || {};
  const rule = (sel, role) => c[role] ? `${sel} { cursor: ${still(c[role]) ? `url("${c[role]}"), ` : ""}${role} !important; }` : "";
  return [rule("#desk, #desk *", "default"), rule("#desk .grip.se", "nwse-resize"), rule("#desk .grip.e", "ew-resize"),
          rule("#desk .grip.s", "ns-resize"), rule("#desk.busy, #desk.busy *", "progress")].join(" ");
}
let audible = localStorage.getItem("boot-sound") !== "off", greeted = null;
function play(event) {
  const url = audible && scene?.assets?.sounds?.[event];
  return url ? new Audio(url).play().then(() => true, () => false) : Promise.resolve(false);
}
/** The skin greets each session and each change of skin; a browser that will not play before a gesture plays at the first. */
async function greet() {
  if (!scene || greeted === scene.skin) return;
  greeted = scene.skin;
  if (await play("startup")) return;
  const once = () => { removeEventListener("pointerdown", once, true); removeEventListener("keydown", once, true); play("startup"); };
  addEventListener("pointerdown", once, true); addEventListener("keydown", once, true);
}
function heard(before, after, effects) {
  const was = before?.windows || {};
  let sound = null;
  for (const [id, s] of Object.entries(after.windows)) {
    const p = was[id];
    if (p === undefined || p === s) continue;
    sound = s === "minimized" ? "minimize" : s === "closed" ? "close" : s === "maximized" ? "maximize" : p === "closed" ? "open" : "restore";
  }
  if (!sound && (effects || []).some(e => e.continuation)) sound = "select";
  if (sound) play(sound);
}

// ── the desktop, region by region ──
const scrolled = {};      // view → the document's scroll position, kept across repaints
let painted = null;       // the frame the product painted
let placed = { regions: 0, off: [] };   // how many regions stand where the product put them, measured
const rasters = new Map();
/** The procedural wallpaper the product rasterized (base64 RGB), as an image this page can stretch. */
function rasterUrl(r) {
  if (!rasters.has(r.rgb)) {
    const c = document.createElement("canvas");
    c.width = r.w; c.height = r.h;
    const g = c.getContext("2d"), im = g.createImageData(r.w, r.h), bytes = atob(r.rgb);
    for (let i = 0; i < r.w * r.h; i++) for (let k = 0; k < 4; k++) im.data[i * 4 + k] = k < 3 ? bytes.charCodeAt(i * 3 + k) : 255;
    g.putImageData(im, 0, 0);
    rasters.clear();
    rasters.set(r.rgb, c.toDataURL());
  }
  return rasters.get(r.rgb);
}
function paintWall(r) {
  const url = r.image ? `/api/wallpaper/${encodeURIComponent(r.image)}.png?t=${TOKEN}` : null;
  const bg = url ? `${r.color} url("${url}") ${r.focal} / cover no-repeat` : r.raster ? `${r.color} url(${rasterUrl(r.raster)}) center / 100% 100% no-repeat` : r.color;
  return `<div class="wall" ${at(r)} style="${place(r.box)};background:${bg}"></div>`;
}
function paintIcon(r) {
  const icon = art("desktop", r.art);
  const face = icon ? img(icon, "icon-art") : `${r.highlight ? `<span class="hi" style="${r.highlight}"></span>` : ""}<span class="initial" style="--ink:${r.ink}">${esc(r.initial)}</span>`;
  return `<div class="icon" ${at(r)} data-launch="${esc(r.view)}" style="${place(r.box)}"><div class="tile" style="${icon ? "" : r.tile}">${face}</div><div class="name" style="${r.label}">${esc(r.title)}</div></div>`;
}
/** A window's own paint: its frame, then its edge over the parts the product paints inside it, each a region of its
 * own placed between the two (`render`). */
const paintWindow = r => `<div class="win${r.active ? " active" : ""}" ${at(r)} data-view="${esc(r.view)}" data-focus="${esc(r.view)}" data-look="${esc(r.look)}" data-shape="${esc(r.shape)}" style="${place(r.box)};${r.style}"><div class="bg" style="${r.bg}"></div><div class="edge" style="${r.edge}"></div></div>`;
const paintBar = (r, frame, w) => `<div class="bar" ${at(r)} data-bar="${esc(r.view)}" style="${place(r.box, w.box)};${r.style}"></div>`;
function paintTitle(r, frame, w) {
  const icon = art(w.look, r.art);
  return `<div class="title${r.center ? " center" : ""}" ${at(r)} style="${place(r.box, w.box)};${r.style}">${icon ? img(icon, "title-icon", `margin-left:${r.badge}`) : ""}<span class="${r.plate ? "plate" : ""}" style="${r.plate || ""}">${esc(r.text)}</span></div>`;
}
const paintControl = (r, frame, w) => `<button class="ctl" ${at(r)} data-control="${esc(r.control)}" title="${esc(r.name)}" style="${place(r.box, w.box)};${r.style}"><span style="${r.fill}"></span>${r.gloss ? `<span style="${r.gloss}"></span>` : ""}<span class="glyph${r.hidden ? " hide" : ""}">${esc(r.glyph)}</span></button>`;
function paintDocument(r, frame, w) {
  const L = frame.looks[w.look], doc = documentHtml(scene.views.find(v => v.id === r.view), L, w.code, frame);
  return `<div class="body document" ${at(r)} data-view="${esc(r.view)}" style="${place(r.box, w.box)}">
    ${doc.head ? `<div class="dhead" style="padding:${L.half} ${L.pad};border-bottom:${w.rule}">${doc.head}</div>` : ""}
    <div class="scroll" data-view="${esc(r.view)}" style="padding:${L.pad}">${doc.body}</div>
    ${doc.foot ? `<div class="dfoot" style="padding:${L.half} ${L.pad};border-top:${w.rule}">${doc.foot}</div>` : ""}</div>`;
}
const paintGrip = (r, frame, w) => `<div class="grip ${esc(r.grip)}" ${at(r)} data-grip="${esc(r.grip)}" style="${place(r.box, w.box)}"></div>`;
/** A bar: the menu bar, the taskbar or a side dock, with what the product put on it. Its clock is the host's time, shown
 * and read again as the frame says (`clock`, `tick`), never paint. */
function paintBars(r, frame) {
  const L = frame.looks.desktop, said = scene.status.join(frame.words.segment);
  const start = s => {
    const icon = art("desktop", s.art);
    const face = s.face === "logo" ? img(icon, s.icon) : s.face === "dots" ? `<span class="dots">${"<i></i>".repeat(9)}</span>`
      : `${img(icon, s.icon, `margin-right:${len("task-icon-gap")}`)}<span class="t">${esc(s.label)}</span>`;
    return `<button data-menu="1" title="${esc(s.label)}" style="${s.style}">${face}</button>`;
  };
  const task = t => {
    const icon = art("desktop", t.art);
    const face = r.compact && icon ? img(icon, "task-art") : `${img(icon, "task-icon", `margin-right:${len("task-icon-gap")}`)}<span class="t">${esc(t.title)}</span>`;
    return `<button data-task="${esc(t.view)}" title="${esc(t.title)}" style="${r.pill}${t.on ? `;${r.on}` : ""}${t.minimized ? `;${L.muted}` : ""}">${face}${t.on ? `<span class="mark" style="${r.mark}"></span>` : ""}</button>`;
  };
  const act = (l, i) => `<button data-cyoa="${i}" data-focus="cyoa:${i}" title="${esc(l)}" style="${r.act};${r.cyoa}${r["pressed-at"] === i ? `;${r.pressed}` : ""}"><span class="t">${esc(l)}</span></button>`;
  const actions = r["cyoa-here"] ? `<span class="sep"></span>${scene.taskbar.map(act).join("")}` : "";
  const tray = r.tray ? `<span class="tray" title="${esc(said)}">${esc(said)}</span><span class="tray clock"></span>` : "";
  const tasks = (r.tasks || []).map(task).join("");
  const kind = r.region === "taskbar" ? "task" : r.region;
  let inner;
  if (r.region === "menubar") inner = `<div class="left">${r.start ? start(r.start) : ""}${r.app ? `<b class="app">${esc(r.app)}</b>` : ""}${actions}</div><div class="right">${tray}</div>`;
  else if (r.region === "dock") inner = `<div class="col">${r.start && !r["start-end"] ? start(r.start) : ""}${tasks}${actions}</div><div class="col end">${r.start && r["start-end"] ? start(r.start) : ""}${tray}</div>`;
  else {
    const group = (r.start ? start(r.start) : "") + tasks;
    inner = `<div class="left">${r.centered ? actions : group + actions}</div><div class="mid">${r.centered ? group : ""}</div><div class="right">${tray}</div>`;
  }
  const grid = kind === "task" ? `grid-template-columns:${r.centered ? "minmax(0, 1fr) auto minmax(0, max-content)" : "minmax(0, max-content) 0 minmax(0, 1fr)"};` : "";
  return `<div class="${kind}" ${at(r)} style="${place(r.box)};${grid}${r.style}">${inner}</div>`;
}
/** The start menu as the product drew it: its apps the views, its actions the CYOA, every part at the height the
 * product summed its box from. */
function paintMenu(r, frame) {
  const L = frame.looks.desktop, apps = r.apps === "none" ? [] : scene.views, actions = scene.taskbar, user = scene.user || "";
  const item = (kind, i, title, icon, style) => {
    const attrs = (kind === "app" ? `data-launch="${esc(apps[i].id)}" data-focus="menu:${i}"` : `data-cyoa="${i}"`) + (OWNED[r.role] ? ` role="${OWNED[r.role]}"` : "");
    if (style === "tiles") return `<button class="mi tile" ${attrs} style="${r.tile};${r.tiles[i]}">${img(icon, "menu-art")}<span>${esc(title)}</span></button>`;
    if (style === "grid") return `<button class="mi cell" ${attrs} style="${r.cell}">${icon ? img(icon, "menu-art") : `<span class="init" style="${r.initial}">${esc(r.initials[kind][i])}</span>`}<span>${esc(title)}</span></button>`;
    const lead = kind === "app" && r.icon ? (icon ? img(icon, r.icon) : `<span style="width:${r.icon}px;flex:none"></span>`) : "";
    return `<button class="mi row" ${attrs} style="${kind === "app" ? r.row : r.action}">${lead}<span>${esc(title)}</span></button>`;
  };
  const list = (kind, items, style) => items.length ? `<div class="mlist ${esc(style)}">${items.map((x, i) => kind === "app" ? item(kind, i, x.title, art("desktop", r.art[i]), style) : item(kind, i, x, null, style)).join("")}</div>` : "";
  const field = `<div class="msearch" style="${r.field}">${img(art("desktop", "search"), "search-icon")}<span style="${L.muted}">${esc(frame.words.search)}</span></div>`;
  const person = `<div class="muser">${img(art("desktop", "user"), r.header ? "avatar-head" : "avatar", r.header ? `border-radius:${len("avatar-radius")}` : frame.styles.avatar)}<b>${esc(user)}</b></div>`;
  const columns = r.two
    ? `<div class="mcols"><div class="mcol">${list("app", apps, r.apps)}</div><div class="mcol right" style="${r.column}">${list("action", actions, r.actions)}</div></div>`
    : `${list("app", apps, r.apps)}${apps.length && actions.length ? `<div class="mrule" style="${r.rule}"></div>` : ""}${list("action", actions, r.actions)}`;
  const content = `${r.header ? `<div class="mhead" style="${r.header}">${person}</div>` : ""}${r.search === "top" ? field : ""}<div class="mbody">${columns}</div>${r.search === "bottom" ? field : ""}${r.footer ? `<div class="mfoot" style="${r.footer}">${person}</div>` : ""}`;
  const banner = r.banner ? `<div class="mbanner" style="${r.banner.band}"><span style="--ink:${r.banner.stops}">${esc(r.banner.text)}</span></div>` : "";
  return `<div class="menu${r.screen ? " screen" : ""}" ${at(r)} data-anchor="${esc(r.anchor)}" style="${place(r.box)};${r.style}">${banner}<div class="mmain" style="${r.main}">${content}</div></div>`;
}
const paintSnap = r => `<div class="snap" ${at(r)} data-side="${esc(r.side)}" style="${place(r.box)};${r.style}"></div>`;
/** Each region the product paints, by its kind; a window holds its parts. */
const PAINT = { wall: paintWall, icon: paintIcon, window: paintWindow, "title-bar": paintBar, title: paintTitle, control: paintControl, document: paintDocument, grip: paintGrip, menubar: paintBars, taskbar: paintBars, dock: paintBars, menu: paintMenu, snap: paintSnap };
const PARTS = new Set(["title-bar", "title", "control", "document", "grip"]);
/** Where each part the frame paints by name (`styles`) stands on the desk, as this painter makes its parts; the progress
 * bar's fill and the person's round picture take theirs where they are made. */
const STYLED = {
  page: "#desk", tile: "#desk .tile", chip: "#desk .chip", banner: "#desk .menu .mbanner span", initial: "#desk .menu .mi.cell .init",
  veiled: "#desk .menu.screen .mi.cell span:last-child", code: "#desk .doc pre", strong: "#desk strong, #desk b",
  separator: "#desk .sep", "dock-separator": "#desk .dock .sep", mark: "#desk .mark", "dock-mark": "#desk .dock .mark", dot: "#desk .dots i",
  hover: "#desk .icon:hover .name, #desk .actions button:hover, #desk .task button:hover, #desk .menubar button:hover, #desk .dock button:hover",
  figures: "#desk .when, #desk .tray",
};
/** The frame's lengths on the desk, each the custom property of its name; each part's paint the frame names; each
 * look's focus ring, motion, inline code and scrollbar, inside the windows that wear it; the open menu's chosen item
 * and ring; the skin's cursors. */
function rules(frame) {
  const out = [`#desk { ${Object.entries(frame.lengths || {}).map(([k, v]) => `--${k}: ${v};`).join(" ")} }`,
    ...Object.entries(STYLED).map(([name, at]) => `${at} { ${frame.styles[name]} }`)];
  for (const [key, L] of Object.entries(frame.looks))
    out.push(...lookRules(key === "desktop" ? "#desk" : `#desk .win[data-look="${CSS.escape(key)}"]`, L, frame.styles));
  const menu = frame.regions.find(r => r.region === "menu");
  if (menu) out.push(`#desk .menu .mi:hover, #desk .menu .mi.kfocus { ${menu.chosen} } #desk .menu .mi.kfocus { ${menu.ring} }`);
  return out.join("\n") + cursors();
}

// ── keyed painting: a region is patched only where its paint changed, and stands in the product's paint order ──
/** Each region's identity. The frame carries none, so it is derived from what the frame carries, deterministically: the
 * region's kind, its view, and its order among the frame's regions of that kind and view (`window:agents#0`). */
function keys(regions) {
  const seen = new Map();
  return regions.map(r => { const base = r.view == null ? r.region : `${r.region}:${r.view}`, n = seen.get(base) || 0; seen.set(base, n + 1); return `${base}#${n}`; });
}
const mold = document.createElement("template");
function make(html) { mold.innerHTML = html; return mold.content.firstElementChild; }
/** `a`'s attributes made `b`'s. */
function attrs(a, b) {
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
}
/** `old` brought to `fresh` in place, node by node, touching only the attributes, text and nodes that differ: what
 * stays keeps its scroll, its images and its transitions. Answers the node standing where `old` stood. */
function morph(old, fresh) {
  if (old.nodeType !== fresh.nodeType || old.nodeName !== fresh.nodeName) { old.replaceWith(fresh); return fresh; }
  if (old.nodeType !== Node.ELEMENT_NODE) { if (old.nodeValue !== fresh.nodeValue) old.nodeValue = fresh.nodeValue; return old; }
  attrs(old, fresh);
  const was = [...old.childNodes], now = [...fresh.childNodes];
  now.forEach((n, i) => i < was.length ? morph(was[i], n) : old.appendChild(n));
  for (let i = now.length; i < was.length; i++) was[i].remove();
  return old;
}
/** The longest run of `seq` already in ascending order, skipping -1, the heaviest by `weight` among runs as long: the
 * positions that need not move. */
function ascending(seq, weight) {
  const best = seq.map((v, k) => v < 0 ? [0, 0] : [1, weight[k]]), prev = seq.map(() => -1);
  const more = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
  let end = -1;
  seq.forEach((v, k) => {
    if (v < 0) return;
    for (let j = 0; j < k; j++) {
      const run = [best[j][0] + 1, best[j][1] + weight[k]];
      if (seq[j] >= 0 && seq[j] < v && more(run, best[k])) { best[k] = run; prev[k] = j; }
    }
    if (end < 0 || more(best[k], best[end])) end = k;
  });
  const keep = new Set();
  for (let k = end; k >= 0; k = prev[k]) keep.add(k);
  return keep;
}
/** `els` made the children of `parent` after `first` and before `last`, in order, moving the fewest, and of those the
 * lightest, since a moved element is laid out again with all it holds: answers those moved. */
function arrange(parent, els, first, last) {
  const now = new Map();
  for (let c = first ? first.nextElementSibling : parent.firstElementChild, i = 0; c && c !== last; c = c.nextElementSibling) now.set(c, i++);
  const seq = els.map(el => now.has(el) ? now.get(el) : -1), held = seq.filter(v => v >= 0), moved = [];
  const keep = held.every((v, i) => !i || held[i - 1] < v) ? new Set(seq.flatMap((v, k) => v < 0 ? [] : [k]))
    : ascending(seq, els.map(el => el.getElementsByTagName("*").length + 1));
  for (let k = els.length - 1, ref = last; k >= 0; ref = els[k--]) {
    if (keep.has(k)) continue;
    if (now.has(els[k])) moved.push(els[k]);
    parent.insertBefore(els[k], ref);
  }
  return moved;
}
let drawn = new Map();        // key → { el, html, parts }: each region as painted, a window's parts inside it
let where = new Map();        // key → "" where it stands at its box, the offset told where not, null where nothing shows
let ringed = null, ruled = null;
/** What the last render did to the desktop, by key: regions made, changed, moved and gone. */
let patched = { made: [], changed: [], moved: [], gone: [] };
const keyOf = new WeakMap();
/** The host's time as the frame shows it (`clock`): its hours and its minutes, in the person's own 12 or 24 hours. */
const clock = c => new Date().toLocaleTimeString([], { hour: c.hour, minute: c.minute });
let ticking = null, ticked = null;
/** Every clock on the desk read again now, and again when it next changes, on the frame's whole `every` milliseconds. */
function tick() {
  const c = painted.clock;
  for (const el of desk.querySelectorAll(".clock")) el.textContent = clock(c);
  clearTimeout(ticking);
  ticked = JSON.stringify(c);
  ticking = setTimeout(tick, c.every - Date.now() % c.every);
}

function render() {
  const frame = scene?.pixels?.frame;
  if (!frame) return;
  painted = frame;
  const ids = keys(frame.regions), top = [], windows = new Map();
  frame.regions.forEach((r, i) => {
    if (PARTS.has(r.region)) windows.get(r.view)?.push([ids[i], r]);
    else { top.push([ids[i], r]); if (r.region === "window") windows.set(r.view, []); }
  });
  const report = { made: [], changed: [], moved: [], gone: [] }, look = new Set(), back = new Set(), next = new Map();
  // A region new to the desk is made; one whose paint changed is brought to it in place, a window's own paint apart
  // from the parts inside it, which are regions of their own; one whose paint is the same is left alone.
  const patch = (key, html, was, shell) => {
    if (!was) {
      const el = make(html);
      keyOf.set(el, key); look.add(el); back.add(el); report.made.push(key);
      return { el, html, parts: new Map() };
    }
    if (was.html === html) return was;
    report.changed.push(key);
    const fresh = make(html);
    if (shell) for (const [a, b] of [[was.el, fresh], [was.el.firstElementChild, fresh.firstElementChild], [was.el.lastElementChild, fresh.lastElementChild]]) attrs(a, b);
    else { const el = morph(was.el, fresh); if (el !== was.el) { keyOf.set(el, key); back.add(el); was.el = el; } }
    look.add(was.el);
    if (shell) for (const p of was.parts.values()) look.add(p.el);
    was.html = html;
    return was;
  };
  for (const [key, r] of top) {
    const entry = patch(key, PAINT[r.region](r, frame), drawn.get(key), r.region === "window");
    next.set(key, entry);
    if (r.region !== "window") continue;
    const parts = new Map();
    for (const [k, p] of windows.get(r.view)) parts.set(k, patch(k, PAINT[p.region](p, frame, r), entry.parts.get(k), false));
    for (const [k, p] of entry.parts) if (!parts.has(k)) { p.el.remove(); report.gone.push(k); }
    report.moved.push(...arrange(entry.el, [...parts.values()].map(p => p.el), entry.el.firstElementChild, entry.el.lastElementChild));
    entry.parts = parts;
  }
  for (const [key, entry] of drawn) if (!next.has(key)) { entry.el.remove(); report.gone.push(key, ...entry.parts.keys()); }
  report.moved.push(...arrange(desk, [...next.values()].map(e => e.el), null, null));
  report.moved = report.moved.map(el => { look.add(el); back.add(el); return keyOf.get(el); });
  drawn = next;
  // A document made again, or moved, scrolls back to where its reader left it.
  for (const el of back) for (const s of el.querySelectorAll(".scroll")) if (scrolled[s.dataset.view] > 0) s.scrollTop = scrolled[s.dataset.view];
  if (JSON.stringify(frame.clock) !== ticked) tick();
  else for (const c of desk.querySelectorAll(".clock:empty")) c.textContent = clock(frame.clock);
  const css = rules(frame);
  if (css !== ruled) {
    let style = $("focus-style");
    if (!style) { style = document.createElement("style"); style.id = "focus-style"; document.head.appendChild(style); }
    style.textContent = ruled = css;
  }
  const st = scene.state, f = st.focus && desk.querySelector(`[data-focus="${CSS.escape(st.focus)}"]`), ring = f && !f.classList.contains("win") ? f : null;
  if (ring !== ringed) ringed?.classList.remove("kfocus");
  if (ring && !ring.classList.contains("kfocus")) ring.classList.add("kfocus");
  if (ring && ring !== ringed) ring.scrollIntoView({ block: "nearest" });
  ringed = ring;
  // Where each region stands, measured where something moved: the product's box exactly, or the difference is shown.
  // Every region is absolutely placed in the desk or in its window, so one nothing moved still stands where it was measured.
  if (look.size) {
    const d = desk.getBoundingClientRect();
    for (const x of look) {
      if (!x.getClientRects().length) { where.set(keyOf.get(x), null); continue; }
      const b = x.dataset.box.split(",").map(Number), m = x.getBoundingClientRect(), got = [m.left - d.left, m.top - d.top, m.width, m.height];
      where.set(keyOf.get(x), got.some((v, i) => Math.abs(v - b[i]) > 0.5) ? `${x.dataset.region} ${b.join(",")} at ${got.map(v => Math.round(v * 100) / 100).join(",")}` : "");
    }
  }
  const now = new Map(), off = [];
  let regions = 0;
  for (const key of ids) {
    if (!where.has(key)) continue;
    const w = where.get(key);
    now.set(key, w);
    if (w === null) continue;
    regions++;
    if (w) off.push(w);
  }
  where = now;
  placed = { regions, off };
  patched = report;
  const tally = `${regions - off.length}/${regions}`;
  if (desk.dataset.placed !== tally) desk.dataset.placed = tally;
  page.painted();
}
// ── interaction: the reducer's own events, named by what the pointer is on ──
async function send(event) {
  const before = scene?.state;
  desk.classList.add("busy");
  try {
    const answer = await api("/api/event", event);
    if (answer.rung === "pixels") { scene = answer; heard(before, answer.state, answer.effects); render(); }
    else if (rung === "pixels") await load();   // the session paints another rung: this page asks for its scene
    else page.answer(answer);
    page.shown(); poll();
  } catch (e) { status("event: " + e.message, true); play("error"); }
  finally { desk.classList.remove("busy"); }
}
let gesture = null, moved = false, swipe = null;
/** The screen edge a pointer is at, where the skin snaps to it: the side whose band (`zone`) the product answers holds the
 * pointer, none where no band does. */
function snapSide(e) {
  if (!painted) return null;
  const d = desk.getBoundingClientRect(), x = e.clientX - d.left, y = e.clientY - d.top;
  const held = painted.regions.find(r => r.region === "snap" && x >= r.zone[0] && x < r.zone[0] + r.zone[2] && y >= r.zone[1] && y < r.zone[1] + r.zone[3]);
  return held ? held.side : null;
}
/** A gesture moves a window and shows its snap previews in place; they are the product's again at the next render. */
function forget(win) {
  for (const el of [win, ...desk.querySelectorAll(".snap")]) { const e = drawn.get(keyOf.get(el)); if (e) e.html = null; }
}
desk.addEventListener("pointerdown", e => {
  desk.focus({ preventScroll: true });
  const win = e.target.closest(".win"), grip = e.target.closest(".grip"), bar = e.target.closest(".bar");
  moved = false; swipe = null;
  if (e.button !== 0) return;
  if (win) {
    const id = win.dataset.view, shape = win.dataset.shape, b = win.dataset.box.split(",").map(Number), r = { x: b[0], y: b[1], w: b[2], h: b[3] };
    if (grip && shape === "normal") gesture = { kind: "resize", id, el: win, x: e.clientX, y: e.clientY, r, edge: grip.dataset.grip };
    else if (bar && ["normal", "maximized", "left", "right"].includes(shape)) gesture = { kind: "drag", id, el: win, x: e.clientX, y: e.clientY, r };
  }
  if (gesture) desk.setPointerCapture(e.pointerId);
  // A finger or a pen moved across anything else is a gesture, sent as the motion it was: which gesture it makes, a page,
  // a back from the edge or a step, is the product's to name by the skin's thresholds (INTERACT `gesture`).
  else if (e.pointerType !== "mouse") swipe = { x: e.clientX, y: e.clientY, t: e.timeStamp, edge: e.clientX - desk.getBoundingClientRect().left };
});
// The browser took the motion (a scroller panned, two fingers zoomed): a window under way goes back where the product put it.
desk.addEventListener("pointercancel", () => {
  swipe = null;
  if (gesture) { const g = gesture; gesture = null; forget(g.el); render(); }
});
desk.addEventListener("pointermove", e => {
  // A press is a tap until it moves further than the frame's `slop` from where it went down: a motion from then on.
  if (swipe && Math.hypot(e.clientX - swipe.x, e.clientY - swipe.y) > painted.slop) moved = true;
  if (!gesture) return;
  const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
  if (Math.hypot(dx, dy) > painted.slop) moved = true;
  const s = gesture.el.style, r = gesture.r;
  if (gesture.kind === "drag") {
    s.left = r.x + dx + "px"; s.top = r.y + dy + "px";
    // Where letting go would hold the window, shown before it is let go (as Aero Snap previews it).
    const side = snapSide(e);
    for (const p of desk.querySelectorAll(".snap")) p.style.display = p.dataset.side === side ? "block" : "none";
  } else {
    if (gesture.edge !== "s") s.width = Math.max(r.w + dx, 0) + "px";
    if (gesture.edge !== "e") s.height = Math.max(r.h + dy, 0) + "px";
  }
});
desk.addEventListener("pointerup", e => {
  if (swipe) {
    // Each whole, within the bounds the frame answers of what the host admits (`gesture`).
    const s = swipe, held = painted.gesture, whole = (v, f) => Math.min(held[f][1], Math.max(held[f][0], Math.round(v)));
    swipe = null;
    if (moved) send({ gesture: { dx: whole(e.clientX - s.x, "dx"), dy: whole(e.clientY - s.y, "dy"), ms: whole(e.timeStamp - s.t, "ms"), edge: whole(s.edge, "edge") } });
    return;
  }
  if (!gesture) return;
  const g = gesture, dx = Math.round(e.clientX - g.x), dy = Math.round(e.clientY - g.y);
  gesture = null;
  forget(g.el);
  if (!moved) return render();
  const side = g.kind === "drag" && snapSide(e);
  if (side) send({ edge: { view: g.id, side } });
  else if (g.kind === "drag") send({ drag: { view: g.id, dx, dy } });
  else send({ resize: { view: g.id, dw: g.edge === "s" ? 0 : dx, dh: g.edge === "e" ? 0 : dy } });
});
desk.addEventListener("click", e => {
  if (moved) { moved = false; return; }
  const t = e.target, win = t.closest(".win"), id = win?.dataset.view;
  const pick = (sel, f) => { const el = t.closest(sel); return el ? f(el) : null; };
  const event =
    pick("[data-menu]", () => ({ target: { menu: true } })) ||
    pick("[data-control]", el => ({ target: { view: id, control: el.dataset.control } })) ||
    pick("[data-choose]", el => ({ target: { view: id, choose: choices(scene.views.find(v => v.id === id).letter)[+el.dataset.choose] } })) ||
    pick("[data-show]", el => ({ target: { view: id, choose: { VERB: "show", NOUN: el.dataset.show } } })) ||
    pick("[data-launch]", el => ({ target: { launch: el.dataset.launch } })) ||
    pick("[data-task]", el => ({ target: { task: el.dataset.task } })) ||
    pick("[data-cyoa]", el => ({ target: { cyoa: +el.dataset.cyoa } })) ||
    // Inside a window, on none of its controls, a click focuses the window if it has not focus and is nothing if it
    // has; only the desktop itself, outside every window and bar, takes focus to the desktop.
    (win ? (win.classList.contains("active") ? null : { target: { view: id } })
      : t.closest(".task, .menu, .menubar, .dock") ? null : { target: { desktop: true } });
  if (event) send(event);
});
desk.addEventListener("dblclick", e => {
  const bar = e.target.closest(".bar");
  if (bar && !e.target.closest("button")) send({ target: { view: bar.dataset.bar, control: "maximize" } });
});
desk.addEventListener("scroll", e => { if (e.target.classList?.contains("scroll")) scrolled[e.target.dataset.view] = e.target.scrollTop; }, true);
// Keys as the terminal host names them: Control, Meta, Alt, Shift, then the key.
const PASS = new Set(["F5", "F12", "Control+R", "Control+Shift+I", "Control+Shift+R"]);
// A key an engine names no value for (WebKitGTK names Shift+Tab "Unidentified") is its physical key, where that key's code
// is its name: Tab, Enter, the arrows, F1 to F24 and the like, never a character, which the keyboard's layout decides.
const NAMED = /^(Tab|Enter|Escape|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right)|F([1-9]|1[0-9]|2[0-4]))$/;
function chord(e) {
  const named = e.key === "Unidentified" && NAMED.test(e.code) ? e.code : e.key;
  if (["Shift", "Control", "Alt", "Meta", "CapsLock", "Dead", "Unidentified", "Process"].includes(named)) return null;
  let key = named === " " ? "Space" : named;
  const single = [...key].length === 1, mods = [];
  if (e.ctrlKey) mods.push("Control");
  if (e.metaKey) mods.push("Meta");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey && !single) mods.push("Shift");
  if (single && e.ctrlKey) key = key.toUpperCase();
  return [...mods, key].join("+");
}
function onKey(e) {
  const c = chord(e);
  if (!c || PASS.has(c)) return;
  e.preventDefault();
  send({ key: c });
}
desk.addEventListener("keydown", onKey);

// ── the site: a page follows the site it was loaded from ──
/** The site this page was loaded from, named by its bytes where its host assembled it (`<meta name="site">`,
 * shell_web::site): none where its host names none (an OS host's own pages), and such a page follows nothing. */
const SITE = document.querySelector('meta[name="site"]')?.content || "";
/** The site the page's host serves now, as it last said (its `site.json`): none until it has. */
let served = "";
/** What a page does that was `loaded` from one site, whose host `serves` one (none where it has not said), that last
 * loaded again for the site `followed` (none where it never has), with a gesture or an event under way or not (`busy`):
 * "same" where it runs the site served, or knows no two to compare; "reload" where another is served, once for each site
 * served; "wait" while a gesture is under way, for the next moment none is; "held" where it loaded again for that very
 * site already and still runs another, so a page its host cannot move on stays rather than loading for ever. */
function follows(loaded, serves, followed, busy) {
  if (!loaded || !serves || serves === loaded) return "same";
  if (serves === followed) return "held";
  return busy ? "wait" : "reload";
}
/** Where the page keeps the site it last loaded again for, across the loads of one tab or window. */
const FOLLOWED = "shell-site-followed";
let following = false, heldSaid = false;
/** The site the host serves asked again, and the page loaded again where `follows` says so, the person's state kept
 * first (window.HOST.kept: the web host's IndexedDB) · true where the page is loading again. A page that can keep no
 * record of having loaded again (no sessionStorage) never does, rather than risk loading for ever. */
async function follow() {
  if (!SITE || following) return following;
  try {
    const r = await fetch("site.json", { cache: "no-store" });
    if (!r.ok) return false;
    served = String((await r.json()).site || "");
    let followed;
    try { followed = sessionStorage.getItem(FOLLOWED) || ""; } catch { followed = served; }
    const step = follows(SITE, served, followed, !!(gesture || swipe || desk.classList.contains("busy")));
    if (step === "held" && !heldSaid) {
      heldSaid = true;
      console.error(`site ${SITE} · site ${served} is served, and this page loaded again for it already: the page stays`);
    }
    if (step !== "reload") return false;
    sessionStorage.setItem(FOLLOWED, served);
    following = true;
    console.warn(`site ${SITE} → site ${served} · the page loads again for the site its host serves`);
    await window.HOST?.kept?.();
    location.reload();
    return true;
  } catch { return following; }
}
/** What a failure says of the site where the host serves another than this page runs: a page whose scripts no longer
 * agree with each other (a name document.js no longer gives) is one still open on a site its host has moved on from. */
const elsewhere = () => SITE && served && served !== SITE ? ` · this page runs site ${SITE.slice(0, 12)}, and its host now serves site ${served.slice(0, 12)}` : "";

// ── the session: the scene asked again whenever the host's session moves on, the person's text size does, or the desk changes size ──
async function load() {
  try {
    if (rung === "pixels") { scene = await api("/api/scene"); render(); greet(); if (deskSize() !== sizedAt) relaid(); } else await page.other();
    page.shown();
  } catch (e) { status(`${rung}: ${e.message}`, true); }
}
async function poll() {
  if (await follow()) return;
  try {
    const s = await api("/api/session");
    page.session(s);
    if ((s.version !== version || (rung === "pixels" && textSize() !== read)) && !gesture) { version = s.version; await load(); }
  } catch (e) { status("session: " + e.message, true); }
}
/** The transport's cadences, which no person sees: how often, in milliseconds, the page asks its host whether the session
 * moved on (`POLL`), and how long a desk holds a new size before its scene is asked again (`SETTLE`). */
const POLL = 1000, SETTLE = 150;
// A desk that changes size is asked its scene again once it holds the size SETTLE ms; one that changed while its scene
// was in flight, the first among them, is asked again as that scene lands (`load`), which was laid out for the size before.
let resized = null;
function relaid() { clearTimeout(resized); resized = setTimeout(load, SETTLE); }
new ResizeObserver(() => { if (rung === "pixels" && scene) relaid(); }).observe(desk);
function start() {
  poll();
  setInterval(poll, POLL);
}
// The page's own script runs first, so it hooks in before the first poll.
if (document.readyState === "loading") addEventListener("DOMContentLoaded", start); else start();
