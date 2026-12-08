// Catalog: photo grid (or a dense table) of every item in this venue's vault, with filters.

import { ITEM_CATEGORIES } from "../protocol/schema.js";
import { el, fill, formatDate, icon, statusPill } from "./console-ui.js";

const PAGE = 30;
const VIEW_KEY = "blanc-console-view";
const STATUSES = [["", "Any status"], ["stored", "Stored"], ["claimed", "Claimed"], ["handed_over", "Handed over"], ["expired", "Expired"]];

function savedView() {
  try {
    return localStorage.getItem(VIEW_KEY) === "table" ? "table" : "grid";
  } catch {
    return "grid";
  }
}
function saveView(v) {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    // per-viewer convenience only
  }
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const shortDate = (iso) => formatDate(iso).replace(/ \d{4}$/, "");

/** Photo block: the private /media image, or a quiet placeholder. */
export function photoBlock(item, siteBase, extra = null) {
  const box = el("div", { class: "photo" }, icon("photo"), extra);
  if (item.photoId) {
    const img = el("img", { alt: "", loading: "lazy", decoding: "async", src: new URL(`media/${encodeURIComponent(item.photoId)}`, siteBase).href });
    img.addEventListener("error", () => img.remove());
    box.prepend(img);
  }
  return box;
}

function meta(item) {
  const claims = item.claimCount ? ` · ${item.claimCount} claim${item.claimCount > 1 ? "s" : ""}` : "";
  return `${shortDate(item.foundDate)}${claims}`;
}

export function renderCatalog({ api, siteBase, venueConfig }) {
  const state = { q: "", category: "", status: "", offset: 0, items: [], total: 0, view: savedView(), seq: 0 };

  const search = el("input", { class: "c-input", type: "search", placeholder: "Search ID, title, color", "aria-label": "Search the catalog", maxlength: 60 });
  const category = el("select", { class: "c-select", "aria-label": "Category" }, el("option", { value: "" }, "All categories"), ITEM_CATEGORIES.map((c) => el("option", { value: c }, cap(c))));
  const status = el("select", { class: "c-select", "aria-label": "Status" }, STATUSES.map(([v, l]) => el("option", { value: v }, l)));
  const gridBtn = el("button", { type: "button", "aria-pressed": "true" }, icon("grid"), "Grid");
  const tableBtn = el("button", { type: "button", "aria-pressed": "false" }, icon("list"), "Table");
  const count = el("p", {}, "");
  const results = el("div", { class: "results", "aria-live": "polite" });
  const more = el("button", { class: "c-btn more", type: "button", hidden: true }, "Show more");

  const view = el(
    "section",
    {},
    el(
      "div",
      { class: "page-head" },
      el("div", {}, el("h1", {}, "Catalog"), count),
      el("span", { class: "spacer" }),
      el("a", { class: "c-btn primary", href: "#/log" }, icon("log"), "Log item")
    ),
    el(
      "div",
      { class: "toolbar" },
      el("label", { class: "c-search" }, icon("search"), search),
      category,
      status,
      el("span", { class: "spacer" }),
      el("span", { class: "c-seg", role: "group", "aria-label": "View" }, gridBtn, tableBtn)
    ),
    results,
    more
  );

  function card(item) {
    const btn = el(
      "a",
      { class: "card", href: `#/items/${encodeURIComponent(item.candidateId)}`, dataset: { id: item.candidateId } },
      photoBlock(item, siteBase, statusPill(item.status)),
      el(
        "div",
        { class: "card-body" },
        el("span", { class: "card-title" }, item.title || item.candidateId),
        el("span", { class: "card-meta" }, el("span", { class: "mono" }, item.candidateId), el("span", {}, meta(item)))
      )
    );
    return btn;
  }

  function table(items) {
    return el(
      "div",
      { class: "table-wrap" },
      el(
        "table",
        { class: "c-table" },
        el("thead", {}, el("tr", {}, ["", "ID", "Item", "Category", "Found", "Claims", "Status"].map((h) => el("th", { scope: "col" }, h)))),
        el(
          "tbody",
          {},
          items.map((it) =>
            el(
              "tr",
              { dataset: { id: it.candidateId }, onclick: (e) => { if (!e.target.closest("a")) location.hash = `#/items/${encodeURIComponent(it.candidateId)}`; } },
              el("td", {}, photoBlock(it, siteBase)),
              el("td", { class: "mono" }, el("a", { href: `#/items/${encodeURIComponent(it.candidateId)}`, class: "row-link", dataset: { id: it.candidateId } }, it.candidateId)),
              el("td", {}, it.title || ""),
              el("td", {}, cap(it.category)),
              el("td", {}, formatDate(it.foundDate)),
              el("td", {}, String(it.claimCount || 0)),
              el("td", {}, statusPill(it.status))
            )
          )
        )
      )
    );
  }

  function draw() {
    gridBtn.setAttribute("aria-pressed", String(state.view === "grid"));
    tableBtn.setAttribute("aria-pressed", String(state.view === "table"));
    const filtered = Boolean(state.q || state.category || state.status);
    count.textContent = `${state.total} item${state.total === 1 ? "" : "s"}${filtered ? " match" : ` at ${venueConfig.pickupDesk || "the desk"}`}`;
    if (!state.items.length) {
      fill(
        results,
        el(
          "div",
          { class: "empty" },
          el("p", {}, filtered ? "No items match these filters." : "The vault is empty."),
          filtered
            ? el("button", { class: "c-btn", type: "button", onclick: clear }, "Clear filters")
            : el("a", { class: "c-btn primary", href: "#/log" }, "Log the first item")
        )
      );
    } else {
      fill(results, state.view === "grid" ? el("div", { class: "grid" }, state.items.map(card)) : table(state.items));
    }
    more.hidden = state.items.length >= state.total;
  }

  async function load({ append = false } = {}) {
    const seq = ++state.seq;
    if (!append) {
      state.offset = 0;
      results.setAttribute("aria-busy", "true");
      if (!state.items.length) fill(results, el("p", { class: "muted state" }, "Loading the catalog…"));
    }
    more.disabled = true;
    const res = await api.items({ q: state.q, category: state.category, status: state.status, limit: PAGE, offset: state.offset });
    if (seq !== state.seq) return;
    results.removeAttribute("aria-busy");
    more.disabled = false;
    if (!res?.ok) {
      fill(results, el("div", { class: "empty" }, el("p", { class: "error" }, res?.reason || "The catalog could not load."), el("button", { class: "c-btn", type: "button", onclick: () => load() }, "Try again")));
      more.hidden = true;
      return;
    }
    state.items = append ? state.items.concat(res.items) : res.items;
    state.total = res.total;
    state.offset = state.items.length;
    draw();
  }

  function clear() {
    search.value = "";
    category.value = "";
    status.value = "";
    Object.assign(state, { q: "", category: "", status: "" });
    load();
  }

  let timer = 0;
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = search.value.trim();
      load();
    }, 250);
  });
  category.addEventListener("change", () => {
    state.category = category.value;
    load();
  });
  status.addEventListener("change", () => {
    state.status = status.value;
    load();
  });
  gridBtn.addEventListener("click", () => {
    state.view = "grid";
    saveView("grid");
    draw();
  });
  tableBtn.addEventListener("click", () => {
    state.view = "table";
    saveView("table");
    draw();
  });
  more.addEventListener("click", () => load({ append: true }));

  load();
  return view;
}
