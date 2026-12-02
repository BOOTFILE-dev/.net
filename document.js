"use strict";
// A document's painter, which every page painting a GESTALT letter loads: UI's page (page.html), one letter alone, and
// a desktop's windows, each holding one (SHELL's painter). The product decides every paint (crates/ui-frame/src/page.rs:
// the look a letter wears, its lengths, paints and words); this lays the letter out natively in that look, its head at
// the top, its own CYOA at the foot, its data between, and decides nothing. It reads no skin token.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** A length as CSS writes it: the frame's own (`lengths`), a custom property of the desk, or a count of CSS pixels the product answered. */
const len = v => typeof v === "number" ? `${v}px` : `var(--${v})`;
// ── a page and its host: the person's text size, and one request ──
const unbase = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
/** The least type the product paints at its own size, and a browser's medium, CSS pixels (crates/ui-frame/contract/TEXT.json `least`,
 * `platforms.web.font.medium`): what a browser's own sizes are read against. */
const LEAST = 9, MEDIUM = 16;
/** The person's text size, a whole percent of the product's own sizes (crates/ui-frame/contract/TEXT.json, TEXT.py `page`): what the host
 * gives the page (`window.HOST.text`), else what its address names (`?text=150`), else what its browser asks, its
 * medium font size over 16 CSS pixels or what lifts the least type the product paints to its minimum font size, the
 * larger, each in hundredths of a CSS pixel. The product lays the page out within what its form admits; the page
 * scales no word itself. */
function asked(host, address, medium, minimum) {
  if (Number.isInteger(host) && host >= 1 && host <= 9999) return host;
  if (/^[0-9]{1,4}$/.test(address ?? "")) return +address;
  return Math.max(Math.floor((2 * medium + MEDIUM) / (2 * MEDIUM)), Math.ceil(minimum / LEAST));
}
let probes = null;
/** The browser's medium and minimum font size, in hundredths of a CSS pixel: a probe set in `medium`, and words laid out
 * at 1 CSS pixel against the same at 100, which a minimum lifts in every engine, though Gecko's computed style hides it. */
function browserSizes() {
  if (!probes) {
    probes = ["medium", "1px", "100px"].map(size => {
      const p = document.createElement("span");
      p.setAttribute("aria-hidden", "true");
      p.textContent = "MMMMMMMMMM";
      p.style.cssText = `position:absolute;left:-100000px;top:0;visibility:hidden;white-space:nowrap;font:${size} sans-serif`;
      return document.body.appendChild(p);
    });
  }
  const [medium, one, hundred] = probes, wide = hundred.getBoundingClientRect().width;
  return [Math.round(100 * parseFloat(getComputedStyle(medium).fontSize)), wide > 0 ? Math.round(10000 * one.getBoundingClientRect().width / wide) : 100];
}
/** The text size the page asks for now. */
function textSize() {
  return asked(window.HOST?.text, new URLSearchParams(location.search).get("text"), ...browserSizes());
}
/** One request to the host, as a page makes it: through `window.HOST.exchange` where the host gives the page one (a host
 * that cannot serve HTTP to it, JSON in and JSON out), else over HTTP · the answer's JSON, or the error it names. */
async function exchange(method, path, headers, body) {
  const host = window.HOST?.exchange;
  let code, text;
  if (typeof host === "function") {
    const r = await host({ method, path, headers, ...(body === undefined ? {} : { body }) });
    code = r.status;
    text = typeof r.text === "string" ? r.text : unbase(r.bytes);
  } else {
    const r = await fetch(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    code = r.status;
    text = await r.text();
  }
  const data = JSON.parse(text);
  if (code < 200 || code > 299) throw new Error(data.error || code);
  return data;
}
// ── a letter laid out natively in the look the product answers: its head anchored at the top, its own CYOA at
// the foot, its data scrolling between; a nested letter is a section with its own buttons ──
function inline(text) {
  return esc(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, '<code class="ic">$1</code>');
}
const isTable = g => "columns" in g || ((g.items || []).length > 0 && g.items.every(i => i.type === "pair"));
/** A letter's buttons in reading order, as the product counts them (page.rs `choices`): nested letters' first, then its own. */
function choices(letter) {
  const walk = items => items.flatMap(x => x.type === "GESTALT" ? choices(x) : x.type === "group" && !isTable(x) && x.axis !== "row" ? walk(x.items || []) : []);
  return [...walk(letter?.DATA || []), ...(letter?.CYOA || [])];
}
/** A continuation's painted text, which is the text it submits (layout.rs `label`). */
function label(c) {
  if (c.VERB) {
    const arg = Array.isArray(c.ARGUMENT) ? c.ARGUMENT.join(" ") : c.ARGUMENT;
    return [c.VERB[0].toUpperCase() + c.VERB.slice(1), c.NOUN, arg].filter(Boolean).join(" ");
  }
  return c.cli || c.intent || "";
}
/** `view`'s letter in look `L`, its code blocks' runs as the product marked them (`code`), each paint and word the frame
 * answers by name (`frame.styles`, `frame.words`), and each picture its host carries for an image's `src` (`frame.pictures`,
 * a PNG as a `data:` URL): an image its host carries none for is said in its words. */
function documentHtml(view, L, code, frame) {
  const S = frame.styles, W = frame.words;
  // What the choice holding focus says beyond its words (`described`): painted beneath the letter's CYOA, and that
  // choice's accessible description, never inside its button.
  const said = frame.described?.view === view.id ? frame.described.text : null;
  let n = 0;   // buttons, numbered as the focus ring numbers them
  const signal = p => ({ ok: [L.accent, L["on-accent"]], pending: [L.accent, L["on-accent"]], warning: [L.danger, L["on-danger"]], error: [L.danger, L["on-danger"]] }[p]);
  const head = X => {
    const timing = (X.TIMING || []).join(W.segment);
    if (!X.PREFIX && !timing) return "";
    const s = signal(X.PREFIX) || signal("ok");
    return `<div class="head">${X.PREFIX ? `<span class="chip" style="background:${s[0]};color:${s[1]};border-radius:${L.radius}">${esc(X.PREFIX.toUpperCase())}</span>` : ""}${timing ? `<span class="when" style="${L.aside}">${esc(timing)}</span>` : ""}</div>`;
  };
  const buttons = cyoa => cyoa.length ? `<div class="actions">${cyoa.map(c => { const i = n++;
    return `<button data-focus="choose:${esc(view.id)}:${i}" data-choose="${i}" title="${esc(label(c))}"${said && frame.described.focus === `choose:${view.id}:${i}` ? ' aria-describedby="described"' : ""} style="background:${L.accent};color:${L["on-accent"]};border-radius:${L.radius};${L.button}">${esc(label(c))}</button>`; }).join("")}</div>` : "";
  const table = (items, cols) => {
    const rows = items.map((i, k) => `<tr style="${k % 2 ? `background:${L.zebra}` : ""}"><td style="white-space:nowrap;${L.aside}">${inline(i.key ?? "")}</td><td>${(i.values || [i.body || i.NOUN || ""]).map(inline).join(esc(W.segment))}</td></tr>`).join("");
    return `<table style="border-top:1px solid ${L.border}">${cols ? `<tr style="background:${L["head-row"]}"><th style="font-weight:${L.strong}">${esc(cols[0])}</th><th style="font-weight:${L.strong}">${esc(cols[1])}</th></tr>` : ""}${rows}</table>`;
  };
  const coded = x => {
    const runs = (code || []).find(c => c[0] === (x.language ?? null) && c[1] === x.body);
    return runs ? runs[2].map(([t, k]) => k && L.keyword ? `<span style="color:${L.keyword}">${esc(t)}</span>` : esc(t)).join("") : esc(x.body);
  };
  const datum = x => {
    switch (x.type) {
      case "text": {
        const st = x.style || "body";
        if (st === "heading") return `<h3 style="font-size:${L.head};font-weight:${L.strong};border-bottom:1px solid ${L.border};padding-bottom:${len("heading-pad")}">${inline(x.body)}</h3>`;
        if (st === "caption") return `<p style="${L.aside};${L.muted}">${inline(x.body)}</p>`;
        if (st === "quote") return `<p style="border-left:${len("quote-rule")} solid ${L.border};padding-left:${len("quote-pad")};${L.muted}">${inline(x.body)}</p>`;
        return x.body.split("\n").map(l => `<p>${inline(l)}</p>`).join("");
      }
      case "pair": return table([x]);
      case "group": {
        const items = x.items || [];
        if (isTable(x)) return table(items, x.columns);
        if (x.axis === "row") return `<div class="chips">${items.map(i => `<span style="padding:${len("span-y")} ${len("span-x")};border-radius:${L.radius};background:${L.chips}">${inline(i.body || i.label || i.key || i.NOUN || "")}</span>`).join("")}</div>`;
        return items.map(datum).join("");
      }
      case "progress": {
        const v = typeof x.value === "number" ? x.value : null;
        return `<div><div style="display:flex"><span>${inline(x.label)}</span>${v != null ? `<span style="margin-left:auto;${L.aside}">${Math.round(v * 100)}%</span>` : ""}</div>
          <div class="bar-track" style="background:${L.progress}"><div class="bar-fill" style="${v == null ? S.progress : `width:${v * 100}%`};background:${L.accent}"></div></div></div>`;
      }
      case "code": return `<pre style="background:${L.code};padding:${len("code-y")} ${len("code-x")};border-radius:${L.radius}">${x.language ? `<div style="${L.aside}">${esc(x.language)}</div>` : ""}${coded(x)}</pre>`;
      case "math": return `<code class="ic">${esc(x.alt || x.tex)}</code>`;
      case "image": {
        const picture = frame.pictures?.[x.src];
        if (typeof picture === "string" && picture.startsWith("data:image/png;base64,"))
          return `<img class="picture" src="${esc(picture)}" alt="${x.decorative ? "" : esc(x.alt)}" style="display:block;max-width:100%;height:auto;border-radius:${L.radius}">`;
        return `<p style="${L.muted}">[${esc(x.alt || x.src)}]</p>`;
      }
      case "GESTALT": {
        const card = x.NOUN ? `<div class="card" data-show="${esc(x.NOUN)}" style="padding:${len("card-y")} ${len("card-x")};border-radius:${L.radius};${L.card}"><span style="color:${L.accent}">${esc(x.NOUN)}</span><span style="${L.aside}">${esc(x.VERB || "")}</span></div>` : "";
        const inner = head(x) + (x.DATA || []).map(datum).join("") + buttons(x.CYOA || []);
        return card + (inner ? `<section class="nested" style="gap:${L.gap};border-radius:${L.radius};background:${L.nested}">${inner}</section>` : "");
      }
      default: return "";
    }
  };
  const X = view.letter, body = (X.DATA || []).map(datum).join("");
  const foot = buttons(X.CYOA || []) + (X.POSTFIX?.glyph ? `<span class="sig" style="${L.aside}">${esc(X.POSTFIX.glyph)}</span>` : "")
    + (said ? `<p class="described" id="described" style="${L.aside};${L.muted}">${esc(said)}</p>` : "");
  return { head: head(X), body: `<div class="doc" style="gap:${L.rhythm}">${body}</div>`, foot };
}
/** What look `L` paints inside `scope` beyond each part's own paint: its focus ring around what `ring` selects, its
 * motion, its inline code and its scrollbar, an overlay one's thumb showing only while the pointer is over its document. */
function lookRules(scope, L, styles, ring = ".kfocus") {
  const out = [`${scope} ${ring} { ${L.focus} } ${scope} button { transition: ${L.motion}; transition-property: background; }`,
    `${scope} .doc .ic { background: ${L.inline}; padding: 0 ${len("inline-pad")}; border-radius: ${len("inline-radius")}; ${styles.inline} }`];
  const s = L.scroll, thumb = s && s.overlay ? [`${scope} .scroll`, `${scope} .scroll:hover`] : [`${scope} .scroll`];
  if (s) out.push(`@supports selector(::-webkit-scrollbar) { ${scope} .scroll::-webkit-scrollbar { width: ${s.width}; height: ${s.width}; } ${scope} .scroll::-webkit-scrollbar-track { background: ${s.track}; }`
    + ` ${scope} .scroll::-webkit-scrollbar-thumb { background: ${s.overlay ? "transparent" : s.thumb};${s.radius ? ` border-radius: ${s.radius};` : ""} }`
    + `${s.overlay ? ` ${thumb[1]}::-webkit-scrollbar-thumb { background: ${s.thumb}; }` : ""}`
    + `${s.steps ? ` ${scope} .scroll::-webkit-scrollbar-button:single-button { display: block; width: ${s.width}; height: ${s.width}; ${s.steps}; }` : ""} }`,
    `@supports not selector(::-webkit-scrollbar) { ${scope} .scroll { scrollbar-color: ${s.overlay ? "transparent" : s.thumb} ${s.track}; scrollbar-width: ${s.thin ? "thin" : "auto"}; }`
    + `${s.overlay ? ` ${thumb[1]} { scrollbar-color: ${s.thumb} ${s.track}; }` : ""} }`);
  return out;
}
/** Where each part a document's painter makes stands under `root`, by the name the product paints it (`styles`). */
const DOCUMENT_STYLED = { chip: ".chip", code: ".doc pre", strong: "strong, b", hover: ".actions button:hover", figures: ".when" };
