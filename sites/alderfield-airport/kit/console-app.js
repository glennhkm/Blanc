// Staff console: session guard, shell (sidebar, top bar, staff chip), hash routing and views.
// Every read and write goes through this venue's own /api (createVenueApi). textContent only.

import { el, fill, icon, parseRoute, travelerViewUrl } from "./console-ui.js";
import { renderSignIn, venueInitials } from "./console-signin.js";
import { renderOverview } from "./console-overview.js";
import { renderCatalog } from "./console-catalog.js";
import { createItemSheet } from "./console-item-sheet.js";
import { renderIntake } from "./console-intake.js";
import { renderClaims } from "./console-claims.js";
import { openConfirmDialog } from "./venue-dialog.js";

const SESSION_ENDED = "Your session ended. Sign in again.";
const NAV = [
  ["overview", "Overview"],
  ["catalog", "Catalog"],
  ["log", "Log item"],
  ["claims", "Claims"],
  ["route", "Route check"],
];
const TITLES = Object.fromEntries(NAV);
TITLES.item = "Catalog";

/** Wraps every api method: a 401 sends the console back to sign-in. */
function guardApi(api, onExpired) {
  const out = {};
  for (const [name, fn] of Object.entries(api)) {
    out[name] =
      typeof fn !== "function"
        ? fn
        : async (...args) => {
            const res = await fn(...args);
            if (res && res.ok === false && res.status === 401 && !["me", "signIn", "signInDemo"].includes(name)) onExpired();
            return res;
          };
  }
  return out;
}

/**
 * @param {{ api: object, venueConfig: object, siteBase: string, root?: HTMLElement,
 *   mountAssistant?: (opts: object) => Promise<unknown> }} options
 */
export async function startConsole({ api: rawApi, venueConfig, siteBase, root = document.body, mountAssistant }) {
  document.body.classList.add("console");
  let session = null;
  let shell = null;

  const expired = () => {
    if (!session) return;
    session = null;
    shell?.destroy();
    shell = null;
    signIn(SESSION_ENDED);
  };
  const api = guardApi(rawApi, expired);

  async function signIn(message = "") {
    const res = await renderSignIn(root, { api, venueConfig, message });
    enter(res);
  }

  function enter(me) {
    session = { displayName: me.displayName || "Staff", isDemo: me.isDemo === true };
    shell = createShell({ root, api, venueConfig, siteBase, session, mountAssistant, onSignOut: async () => {
      await rawApi.signOut();
      session = null;
      shell?.destroy();
      shell = null;
      history.replaceState(null, "", location.pathname);
      signIn();
    } });
  }

  const me = await api.me();
  if (me?.ok) enter(me);
  else signIn(me?.status ? "" : me?.reason || "");
}

function createShell({ root, api, venueConfig, siteBase, session, mountAssistant, onSignOut }) {
  const ctx = { api, venueConfig, siteBase, session, go: (hash) => { location.hash = hash; } };
  const navLinks = [];
  const makeNav = () =>
    NAV.map(([view, label]) => {
      const a = el("a", { class: "nav-item", href: `#/${view}`, dataset: { view } }, icon(view), label);
      navLinks.push(a);
      return a;
    });

  const who = String(session.displayName);
  const titleText = el("span", {}, "");
  const title = el("span", { class: "topbar-title" }, titleText, el("span", { class: "topbar-venue" }, ` · ${venueConfig.venueName}`));
  const page = el("main", { class: "page", id: "console-page", tabindex: "-1" });

  const notice = session.isDemo
    ? el(
        "div",
        { class: "notice", role: "note" },
        icon("info"),
        el("p", {}, el("strong", {}, "Demo vault."), " Changes reset every 24 hours. Traveler details are masked for this account."),
        el("button", { class: "c-btn", type: "button", onclick: resetDemo }, "Reset demo data")
      )
    : null;

  const travelerHref = travelerViewUrl(venueConfig);
  const sheet = createItemSheet(ctx);
  ctx.sheet = sheet;

  fill(
    root,
    el(
      "div",
      { class: "shell" },
      el(
        "nav",
        { class: "sidebar", "aria-label": "Console" },
        el(
          "div",
          { class: "sidebar-brand" },
          el("span", { class: "venue-mark", "aria-hidden": "true" }),
          el("span", {}, el("strong", {}, venueConfig.venueName), el("small", {}, "Lost property desk"))
        ),
        makeNav(),
        el("p", { class: "sidebar-foot" }, "Fictional demo venue. Vault data lives on this website only.")
      ),
      el(
        "div",
        { class: "main" },
        el(
          "header",
          { class: "topbar" },
          el("span", { class: "venue-mark", "aria-hidden": "true" }),
          title,
          el("span", { class: "spacer" }),
          travelerHref
            ? el("a", { class: "c-btn persona-link", href: travelerHref, target: "_blank", rel: "noopener noreferrer" }, "Traveler view")
            : null,
          el(
            "span",
            { class: "staff-chip" },
            el("span", { class: "avatar", "aria-hidden": "true" }, venueInitials(who)),
            el("span", { class: "who" }, who),
            session.isDemo ? el("span", { class: "tag" }, "Demo") : null,
            el("button", { class: "c-btn", type: "button", onclick: onSignOut }, "Sign out")
          )
        ),
        el("nav", { class: "mobile-nav", "aria-label": "Console" }, makeNav()),
        el("div", { class: "page-wrap" }, notice, page)
      )
    ),
    sheet.scrim,
    sheet.panel
  );

  async function resetDemo() {
    const ok = await openConfirmDialog({
      title: "Reset the demo vault?",
      sentence: "Items logged with the demo account, online claims and lockouts are removed. Sample items get their original title, notes and photo back.",
      details: { Venue: venueConfig.venueName },
      okLabel: "Reset",
      cancelLabel: "Cancel",
    });
    if (!ok) return;
    const res = await api.resetDemo();
    if (res?.ok) {
      sheet.close({ silent: true });
      render(true);
    }
  }

  // Views return their element at once and load their own data. The route view is kept, so
  // the desk assistant boots only once per session.
  let routeView = null;
  let current = "";

  function viewFor(view) {
    if (view === "catalog") return renderCatalog(ctx);
    if (view === "log") return renderIntake(ctx);
    if (view === "claims") return renderClaims(ctx);
    if (view === "route") return (routeView ||= renderRoute(ctx, mountAssistant));
    return renderOverview(ctx);
  }

  function render(force = false) {
    const route = parseRoute(location.hash);
    const base = route.view === "item" ? "catalog" : route.view;
    titleText.textContent = TITLES[route.view];
    document.title = `${TITLES[route.view]} · ${venueConfig.venueName} lost property`;
    for (const a of navLinks) {
      if (a.dataset.view === base) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    if (route.view !== "item") sheet.close({ silent: true });
    if (force || base !== current) {
      fill(page, viewFor(base));
      current = base;
      if (route.view !== "item") page.focus({ preventScroll: true });
    }
    if (route.view === "item") sheet.open(route.id);
  }

  ctx.refresh = () => render(true);
  const onHash = () => render();
  addEventListener("hashchange", onHash);
  render();

  return {
    destroy() {
      removeEventListener("hashchange", onHash);
      sheet.close({ silent: true });
    },
  };
}

function renderRoute(ctx, mountAssistant) {
  const status = el("p", { class: "muted route-status", role: "status" }, "Connecting the desk assistant…");
  const app = el(
    "div",
    { class: "route-app" },
    el("div", { "data-ns-slot": "header" }),
    el("div", { class: "assistant-panels" }, el("div", { "data-ns-slot": "chat" }), el("div", { "data-ns-slot": "agents" })),
    el("div", { "data-ns-slot": "settings" })
  );
  const wrap = el(
    "section",
    { class: "route-view" },
    el(
      "div",
      { class: "page-head" },
      el("div", {}, el("h1", {}, "Route check"), el("p", {}, "Ask the desk assistant about this vault, or ask Blanc to check the rest of a traveler's route."))
    ),
    el("div", { class: "route-card" }, status, app)
  );
  if (typeof mountAssistant === "function") {
    Promise.resolve(mountAssistant({ api: ctx.api, venueConfig: ctx.venueConfig, siteBase: ctx.siteBase, container: wrap })).catch(() => {
      status.textContent = "The desk assistant could not load. The catalog and claims still work.";
    });
  } else {
    status.textContent = "The desk assistant is not available on this page.";
  }
  return wrap;
}
