// ai-settings.js: who runs Blanc's AI investigator.
//
// Two choices, shown as a segmented control in the AI sheet:
// - "demo": Blanc's publisher-funded router (server/demo-llm.mjs) runs Claude Haiku 5.5 on
//   OpenRouter with Blanc's key, which never reaches the browser. Nothing to set up.
// - "own": the visitor connects their own provider through the official runtime's settings
//   (Connect with OpenRouter / Otari, or paste a key). AI stays off until they do.
// A connected key always wins. Pure functions here; the DOM lives in mountAiSettings.

export const AI_PREF_KEY = "blanc-ai-provider";
const CHOICES = new Set(["demo", "own"]);

export const DEMO_INFO = {
  model: "Claude Haiku 5.5",
  detail: "Runs on OpenRouter. Blanc pays for the demo, so use is limited.",
};

export function readAiPreference(storage) {
  try {
    const value = storage?.getItem(AI_PREF_KEY);
    return CHOICES.has(value) ? value : "demo";
  } catch {
    return "demo";
  }
}

export function writeAiPreference(storage, value) {
  try {
    storage?.setItem(AI_PREF_KEY, CHOICES.has(value) ? value : "demo");
  } catch {
    /* private mode or blocked storage: the choice lasts for this page only */
  }
}

/**
 * @param {{ preference: "demo"|"own", publisherFunded?: boolean, hasKey?: boolean,
 *   demo?: { available?: boolean } | null, profile?: { name?: string, model?: string } | null,
 *   savedProfiles?: Array<{ id: string, name?: string }> }} input
 */
export function describeAiState({
  preference = "demo",
  publisherFunded = false,
  hasKey = false,
  demo = null,
  profile = null,
  savedProfiles = [],
} = {}) {
  const demoReady = Boolean(publisherFunded) && demo?.available !== false;
  const active = hasKey ? "own" : preference === "own" ? "none" : "demo";
  const aiReady = active === "own" || (active === "demo" && demoReady);

  let pill;
  if (active === "own") pill = { label: "Your AI", tone: "on" };
  else if (active === "none") pill = { label: "Connect AI", tone: "off" };
  else pill = demoReady ? { label: "Demo AI", tone: "on" } : { label: "AI off", tone: "off" };

  const name = String(profile?.name || "").trim() || "Your provider";
  const model = String(profile?.model || "").trim() || "this site's model";
  const first = savedProfiles.find((p) => p && p.id);

  return {
    active,
    tab: active === "none" ? "own" : active,
    aiReady,
    pill,
    demo: {
      ready: demoReady,
      state: demoReady ? "Ready" : "Not available on this site right now",
      model: DEMO_INFO.model,
      detail: DEMO_INFO.detail,
    },
    own: {
      connected: Boolean(hasKey),
      line: hasKey ? `${name} · ${model}` : "",
      resume: !hasKey && first ? { id: first.id, name: String(first.name || "Saved setup") } : null,
    },
  };
}

/** Who reads the conversation text, for the Privacy X-Ray. Null while no AI is in use. */
export function aiXrayLabel(view, profile) {
  if (!view?.aiReady) return null;
  if (view.active === "demo") return { provider: "demo", label: `${DEMO_INFO.model} (OpenRouter)` };
  const name = String(profile?.name || "").trim();
  return { provider: "own", label: name || "your provider" };
}

/** What changes when the visitor picks a tab. A key in use must be set aside for the demo. */
export function planProviderSwitch({ target, hasKey = false }) {
  const preference = CHOICES.has(target) ? target : "demo";
  return { preference, action: preference === "demo" && hasKey ? "deactivate-key" : "none" };
}

/**
 * Wire the AI sheet and the nav pill. DOM writes use textContent only.
 *
 * @param {{ doc: Document, storage: Storage, engine: object, byok: object,
 *   demoStatusUrl: string, page: object, reload: () => void, fetchImpl?: typeof fetch }} deps
 *   byok: { getSelectedByokProfile, loadByokStore, selectByokProfile, saveTabByokSetup } from runtime/byok.js
 */
export function mountAiSettings({ doc, storage, engine, byok, demoStatusUrl, page, reload, fetchImpl = fetch }) {
  const $ = (id) => doc.getElementById(id);
  const els = {
    pill: $("ai-pill"),
    pillLabel: $("ai-pill-label"),
    tabs: [$("ai-tab-demo"), $("ai-tab-own")].filter(Boolean),
    paneDemo: $("ai-pane-demo"),
    paneOwn: $("ai-pane-own"),
    demoDot: $("ai-demo-dot"),
    demoState: $("ai-demo-state"),
    demoModel: $("ai-demo-model"),
    demoDetail: $("ai-demo-detail"),
    demoStart: $("ai-demo-start"),
    ownDot: $("ai-own-dot"),
    ownState: $("ai-own-state"),
    ownLine: $("ai-own-line"),
    ownStart: $("ai-own-start"),
    ownResume: $("ai-own-resume"),
  };

  const hasKey = Boolean(!engine.publisherFundedLLM && engine.byokKey && engine.byokKey !== "demo");
  // The site offers the demo when its manifest declares a publisher-funded router, even while
  // this page runs on the visitor's own key.
  const siteFunded = engine.top?.manifest?.llm_router?.publisher_funded === true;
  let preference = hasKey ? "own" : readAiPreference(storage);
  if (hasKey) writeAiPreference(storage, "own");
  let tab = null; // the tab on screen; may differ from the active choice while browsing
  let demo = null; // { available } once the status call returns
  let lastSignal = ""; // what the page was last told, so it is told only on change

  const savedProfiles = () => {
    try {
      return byok.loadByokStore().profiles.filter((p) => p.key);
    } catch {
      return [];
    }
  };

  function render() {
    const profile = hasKey ? byok.getSelectedByokProfile() : null;
    const view = describeAiState({
      preference,
      publisherFunded: siteFunded,
      hasKey,
      demo,
      profile,
      savedProfiles: savedProfiles(),
    });
    const shown = tab || view.tab;

    if (els.pill) els.pill.dataset.tone = view.pill.tone;
    if (els.pillLabel) els.pillLabel.textContent = view.pill.label;
    for (const btn of els.tabs) btn.setAttribute("aria-checked", String(btn.dataset.choice === shown));
    if (els.paneDemo) els.paneDemo.hidden = shown !== "demo";
    if (els.paneOwn) els.paneOwn.hidden = shown !== "own";

    const demoActive = view.active === "demo";
    if (els.demoState) {
      els.demoState.textContent = demo === null && siteFunded
        ? "Checking…"
        : demoActive ? view.demo.state : view.demo.ready ? "Available" : view.demo.state;
    }
    if (els.demoDot) els.demoDot.className = `dot ${view.demo.ready ? (demoActive ? "dot-live" : "dot-idle") : "dot-error"}`;
    if (els.demoModel) els.demoModel.textContent = view.demo.model;
    if (els.demoDetail) els.demoDetail.textContent = view.demo.detail;
    if (els.demoStart) {
      // The sheet's own "Done" closes it; the card button only appears to switch to the demo.
      els.demoStart.textContent = "Switch to demo";
      els.demoStart.hidden = demoActive;
      els.demoStart.disabled = !view.demo.ready;
    }

    if (els.ownState) els.ownState.textContent = view.own.connected ? "Connected" : "Not connected";
    if (els.ownDot) els.ownDot.className = `dot ${view.own.connected ? "dot-live" : "dot-idle"}`;
    if (els.ownLine) els.ownLine.textContent = view.own.connected ? view.own.line : "No provider yet";
    // The runtime folds its provider form away when the site pays. Unfold it while the
    // visitor still has to connect, so Connect with OpenRouter / Otari is right there.
    const runtimeForm = doc.querySelector("#ai-pane-own .ns-settings");
    if (runtimeForm && shown === "own" && !view.own.connected) runtimeForm.open = true;
    if (els.paneOwn) els.paneOwn.dataset.connected = String(view.own.connected);
    if (els.ownStart) els.ownStart.hidden = true; // connected = active; the sheet's "Done" closes it
    if (els.ownResume) {
      els.ownResume.hidden = !view.own.resume;
      if (view.own.resume) els.ownResume.textContent = `Use “${view.own.resume.name}”`;
    }

    // The canvas talks to the AI when it is ready; otherwise it runs its quick search.
    const hint = view.active === "none" ? "connect" : "";
    const xray = aiXrayLabel(view, profile);
    const signal = JSON.stringify([view.aiReady, hint, xray]);
    if (signal !== lastSignal) {
      lastSignal = signal;
      page?.setAiReady?.(view.aiReady, hint);
      page?.setAiXrayInfo?.(xray);
    }
  }

  function choose(target) {
    const plan = planProviderSwitch({ target, hasKey });
    tab = plan.preference;
    if (plan.action === "deactivate-key") {
      // Set the visitor's key aside (it stays saved) and boot again on the demo router.
      writeAiPreference(storage, "demo");
      try {
        byok.selectByokProfile("");
        byok.saveTabByokSetup(null);
      } catch {
        /* storage blocked: the reload still clears this tab's state */
      }
      reload();
      return;
    }
    preference = plan.preference;
    writeAiPreference(storage, preference);
    render();
  }

  for (const btn of els.tabs) {
    btn.addEventListener("click", () => choose(btn.dataset.choice));
    btn.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const next = els.tabs[(els.tabs.indexOf(btn) + 1) % els.tabs.length];
      next.focus();
      choose(next.dataset.choice);
    });
  }
  els.demoStart?.addEventListener("click", () => {
    if (preference !== "demo" || hasKey) return choose("demo");
    page?.closeAiSheet?.();
  });
  els.ownStart?.addEventListener("click", () => page?.closeAiSheet?.());
  els.ownResume?.addEventListener("click", () => {
    const view = describeAiState({ preference, hasKey, savedProfiles: savedProfiles() });
    if (!view.own.resume) return;
    try {
      byok.selectByokProfile(view.own.resume.id);
      byok.saveTabByokSetup(null);
    } catch {
      return;
    }
    writeAiPreference(storage, "own");
    reload();
  });

  render();
  if (siteFunded) {
    fetchImpl(demoStatusUrl, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { available: false }))
      .catch(() => ({ available: false }))
      .then((body) => {
        demo = { available: body?.available === true };
        render();
      });
  } else {
    demo = { available: false };
    render();
  }
  return { render };
}
