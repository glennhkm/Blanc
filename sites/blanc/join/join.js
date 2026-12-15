// /join/: renders the venue protocol from venue-protocol.js and runs "Check my venue".
// DOM writes use textContent only.

import {
  PROTOCOL_VERSION,
  REQUIRED_ACTIONS,
  CANDIDATE_LIMITS,
  MAX_CANDIDATES,
  FORBIDDEN_FIELDS,
  CLAIM_RULES,
  PRIVACY_RULES,
  JOIN_STEPS,
  JOIN_SNIPPET,
  BRIDGE_MANIFEST_SNIPPET,
  joinRequestUrl,
} from "../protocol/venue-protocol.js";
import { ROUTE_VENUES } from "../protocol/route-venues.js";
import { ActionBridgeClient } from "../runtime/action-transport.js";
import { runVenueCheck, routeVenueFor, SEARCH_PROBE, CHECK_STEPS } from "./venue-check.js";

const IS_LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const $ = (id) => document.getElementById(id);

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function renderProtocol() {
  $("protocol-version").textContent = PROTOCOL_VERSION;

  for (const step of JOIN_STEPS) {
    const li = el("li", null, "join-step");
    li.append(el("h3", step.title), el("p", step.body));
    $("join-steps").append(li);
  }

  for (const action of REQUIRED_ACTIONS) {
    const li = el("li", null, "join-action");
    const head = el("div", null, "join-action-head");
    head.append(el("code", action.name, "join-action-name"));
    head.append(el("span", action.effect === "read" ? "Read" : "Irreversible", `join-tag join-tag-${action.effect}`));
    const callers = el(
      "p",
      action.callers === "any" ? "Any caller · callerOrigins [\"*\"]" : "Blanc's exact origin only · confirms in your window",
      "join-action-callers"
    );
    li.append(head, el("p", action.summary), callers);
    $("join-actions").append(li);
  }

  $("join-snippet").textContent = JOIN_SNIPPET;
  $("manifest-snippet").textContent = BRIDGE_MANIFEST_SNIPPET;
  $("max-candidates").textContent = String(MAX_CANDIDATES);

  for (const [field, max] of Object.entries(CANDIDATE_LIMITS)) {
    const tr = el("tr");
    const name = el("td");
    name.append(el("code", field));
    tr.append(name, el("td", `${max} characters`));
    $("reply-fields").append(tr);
  }
  $("forbidden-fields").textContent = FORBIDDEN_FIELDS.join(", ");

  for (const rule of CLAIM_RULES) $("claim-rules").append(el("li", rule));
  for (const rule of PRIVACY_RULES) $("privacy-rules").append(el("li", rule));
  $("probe-text").textContent = `search_lost_items ${JSON.stringify(SEARCH_PROBE)}`;
}

function wireCopy() {
  const status = $("copy-status");
  for (const btn of document.querySelectorAll("[data-copy]")) {
    btn.addEventListener("click", async () => {
      const text = $(btn.dataset.copy)?.textContent || "";
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = "Copied to clipboard.";
      } catch {
        status.textContent = "Copy manually from the block above.";
      }
    });
  }
}

const STATUS_TEXT = { pass: "Pass", fail: "Fails", skip: "Not run", running: "Checking…" };

function resultRow(step, status, problems = []) {
  const li = el("li", null, "check-step");
  li.dataset.status = status;
  li.dataset.step = step.id;
  const head = el("div", null, "check-step-head");
  head.append(el("span", step.label, "check-step-label"), el("span", STATUS_TEXT[status], "check-status"));
  li.append(head);
  if (problems.length) {
    const ul = el("ul", null, "check-problems");
    for (const p of problems) ul.append(el("li", p));
    li.append(ul);
  }
  return li;
}

function wireCheck() {
  const form = $("check-form");
  const input = $("check-url");
  const button = $("check-btn");
  const error = $("check-error");
  const results = $("check-results");
  const summary = $("check-summary");
  const request = $("join-request");
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    button.disabled = true;
    button.textContent = "Checking…";
    error.hidden = true;
    summary.hidden = true;
    request.hidden = true;
    request.removeAttribute("href");
    results.hidden = false;
    results.replaceChildren(...CHECK_STEPS.map((s, i) => resultRow(s, i === 0 ? "running" : "skip")));

    const res = await runVenueCheck(input.value, {
      ClientClass: ActionBridgeClient,
      allowLoopbackHttp: IS_LOCAL,
      onStep: (step) => {
        const i = CHECK_STEPS.findIndex((s) => s.id === step.id);
        results.children[i]?.replaceWith(resultRow(step, step.status, step.problems));
        const next = CHECK_STEPS[i + 1];
        if (step.status === "pass" && next) results.children[i + 1]?.replaceWith(resultRow(next, "running"));
      },
    });

    if (res.steps[0].status === "fail") {
      results.hidden = true;
      error.textContent = res.steps[0].problems[0] || "Check the address.";
      error.hidden = false;
      input.focus();
    } else {
      results.replaceChildren(...res.steps.map((s) => resultRow(s, s.status, s.problems)));
      const known = res.ok ? routeVenueFor(res.origin, ROUTE_VENUES) : null;
      const href = res.ok && !known ? joinRequestUrl(res.origin) : null;
      summary.textContent = !res.ok
        ? `${res.origin} is not ready yet. Fix the first failing step and check again.`
        : known
          ? `${known.venueName} answers the way Blanc expects, and it is already on Blanc's route.`
          : `${res.origin} answers the way Blanc expects. Request to join opens a pre-filled issue on GitHub.`;
      if (href) {
        request.href = href;
        request.hidden = false;
      }
      summary.dataset.ok = String(res.ok);
      summary.hidden = false;
    }
    button.disabled = false;
    button.textContent = "Check";
    running = false;
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    run();
  });

  // Demo shortcuts: Blanc's own fictional venues, so the check can be seen passing.
  const demos = $("check-demos");
  for (const venue of ROUTE_VENUES) {
    const chip = el("button", venue.venueName, "check-demo");
    chip.type = "button";
    chip.addEventListener("click", () => {
      input.value = venue.origin;
      run();
    });
    demos.append(chip);
  }
  demos.hidden = ROUTE_VENUES.length === 0;
}

renderProtocol();
wireCopy();
wireCheck();
