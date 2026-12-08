// Overview: what needs attention at the desk today. A quiet list, not stat tiles.

import { el, fill, formatTime } from "./console-ui.js";

const EVENT_TEXT = {
  claim: "Claim issued",
  claim_refused: "Wrong answer on a claim",
  claim_locked: "Claim locked after 3 tries",
  reveal: "Answer revealed",
  unlock: "Lockout cleared",
  handover: "Handed over",
  intake: "Item logged",
};

function figureRow(label, value, hint, href) {
  const row = el(
    href ? "a" : "div",
    { class: "ov-row", href },
    el("span", { class: "ov-label" }, label, hint ? el("small", {}, hint) : null),
    el("span", { class: "ov-value" }, String(value))
  );
  return row;
}

export function renderOverview({ api, venueConfig }) {
  const body = el("div", { class: "ov", "aria-busy": "true" }, el("p", { class: "muted state" }, "Loading the desk…"));
  const view = el(
    "section",
    {},
    el("div", { class: "page-head" }, el("div", {}, el("h1", {}, "Overview"), el("p", {}, `${venueConfig.venueName} lost property, today`))),
    body
  );

  api.overview().then((res) => {
    body.removeAttribute("aria-busy");
    if (!res?.ok) {
      fill(body, el("p", { class: "state error" }, res?.reason || "The overview could not load."), el("button", { class: "c-btn", type: "button", onclick: () => location.reload() }, "Try again"));
      return;
    }
    const c = res.counts;
    const near = res.nearRetention || [];
    const recent = res.recent || [];
    fill(
      body,
      el(
        "div",
        { class: "ov-grid" },
        el(
          "section",
          { class: "panel" },
          el("h2", {}, "At the desk"),
          el(
            "div",
            { class: "ov-list" },
            figureRow("Waiting for their owner", c.awaiting, "No claim yet", "#/catalog"),
            figureRow("Claimed, not yet picked up", c.claimed, null, "#/claims"),
            figureRow("Handed over", c.handedOver, null, "#/claims"),
            figureRow("Locked after 3 wrong answers", c.locked, c.locked ? "Unlock from the item" : null, "#/catalog"),
            figureRow("Blind searches today", res.searchesToday, "From Blanc and the desk assistant")
          )
        ),
        el(
          "section",
          { class: "panel" },
          el("h2", {}, "Near the end of retention"),
          near.length
            ? el(
                "div",
                { class: "ov-list" },
                near.map((n) => figureRow(n.title || n.candidateId, `${n.daysLeft} d`, n.candidateId, `#/items/${encodeURIComponent(n.candidateId)}`))
              )
            : el("p", { class: "muted state" }, `Nothing is close to the ${venueConfig.retentionDays}-day limit. Sample items never expire.`)
        ),
        el(
          "section",
          { class: "panel wide" },
          el("h2", {}, "Recent activity"),
          recent.length
            ? el(
                "ol",
                { class: "feed" },
                recent.map((r) =>
                  el(
                    "li",
                    {},
                    el("span", { class: "feed-what" }, EVENT_TEXT[r.kind] || r.kind, r.candidateId ? el("a", { href: `#/items/${encodeURIComponent(r.candidateId)}`, class: "mono" }, r.candidateId) : null),
                    el("span", { class: "feed-when" }, [r.staff, formatTime(r.at)].filter(Boolean).join(" · "))
                  )
                )
              )
            : el("p", { class: "muted state" }, "No activity yet. Claims, reveals and new items show up here.")
        )
      )
    );
  });
  return view;
}
