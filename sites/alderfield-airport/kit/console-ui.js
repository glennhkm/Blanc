// Small DOM and formatting helpers for the staff console. Text goes in through textContent only.

const VIEWS = ["overview", "catalog", "log", "claims", "route"];
const ID_RE = /^[A-Z]{2,4}-\d{1,6}$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STATUS_LABELS = { stored: "Stored", claimed: "Claimed", handed_over: "Handed over", expired: "Expired", locked: "Locked", open: "Open" };

/** "#/items/LA-301" -> { view: "item", id: "LA-301" }. Anything unknown is the Overview. */
export function parseRoute(hash) {
  const parts = String(hash || "").replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "items") {
    const id = decodeURIComponent(parts[1] || "").trim().toUpperCase();
    return ID_RE.test(id) ? { view: "item", id } : { view: "catalog" };
  }
  return VIEWS.includes(parts[0]) ? { view: parts[0] } : { view: "overview" };
}

/**
 * The traveler side of the persona switch: Blanc's page, the one origin this venue lets open
 * its claim window. Null when the config names no http(s) origin.
 */
export function travelerViewUrl(venueConfig) {
  const origin = venueConfig?.allowedClaimOrigins?.[0];
  if (typeof origin !== "string") return null;
  try {
    const url = new URL(origin);
    return url.protocol === "https:" || url.protocol === "http:" ? `${url.origin}/` : null;
  } catch {
    return null;
  }
}

/** Scales (w, h) down so the long side is at most max. Never upscales. */
export function fitWithin(w, h, max = 1200) {
  const width = Math.max(0, Number(w) || 0);
  const height = Math.max(0, Number(h) || 0);
  const long = Math.max(width, height);
  if (long <= max || long === 0) return { width, height };
  const k = max / long;
  return { width: Math.round(width * k), height: Math.round(height * k) };
}

/** "2026-12-02" -> "2 Dec 2026"; anything else comes back unchanged. */
export function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m || +m[2] < 1 || +m[2] > 12) return String(iso ?? "");
  return `${Number(m[3])} ${MONTHS[+m[2] - 1]} ${m[1]}`;
}

/** Epoch ms or ISO -> "8 Dec, 10:42" in the viewer's time zone. */
export function formatTime(value) {
  const d = new Date(typeof value === "number" ? value : String(value || ""));
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${hh}:${mm}`;
}

export function statusLabel(status) {
  return STATUS_LABELS[status] || String(status || "");
}

/**
 * el("div", { class: "x", onclick: fn, hidden: true }, "text", child)
 * Strings become text nodes; null/false children are skipped.
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (k === "class") node.className = v;
    else if (k === "dataset") Object.assign(node.dataset, v);
    else if (v === true) node.setAttribute(k, "");
    else node.setAttribute(k, String(v));
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
}

/** Replaces a node's children. */
export function fill(node, ...children) {
  node.replaceChildren();
  append(node, children);
  return node;
}

export function statusPill(status, label = statusLabel(status)) {
  return el("span", { class: `c-pill ${status}` }, label);
}

// ---------------------------------------------------------------- icons (authored SVG, one stroke)

const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS = {
  overview: [["rect", { x: 3, y: 3, width: 6, height: 6, rx: 1.5 }], ["rect", { x: 11, y: 3, width: 6, height: 6, rx: 1.5 }], ["rect", { x: 3, y: 11, width: 6, height: 6, rx: 1.5 }], ["rect", { x: 11, y: 11, width: 6, height: 6, rx: 1.5 }]],
  catalog: [["path", { d: "M3 6.5 10 3l7 3.5v7L10 17l-7-3.5z" }], ["path", { d: "M3 6.5 10 10l7-3.5M10 10v7" }]],
  log: [["circle", { cx: 10, cy: 10, r: 7 }], ["path", { d: "M10 6.5v7M6.5 10h7" }]],
  claims: [["rect", { x: 3.5, y: 3, width: 13, height: 14, rx: 2 }], ["path", { d: "M7 8h6M7 11h6M7 14h3" }]],
  route: [["circle", { cx: 5, cy: 15, r: 2 }], ["circle", { cx: 15, cy: 5, r: 2 }], ["path", { d: "M7 15h4.5a3 3 0 0 0 0-6h-3a3 3 0 0 1 0-6H13" }]],
  search: [["circle", { cx: 9, cy: 9, r: 5.5 }], ["path", { d: "m13.2 13.2 3.3 3.3" }]],
  grid: [["rect", { x: 3, y: 3, width: 6, height: 6, rx: 1.5 }], ["rect", { x: 11, y: 3, width: 6, height: 6, rx: 1.5 }], ["rect", { x: 3, y: 11, width: 6, height: 6, rx: 1.5 }], ["rect", { x: 11, y: 11, width: 6, height: 6, rx: 1.5 }]],
  list: [["path", { d: "M4 5.5h12M4 10h12M4 14.5h12" }]],
  info: [["circle", { cx: 10, cy: 10, r: 7.2 }], ["path", { d: "M10 9v4.5M10 6.3v.2" }]],
  close: [["path", { d: "m5 5 10 10m0-10L5 15" }]],
  photo: [["rect", { x: 2.5, y: 4, width: 15, height: 12, rx: 2.2 }], ["circle", { cx: 7.5, cy: 8.5, r: 1.5 }], ["path", { d: "m3.5 14.5 4-3.8 3 2.5 2.5-2 3.5 3.3" }]],
};

export function icon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.6");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const [tag, attrs] of ICONS[name] || []) {
    const part = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) part.setAttribute(k, String(v));
    svg.append(part);
  }
  return svg;
}

// ---------------------------------------------------------------- photos

const TOO_LARGE = "This photo is too large. Try a smaller one.";

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Resizes a picked image to 1200 px on the long side and encodes it as WebP under maxBytes.
 * @returns {Promise<{ base64: string, width: number, height: number, mime: "image/webp" } | { ok: false, reason: string }>}
 */
export async function encodeWebp(file, { maxBytes = 150_000, max = 1200 } = {}) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, reason: "This file is not an image the browser can read." };
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  for (const q of [0.82, 0.72, 0.62]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", q));
    if (!blob || blob.type !== "image/webp") return { ok: false, reason: "This browser cannot make WebP photos. Try another browser." };
    if (blob.size <= maxBytes) return { mime: "image/webp", base64: await blobToBase64(blob), width, height };
  }
  return { ok: false, reason: TOO_LARGE };
}
