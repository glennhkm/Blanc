// Claims: every claim code this venue issued, online (via Blanc's claim window) or at the desk.

import { el, fill, formatTime, statusPill } from "./console-ui.js";

const VIA = { online: "Online", desk: "At the desk", sample: "Sample" };

export function renderClaims({ api, session }) {
  const body = el("div", { "aria-busy": "true" }, el("p", { class: "muted state" }, "Loading claims…"));
  const view = el(
    "section",
    {},
    el(
      "div",
      { class: "page-head" },
      el("div", {}, el("h1", {}, "Claims"), el("p", {}, session.isDemo ? "Traveler details are masked for the demo account." : "Codes this desk issued, online or in person."))
    ),
    body
  );

  api.claims().then((res) => {
    body.removeAttribute("aria-busy");
    if (!res?.ok) {
      fill(body, el("p", { class: "state error" }, res?.reason || "Claims could not load."));
      return;
    }
    if (!res.claims.length) {
      fill(body, el("div", { class: "empty" }, el("p", {}, "No claims yet. When a traveler proves an item is theirs, the claim shows up here.")));
      return;
    }
    fill(
      body,
      el(
        "div",
        { class: "table-wrap" },
        el(
          "table",
          { class: "c-table" },
          el("thead", {}, el("tr", {}, ["Claim code", "Item", "Traveler", "Contact", "How", "Issued", "Status"].map((h) => el("th", { scope: "col" }, h)))),
          el(
            "tbody",
            {},
            res.claims.map((c) =>
              el(
                "tr",
                { onclick: (e) => { if (!e.target.closest("a")) location.hash = `#/items/${encodeURIComponent(c.candidateId)}`; } },
                el("td", { class: "mono" }, c.claimCode),
                el("td", {}, el("a", { href: `#/items/${encodeURIComponent(c.candidateId)}`, class: "row-link", dataset: { id: c.candidateId } }, c.title || c.candidateId), el("small", { class: "mono muted cell-sub" }, c.candidateId)),
                el("td", {}, c.claimantName),
                el("td", {}, c.claimantContact),
                el("td", {}, VIA[c.via] || c.via),
                el("td", {}, formatTime(c.issuedAt)),
                el("td", {}, c.handedOverAt ? statusPill("handed_over") : statusPill("claimed", "Awaiting pickup"))
              )
            )
          )
        )
      )
    );
  });
  return view;
}
