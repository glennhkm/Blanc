// Voice-first canvas controller for Blanc Hub.
// The AI (Blanc's demo router or the visitor's own provider) leads the conversation here;
// search, consent, claims and receipts stay deterministic code. When the AI is not ready or
// fails, the same canvas runs its quick search without it.

import { VENUES, ECOSYSTEM_PEERS, DEMO_SCENARIOS, demoHintFor } from "./js/blanc-config.js";
import { parseVoiceReport, describeCategory } from "./js/voice-parser.js";
import { describeDateReading } from "./js/date-parser.js";
import { BlancStore } from "./js/blanc-store.js";
import { runVenueBlindSearch, runVenueClaimPopup } from "./js/bridge-runner.js";
import { runInvestigation } from "./js/investigation-runner.js";
import { buildXrayModel } from "./js/privacy-xray.js";
import { mountXrayPanel } from "./js/xray-panel.js";
import { checkPeerHealth } from "./js/peer-health.js";
import {
  buildSpokenSummary,
  readAloudPreference,
  saveReadAloudPreference,
  shouldSpeak,
} from "./js/spoken-summary.js";
import { verifyClaimReceipt } from "./protocol/vault-engine.js";
import { createVoiceSession } from "./js/voice-session.js";
import {
  SPEECH_LANGUAGES,
  pickSpeechLanguage,
  readSpeechLanguage,
  saveSpeechLanguage,
  resolveProcessing,
  processingLabel,
  chooseTranscript,
  describeSpeechError,
} from "./js/speech-config.js";
import { sanitizeOutboundQuery } from "./protocol/privacy-guard.js";
import { AiBackoff, SEARCH_TOOL, consumeTurnStream, decideFallback } from "./js/ai-turn.js";
import { buildSearchSummary, normalizeSearchArgs, withConsentTimeout } from "./js/ai-search.js";
import { PEER_ALLOW, PEER_DECLINE, checkPeerRequest, settleWithin } from "./js/peer-consent.js";
import { createTurnGate } from "./js/turn-gate.js";
import { JOIN_SNIPPET } from "./protocol/venue-protocol.js";
import { routeSummary } from "./js/route-summary.js";
import { wireTopbarMenu } from "./js/topbar-menu.js";
import { TOUR, TOUR_STEPS, createTour, tourView } from "./js/guided-tour.js";

const IS_LOCAL_DEV =
  typeof location !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

const IDLE_STATUS = "Tap to speak";
const COMPOSER_PLACEHOLDER = "Describe what you lost";
const AI_CONSENT_WAIT_MS = 60000;
const LINES = Object.freeze({
  thinking: "Thinking…",
  busyComposer: "Blanc is thinking…",
  busyQuick: "AI is busy, using quick search.",
  limitQuick: "Using quick search instead.",
  limitAsk: "Quick search still works. Describe what you lost, for example \"gray canvas backpack\".",
  busyNone: "AI is busy right now.",
  busyAsk: "AI is busy right now. Describe what you lost, for example \"gray canvas backpack\".",
  connect: "Connect a provider in AI settings to talk with Blanc's AI.",
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

export function initBlancPage() {
  const store = new BlancStore();
  // AI: ready when the demo router or the visitor's own provider can answer (ai-settings.js).
  let aiReady = false;
  let aiHint = ""; // "connect" when the visitor chose their own provider but has not connected it
  let aiRunner = null; // (text) => AsyncIterable of runtime turn events (site.js)
  let aiXray = null; // { provider, label } for the Privacy X-Ray, or null
  const aiBackoff = new AiBackoff(3);
  const turnGate = createTurnGate();
  const lateSearchListeners = [];
  const resetListeners = [];
  let lastAiText = ""; // the visitor's message for the running AI turn (date fallback)
  let chatEpoch = 0; // bumped by "New"; results from an older chat are dropped
  let activeAbort = null;
  let pendingConsentResolve = null;
  let pendingPeerDecline = null; // closes an open partner card (FlightRights) as "Cancel"
  // Partial report kept while Blanc asks a follow-up (e.g. "what color?").
  let pendingReport = null;
  let voiceSession = null; // the one live mic session (js/voice-session.js), or null
  let speechLang = "en-US";
  let speechProcessing = null; // { processLocally, where, canInstall } for speechLang
  let speechWhereUsed = ""; // where the last mic session actually ran (for the X-Ray)
  const activeClaimControllers = new Map();
  let els = {};
  // Privacy X-Ray: who was contacted (oldest first) and the last text prepared to leave.
  const contactLog = [];
  let lastOutbound = null;
  let xray = null;
  let xrayAutoOpened = false;
  // Voice-first both ways: results are read aloud only for reports that came from the mic.
  let reportFromVoice = false;
  let readAloudEnabled = true;
  // Told what really happened on this page; it only shows the next instruction.
  const tour = createTour({ render: (phase) => renderTour(phase) });

  const page = {
    store,
    syncFromStore() {
      if (typeof document === "undefined") return;
      cancelOngoingRun();
      renderVenuesDrawer();
    },
    setAiRunner(runner) {
      aiRunner = typeof runner === "function" ? runner : null;
    },
    setAiReady(ready, hint = "") {
      aiReady = Boolean(ready);
      aiHint = hint === "connect" ? "connect" : "";
    },
    setAiXrayInfo(info) {
      aiXray = info && typeof info.label === "string" && info.label ? { provider: info.provider, label: info.label } : null;
      if (typeof document !== "undefined") renderXray();
    },
    // The AI sheet's "Done": get the sheet out of the way.
    closeAiSheet() {
      if (typeof document === "undefined") return;
      setSettingsOpen(false);
    },
    onLateSearchResult(cb) {
      if (typeof cb === "function") lateSearchListeners.push(cb);
    },
    // "New" starts a fresh conversation: the AI forgets the old one too.
    onReset(cb) {
      if (typeof cb === "function") resetListeners.push(cb);
    },
    // search_venues site action: the model asks, the canvas runs its own deterministic search.
    runAiSearch: (args) => runAiSearch(args),
    // engine.onConsent for partner agents (FlightRights Desk), answered on the canvas.
    askPeerConsent: (info) => askPeerConsent(info),
  };

  if (typeof document === "undefined") {
    return page;
  }

  function queryElements() {
    els = {
      venuesToggleBtn: document.getElementById("venues-toggle-btn"),
      venuesDrawer: document.getElementById("venues-drawer"),
      venuesDrawerList: document.getElementById("venues-drawer-list"),
      settingsToggleBtn: document.getElementById("settings-toggle-btn"),
      settingsDrawer: document.getElementById("settings-drawer"),
      aiPill: document.getElementById("ai-pill"),
      menuBtn: document.getElementById("menu-btn"),
      topbarMenu: document.getElementById("topbar-menu"),
      routeToggle: document.getElementById("route-toggle"),
      routeToggleLabel: document.getElementById("route-toggle-label"),
      settingsCloseBtn: document.getElementById("settings-close-btn"),
      voiceStage: document.getElementById("voice-stage"),
      voiceBtn: document.getElementById("voice-btn"),
      miniVoiceBtn: document.getElementById("mini-voice-btn"),
      voiceStatus: document.getElementById("voice-status"),
      quickChips: document.getElementById("quick-chips"),
      chatStream: document.getElementById("chat-stream"),
      tourStartBtn: document.getElementById("tour-start-btn"),
      tourBar: document.getElementById("tour-bar"),
      tourStep: document.getElementById("tour-step"),
      tourText: document.getElementById("tour-text"),
      tourActions: document.getElementById("tour-actions"),
      tourEndBtn: document.getElementById("tour-end-btn"),
      composerBar: document.getElementById("composer-bar"),
      chatForm: document.getElementById("chat-form"),
      chatInput: document.getElementById("chat-input"),
      chatSendBtn: document.getElementById("chat-send-btn"),
      resetChatBtn: document.getElementById("reset-chat-btn"),
      protocolBtn: document.getElementById("protocol-btn"),
      personaBtn: document.getElementById("persona-btn"),
      personaDialog: document.getElementById("persona-dialog"),
      personaCloseBtn: document.getElementById("persona-close-btn"),
      protocolDialog: document.getElementById("protocol-dialog"),
      protocolCloseBtn: document.getElementById("protocol-close-btn"),
      protocolSnippet: document.getElementById("protocol-snippet"),
      copyProtocolBtn: document.getElementById("copy-protocol-btn"),
      copyProtocolStatus: document.getElementById("copy-protocol-status"),
      xrayPanel: document.getElementById("xray-panel"),
      xrayToggleBtn: document.getElementById("xray-toggle-btn"),
      readAloudBtn: document.getElementById("read-aloud-btn"),
      speechControls: document.getElementById("speech-controls"),
      speechLangSelect: document.getElementById("speech-lang"),
      speechProcessingEl: document.getElementById("speech-processing"),
      speechFooter: document.getElementById("speech-footer"),
      speechInstallBtn: document.getElementById("speech-install-btn"),
    };
  }

  function scrollToBottom() {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
    }
  }

  function setVoiceButtonState(listening) {
    for (const btn of [els.voiceBtn, els.miniVoiceBtn]) {
      if (!btn) continue;
      btn.classList.toggle("voice-recording", listening);
      btn.setAttribute("aria-pressed", listening ? "true" : "false");
    }
  }

  /** Drops the live mic session without submitting (language change, reset, a new run). */
  function stopVoiceRecognition() {
    const session = voiceSession;
    voiceSession = null;
    setVoiceButtonState(false);
    session?.cancel();
  }

  function stopSpeaking() {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // speech is optional
    }
  }

  function speak(text, lang) {
    const canSpeak = typeof window.SpeechSynthesisUtterance === "function" && Boolean(window.speechSynthesis);
    if (!text || !shouldSpeak({ fromVoice: reportFromVoice, enabled: readAloudEnabled, canSpeak })) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      window.speechSynthesis.speak(utterance);
    } catch {
      // speech is optional; the written result is already on screen
    }
  }

  // Quick path: the deterministic English summary.
  function speakSummary(result, item) {
    speak(buildSpokenSummary(result, item), "en-US");
  }

  // AI path: the AI's own reply, in the language the visitor speaks.
  function speakText(text) {
    speak(text, speechLang);
  }

  function renderReadAloudToggle() {
    if (!els.readAloudBtn) return;
    const canSpeak = typeof window.SpeechSynthesisUtterance === "function" && Boolean(window.speechSynthesis);
    els.readAloudBtn.hidden = !canSpeak;
    els.readAloudBtn.setAttribute("aria-pressed", String(readAloudEnabled));
    els.readAloudBtn.textContent = `Read aloud: ${readAloudEnabled ? "On" : "Off"}`;
  }

  function cancelOngoingRun() {
    stopVoiceRecognition();
    stopSpeaking();
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    if (pendingConsentResolve) {
      const resolve = pendingConsentResolve;
      pendingConsentResolve = null;
      resolve(false);
    }
    if (pendingPeerDecline) {
      const decline = pendingPeerDecline;
      pendingPeerDecline = null;
      decline();
    }
    for (const ctrl of activeClaimControllers.values()) {
      ctrl.abort();
    }
    activeClaimControllers.clear();
  }

  // Ends the visible search only (its consent card and blind searches), not claims or the mic.
  function cancelActiveSearch() {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    if (pendingConsentResolve) {
      const resolve = pendingConsentResolve;
      pendingConsentResolve = null;
      resolve(false);
    }
  }

  function renderVenuesDrawer() {
    if (!els.venuesDrawerList) return;
    const state = store.getState();
    const items = state.venues.map((v) => {
      const li = el("li", "venue-mini-item");
      const left = el("span", "venue-mini-name");
      left.append(el("span", `dot dot-${v.status}`), document.createTextNode(v.venueName));
      const link = el("a", "", "Visit");
      link.href = v.pageUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      li.append(left, link);
      return li;
    });

    const peerLi = el("li", "venue-mini-item");
    const peerLeft = el("span", "venue-mini-name");
    peerLeft.append(el("span", "dot dot-live"), document.createTextNode(ECOSYSTEM_PEERS.flightRights.name));
    const peerLink = el("a", "", "Live peer");
    peerLink.href = ECOSYSTEM_PEERS.flightRights.pageUrl;
    peerLink.target = "_blank";
    peerLink.rel = "noopener noreferrer";
    peerLi.append(peerLeft, peerLink);
    items.push(peerLi);

    els.venuesDrawerList.replaceChildren(...items);
    renderRoutePreview(state.venues);
  }

  // The hero's route: the independent websites Blanc can ask, with live status dots. The list sits
  // behind one button whose label says how many places there are and what is happening.
  function renderRoutePreview(venues) {
    if (els.routeToggle) {
      const summary = routeSummary(venues);
      els.routeToggle.dataset.tone = summary.tone;
      if (els.routeToggleLabel) els.routeToggleLabel.textContent = summary.label;
    }
    const route = document.getElementById("route-preview");
    if (!route) return;
    route.style.setProperty("--stops", String(Math.max(1, venues.length)));
    const TYPE_LABEL = { airport: "Airport", airline: "Airline", hotel: "Hotel" };
    route.replaceChildren(
      ...venues.map((v) => {
        const li = el("li", `route-stop route-${v.status || "idle"}`);
        const node = el("span", "route-node");
        node.setAttribute("aria-hidden", "true");
        li.append(
          node,
          el("span", "route-type", TYPE_LABEL[v.venueType] || v.venueType),
          el("span", "route-name", v.venueName)
        );
        return li;
      })
    );
  }

  function renderXray() {
    xray?.render(
      buildXrayModel(
        { ...store.getState(), outboundPreview: lastOutbound, speechProcessing: speechWhereUsed },
        contactLog,
        aiXray
      )
    );
  }

  function logContact(venue, action, payload) {
    let host = venue.origin;
    try {
      host = new URL(venue.origin).host;
    } catch {
      // keep the raw origin string
    }
    contactLog.push({ host, at: new Date().toISOString(), action, requestChars: JSON.stringify(payload).length });
    renderXray();
  }

  function renderQuickChips() {
    if (!els.quickChips) return;
    const buttons = DEMO_SCENARIOS.map((scenario) => {
      const btn = el("button", "chip-btn", scenario.chipLabel);
      btn.type = "button";
      btn.title = scenario.title;
      btn.addEventListener("click", () => {
        if (turnGate.busy) return; // Blanc is still answering
        tour.event("own-report");
        startScenario(scenario);
      });
      return btn;
    });
    els.quickChips.replaceChildren(...buttons);
  }

  // An example, sent the way a typed report is: through the AI when it is ready, else the quick search.
  function startScenario(scenario) {
    if (!aiPathOpen()) {
      runScenario(scenario);
      return;
    }
    stopVoiceRecognition();
    stopSpeaking();
    const loaded = store.loadScenario(scenario.id);
    renderXray();
    if (!loaded.ok) {
      appendMessage("bot", loaded.reason || "Could not load that demo scenario.");
      return;
    }
    handleUserMessage(scenario.prompt);
  }

  function renderTour(phase) {
    const view = tourView(phase);
    if (!els.tourBar) return;
    els.tourBar.hidden = !view;
    els.composerBar?.classList.toggle("tour-active", Boolean(view));
    document.body.classList.toggle("tour-on", Boolean(view));
    if (!view) return;
    els.tourStep.textContent = `Step ${view.step} of ${TOUR_STEPS}`;
    els.tourText.textContent = view.text;
    els.tourActions.replaceChildren(
      ...view.actions.map(({ id, label }) => {
        // Only an action that moves the tour itself is primary; the rest point at the page's own buttons.
        const btn = el("button", id.startsWith("send") ? "btn-primary" : "btn-secondary", label);
        btn.type = "button";
        btn.addEventListener("click", () => runTourAction(id));
        return btn;
      })
    );
    document.body.style.setProperty("--tour-height", `${els.tourBar.offsetHeight}px`);
    // The card this step is about was just drawn: keep it clear of the bar.
    if (phase !== "report") scrollToBottom();
  }

  function runTourAction(id) {
    if (id === "privacy") {
      if (!xray?.isOpen()) xray?.open();
      return;
    }
    if (id === "staff") {
      els.personaDialog?.showModal();
      return;
    }
    if (id === "show") {
      const selector = tour.phase === "consent" ? ".grouped-consent .btn-primary" : `[data-candidate="${TOUR.candidateId}"]`;
      const target = [...els.chatStream.querySelectorAll(selector)].at(-1);
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
      target?.focus({ preventScroll: true });
      return;
    }
    if (turnGate.busy) return; // Blanc is still answering
    const scenario = DEMO_SCENARIOS.find((s) => s.id === TOUR.scenarioId);
    tour.event("sent");
    if (id === "send-quick") runScenario(scenario);
    else startScenario(scenario);
  }

  // 1-click demo: fills Blanc's private vault with the scenario's fictional traveler,
  // then runs the same consent → blind search flow as a typed report.
  function runScenario(scenario) {
    cancelOngoingRun();
    reportFromVoice = false;
    pendingReport = null;
    const loaded = store.loadScenario(scenario.id);
    renderXray();
    if (!loaded.ok) {
      appendMessage("bot", loaded.reason || "Could not load that demo scenario.");
      return;
    }
    appendMessage("user", scenario.prompt);
    investigate({
      preselectedIds: scenario.selectedVenueIds,
      venueHints: [],
      dateInfo: { iso: "", matchedText: "", rule: "" },
      extraStrippedTypes: [],
    });
  }

  function appendMessage(role, text) {
    if (!els.chatStream) return null;
    if (els.voiceStage) els.voiceStage.classList.add("compact");
    if (els.composerBar) els.composerBar.dataset.started = "true";
    if (els.resetChatBtn) els.resetChatBtn.hidden = false;
    const bubble = el("div", `msg msg-${role}`);
    if (text) bubble.append(el("p", "", text));
    els.chatStream.append(bubble);
    scrollToBottom();
    return bubble;
  }

  // A small tertiary line: what happened to the AI, never a result.
  function appendNote(text) {
    if (!els.chatStream) return null;
    const note = el("p", "ai-fallback-note", text);
    note.setAttribute("role", "status");
    els.chatStream.append(note);
    scrollToBottom();
    return note;
  }

  // One card, every origin listed by host with its own checkbox. Nothing is contacted before
  // "Allow", and unticked origins are never contacted. Resolves to the approved venue ids.
  function askGroupedConsent(venues, preview, preselectedIds, hintedIds) {
    return new Promise((resolve) => {
      const card = el("div", "inline-consent grouped-consent");
      card.setAttribute("role", "region");
      card.setAttribute("aria-label", "Consent for blind search");

      const heading = el("h3", "", "Ask these places?");
      heading.tabIndex = -1;
      const top = el("div", "consent-top");
      top.append(heading);

      const shareLabel = el("p", "consent-lead", "They will only see this description:");
      const code = el("p", "consent-code", preview.outboundText);
      const piiText =
        preview.strippedTypes.length > 0
          ? `We removed your ${preview.strippedTypes.join(" and ")}. It won't be shared.`
          : "Your name and contact details are never shared.";
      const piiNote = el("div", `pii-note${preview.strippedTypes.length > 0 ? " stripped" : ""}`, piiText);

      const list = el("fieldset", "consent-venues");
      list.append(el("legend", "visually-hidden", "Places to ask"));
      const TYPE_LABEL = { airport: "Airport", airline: "Airline", hotel: "Hotel" };
      const boxes = [];
      for (const venue of venues) {
        const row = el("label", "consent-venue");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.value = venue.venueId;
        box.checked = preselectedIds.includes(venue.venueId);
        const name = el("span", "consent-venue-name", venue.venueName);
        row.append(box, name, el("span", "consent-venue-host", TYPE_LABEL[venue.venueType] || ""));
        list.append(row);
        boxes.push(box);
      }

      const hintNote =
        hintedIds.length > 0
          ? el(
              "p",
              "venue-hint",
              `You mentioned ${venues
                .filter((v) => hintedIds.includes(v.venueId))
                .map((v) => v.venueName)
                .join(" and ")}, so only that is ticked.`
            )
          : null;

      const actions = el("div", "inline-actions");
      const allowBtn = el("button", "btn-primary", "Ask");
      allowBtn.type = "button";
      const cancelBtn = el("button", "btn-secondary", "Cancel");
      cancelBtn.type = "button";

      const refreshAllow = () => {
        const n = boxes.filter((b) => b.checked).length;
        allowBtn.disabled = n === 0;
        allowBtn.textContent = n === venues.length ? `Ask all ${n}` : `Ask ${n}`;
      };
      for (const box of boxes) box.addEventListener("change", refreshAllow);
      refreshAllow();

      let settled = false;
      const settle = (approved) => {
        if (settled) return;
        settled = true;
        if (pendingConsentResolve === settleFromOutside) pendingConsentResolve = null;
        const ids = approved ? boxes.filter((b) => b.checked).map((b) => b.value) : [];
        for (const b of boxes) b.disabled = true;
        const skipped = venues.length - ids.length;
        actions.replaceChildren(
          el(
            "span",
            "drawer-note",
            ids.length === 0
              ? "Cancelled. Nobody was contacted."
              : `Asked ${ids.length} place${ids.length === 1 ? "" : "s"}${
                  skipped > 0 ? `; ${skipped} not contacted` : ""
                }.`
          )
        );
        resolve(ids);
      };
      // cancelOngoingRun() resolves through this hook; any non-array answer means "contact nobody".
      const settleFromOutside = () => settle(false);
      pendingConsentResolve = settleFromOutside;

      allowBtn.addEventListener("click", () => settle(true));
      cancelBtn.addEventListener("click", () => settle(false));
      card.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.target === cancelBtn || event.target === allowBtn) return;
        if (allowBtn.disabled) return;
        event.preventDefault();
        settle(true);
      });

      actions.append(allowBtn, cancelBtn);
      card.append(top, shareLabel, code, piiNote, list);
      if (hintNote) card.append(hintNote);
      card.append(actions);
      els.chatStream.append(card);
      scrollToBottom();
      heading.focus();
      tour.event("consent");
    });
  }

  function appendReceiptCard(item) {
    let tampered = false;
    let verifySeq = 0;
    const card = el("article", "receipt-card");
    const head = el("div", "receipt-head");
    const badge = el("span", "receipt-badge", "Verified");
    badge.setAttribute("role", "status");
    head.append(el("span", "receipt-code", item.claimCode), badge);

    const hashEl = el("p", "receipt-hash", `SHA-256: ${item.receiptHash}`);
    const tamperBtn = el("button", "link-btn", "Flip one byte");
    tamperBtn.type = "button";

    tamperBtn.addEventListener("click", async () => {
      const nextTampered = !tampered;
      const mySeq = ++verifySeq;
      const orig = String(item.receiptHash || "");
      const flipped = orig.slice(-1) === "0" ? "1" : "0";
      const testHash = nextTampered ? `${orig.slice(0, -1)}${flipped}` : orig;

      try {
        const check = await verifyClaimReceipt({
          version: 1,
          payload: item.receiptEnvelope.payload,
          receiptHash: testHash,
        });
        if (mySeq !== verifySeq) return;
        tampered = nextTampered;
        card.classList.toggle("tampered", !check.valid);
        badge.textContent = check.valid ? "Verified" : "Integrity check failed";
        hashEl.textContent = `SHA-256: ${testHash}`;
        tamperBtn.textContent = tampered ? "Restore digest" : "Flip one byte";
      } catch {
        if (mySeq !== verifySeq) return;
        badge.textContent = "Verification Error";
      }
    });

    const details = el("details", "receipt-details");
    const foot = el("div", "receipt-foot");
    foot.append(el("span", "drawer-note", "Change 1 byte and the integrity check fails"), tamperBtn);
    const note = el(
      "p",
      "receipt-note",
      "This SHA-256 digest proves the receipt was not changed after the venue issued it. It does not prove who issued it."
    );
    details.append(el("summary", "", "Receipt details"), hashEl, note, foot);
    card.append(
      el("p", "receipt-label", "Your claim code"),
      head,
      el("p", "receipt-venue", `Pick it up at ${item.venueName}`),
      el("p", "receipt-pickup", `${item.pickupDesk} · ${item.pickupHours}`),
      details
    );
    els.chatStream.append(card);
    scrollToBottom();
  }

  function appendFlightRightsCard(report, checkedCount = VENUES.length) {
    const peer = ECOSYSTEM_PEERS.flightRights;
    const card = el("div", "escalation-card");
    const notFound =
      checkedCount === 1
        ? "The vault you checked has no match for your bag."
        : `None of the ${checkedCount} vaults you checked matched your bag.`;
    const peerStatus = el("span", "peer-status checking", "Checking…");
    peerStatus.setAttribute("role", "status");
    const body = el("p", "", `${notFound} ${peer.name} can explain your baggage rights.`);
    card.append(el("h3", "", "Not found yet"), peerStatus, body);

    const actions = el("div", "inline-actions");
    const link = el("a", "btn-primary", `Open ${peer.name}`);
    link.href = peer.pageUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    actions.append(link);
    card.append(actions);
    els.chatStream.append(card);
    scrollToBottom();

    checkPeerHealth(peer.networkUrl).then((health) => {
      if (!card.isConnected) return;
      if (health.online) {
        peerStatus.className = "peer-status online";
        peerStatus.textContent = "Available";
        body.textContent = `${notFound} ${peer.name}, an independent service, can explain your baggage rights under the Montreal Convention.`;
        if (aiPathOpen()) {
          const askAiBtn = el("button", "btn-secondary", "Ask about my rights");
          askAiBtn.type = "button";
          askAiBtn.addEventListener("click", () => {
            if (turnGate.busy) return;
            handleUserMessage(
              `My ${report.color || "red"} ${report.category} from Larkspur Air was not found. What are my baggage rights?`
            );
          });
          actions.append(askAiBtn);
        }
      } else {
        // Honest fallback: no invented amounts, just what is generally true and what to do next.
        peerStatus.className = "peer-status offline";
        peerStatus.textContent = "Unavailable right now";
        body.textContent = `${notFound} Report the missing bag at your airline's baggage desk as soon as you can, and keep your bag tag and receipts. Compensation is decided by the airline under its conditions of carriage and conventions such as the Montreal Convention.`;
        link.textContent = `Try ${peer.name} anyway`;
        link.className = "btn-secondary";
      }
      scrollToBottom();
    });
  }

  function renderMatchInsideBubble(bubble, venue, cand) {
    const box = el("div", "match-card");
    box.append(
      el("p", "match-title", "To confirm it's yours, they ask:"),
      el("p", "match-prompt", cand.challengePrompt)
    );
    // Shown only here, on Blanc's own origin, so the traveler can answer in the venue window.
    // Blanc never types it into that window.
    const ownNote = store.getOwnerNote();
    if (ownNote) box.append(el("p", "owner-note", `Your private note: ${ownNote}`));
    const scenario = DEMO_SCENARIOS.find((s) => s.id === store.getState().activeScenarioId);
    const demoHint = demoHintFor(scenario, venue.venueId, cand.candidateId);
    if (demoHint) box.append(el("p", "judge-hint", `Demo: ${demoHint}`));

    const claimKey = `${venue.venueId}:${cand.candidateId}`;
    const VERIFY_LABEL = `Answer on ${venue.venueName}'s site`;
    const btn = el("button", "btn-primary", VERIFY_LABEL);
    btn.type = "button";
    btn.dataset.candidate = cand.candidateId;
    btn.addEventListener("click", () => {
      if (activeClaimControllers.has(claimKey)) return;
      const ctrl = new AbortController();
      activeClaimControllers.set(claimKey, ctrl);
      btn.disabled = true;
      btn.textContent = "Waiting for the venue window…";

      // Synchronous call inside click handler so browser never blocks popup.
      const claimRun = runVenueClaimPopup(venue, cand.candidateId, { signal: ctrl.signal });
      logContact(venue, "claim_lost_item", { candidateId: cand.candidateId });
      tour.event("claim-open");
      claimRun
        .then((res) => {
          if (ctrl.signal.aborted) return;
          if (res && res.ok && res.integrityValid && res.receipt) {
            const saved = store.recordReceipt({
              ...res.receipt,
              integrityValid: true,
              receiptEnvelope: res.receiptEnvelope,
            });
            btn.textContent = "Confirmed";
            renderVenuesDrawer();
            renderXray();
            if (saved.ok) {
              appendReceiptCard(saved.receipt);
              tour.event("receipt");
            }
          } else {
            btn.disabled = false;
            btn.textContent = VERIFY_LABEL;
            appendMessage("bot", res?.reason || `Verification at ${venue.venueName} did not complete.`);
            tour.event("claim-failed");
          }
        })
        .catch(() => {
          if (ctrl.signal.aborted) return;
          btn.disabled = false;
          btn.textContent = VERIFY_LABEL;
          tour.event("claim-failed");
        })
        .finally(() => {
          if (activeClaimControllers.get(claimKey) === ctrl) {
            activeClaimControllers.delete(claimKey);
          }
        });
    });

    box.append(btn);
    bubble.append(box);
  }

  async function runSeamlessInvestigation(rawText) {
    cancelOngoingRun();

    const rawSanitized = sanitizeOutboundQuery({ keywords: rawText });
    const parsed = parseVoiceReport(rawText);
    const earlier = pendingReport || {};
    const category = parsed.category !== "other" ? parsed.category : earlier.category || "other";
    const color = parsed.color;
    // A follow-up answer ("it's gray") keeps the date and places said in the first message.
    const dateInfo = parsed.date
      ? { iso: parsed.date, matchedText: parsed.dateText, rule: parsed.dateRule }
      : earlier.dateInfo || { iso: "", matchedText: "", rule: "" };
    const venueHints = parsed.venueHints.length > 0 ? parsed.venueHints : earlier.venueHints || [];
    const date = dateInfo.iso;

    if (category === "other" && !color) {
      appendMessage(
        "bot",
        "What was it, and what color? For example: \"gray canvas backpack\"."
      );
      return;
    }

    if (!color) {
      pendingReport = { category, dateInfo, venueHints };
      appendMessage("bot", `Got it, ${describeCategory(category)}. What color is it?`);
      return;
    }

    pendingReport = null;
    const draftRes = store.setReportDraft({
      category,
      color,
      date,
      keywords: parsed.keywords,
      selectedVenueIds: VENUES.map((v) => v.venueId),
    });

    if (!draftRes.ok) {
      appendMessage("bot", draftRes.reason || "Could you describe the item's category and primary color?");
      return;
    }

    await investigate({
      preselectedIds: venueHints.length > 0 ? venueHints : VENUES.map((v) => v.venueId),
      venueHints,
      dateInfo,
      extraStrippedTypes: rawSanitized.strippedTypes,
    });
  }

  // Shared by typed/spoken reports and 1-click scenarios: uses the report already in the store.
  async function investigate({ preselectedIds, venueHints, dateInfo, extraStrippedTypes, silent = false }) {
    const { preview, args } = store.getSanitizedSearchArgs();
    // Preserve any PII stripped from the user's raw sentence in the Consent Card notice!
    const mergedPreview = {
      ...preview,
      strippedTypes: Array.from(new Set([...preview.strippedTypes, ...extraStrippedTypes])),
    };
    lastOutbound = mergedPreview;
    renderXray();
    if (mergedPreview.strippedTypes.length > 0 && xray) {
      // Wide screens have room beside the chat, so the panel opens itself once.
      // Narrower screens would cover the consent card, so only the X-Ray button pulses.
      const roomBeside = window.matchMedia?.("(min-width: 1180px)").matches;
      if (!xrayAutoOpened && roomBeside) {
        xrayAutoOpened = true;
        xray.open();
      }
      if (xray.isOpen()) {
        xray.pulseStripped();
      } else if (els.xrayToggleBtn) {
        els.xrayToggleBtn.classList.remove("attention");
        void els.xrayToggleBtn.offsetWidth; // restart the animation
        els.xrayToggleBtn.classList.add("attention");
        // On phones the Privacy button is folded into the menu, so the menu button carries the cue.
        if (els.menuBtn) {
          els.menuBtn.classList.remove("attention");
          void els.menuBtn.offsetWidth;
          els.menuBtn.classList.add("attention");
        }
      }
    }

    // Venues the traveler mentioned go first and are pre-ticked; the rest keep route order.
    const orderedVenues = [
      ...VENUES.filter((v) => venueHints.includes(v.venueId)),
      ...VENUES.filter((v) => !venueHints.includes(v.venueId)),
    ];

    const controller = new AbortController();
    activeAbort = controller;

    const statusBubble = appendMessage("bot", `Looking for your ${args.color} ${args.category}…`);
    const dateReading = describeDateReading(dateInfo);
    if (dateReading) statusBubble.append(el("p", "date-reading", dateReading));
    const strip = el("div", "route-strip");
    const stopPills = new Map();
    for (const v of orderedVenues) {
      const pill = el("span", "stop-pill");
      pill.append(el("span", "stop-name", v.venueName), el("span", "stop-state", "waiting"));
      stopPills.set(v.venueId, pill);
      strip.append(pill);
    }
    statusBubble.append(strip);

    const venueById = new Map(VENUES.map((v) => [v.venueId, v]));
    const STATUS_VIEW = {
      awaiting_consent: { label: "waiting", message: "Waiting for consent" },
      declined: { label: "skipped", message: "Not ticked — origin was not contacted" },
      checking: { label: "checking", message: "Blind search running" },
      no_match: { label: "not found", message: "No match" },
      error: { label: "offline", message: "Unreachable" },
      matched: { label: "found", message: "Possible match" },
    };

    const onUpdate = (venueId, status, payload = {}) => {
      const venue = venueById.get(venueId);
      const view = STATUS_VIEW[status];
      if (!venue || !view) return;
      const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
      store.setVenueStatus(venueId, status, {
        message: status === "error" ? payload.reason || view.message : view.message,
        ...(status === "matched" ? { matched: true, candidates } : {}),
      });
      const pill = stopPills.get(venueId);
      if (pill) {
        pill.className = `stop-pill ${status}`;
        pill.replaceChildren(
          el("span", "stop-name", venue.venueName),
          el("span", "stop-state", status === "matched" ? (candidates.length === 1 ? "found" : `${candidates.length} found`) : view.label)
        );
      }
      renderVenuesDrawer();
      if (status === "matched") {
        const hitBubble = appendMessage(
          "bot",
          `Good news: ${venue.venueName} may have it.`
        );
        for (const cand of candidates) {
          renderMatchInsideBubble(hitBubble, venue, cand);
          tour.event("matched", { venueId, candidateId: cand.candidateId });
        }
      }
    };

    let consentAt = 0;
    const result = await runInvestigation({
      venues: orderedVenues,
      args,
      preview: mergedPreview,
      askConsent: async (venues, preview) => {
        const ids = await askGroupedConsent(venues, preview, preselectedIds, venueHints);
        consentAt = performance.now();
        tour.event(ids.length > 0 ? "allowed" : "declined");
        return ids;
      },
      search: (venue, searchArgs, { signal }) => {
        logContact(venue, "search_lost_items", searchArgs);
        return runVenueBlindSearch(venue, searchArgs, { signal });
      },
      onUpdate,
      signal: controller.signal,
    });

    if (activeAbort === controller) activeAbort = null;
    if (result.cancelled) return result;
    tour.event("search-ended");
    if (IS_LOCAL_DEV && consentAt) {
      console.debug(`[blanc] consent → all venues answered in ${Math.round(performance.now() - consentAt)} ms`);
    }

    if (!silent) speakSummary(result, args);

    if (result.checked.length === 0) {
      appendMessage("bot", "Nothing was sent. Choose at least one place when you're ready.");
    } else if (result.matches.length === 0) {
      if (result.offerFlightRights) {
        appendFlightRightsCard(store.getState().report, result.checked.length);
      } else {
        appendMessage(
          "bot",
          "Not found yet. Staff log new items every day, so try again later."
        );
      }
    }
    return result;
  }

  function aiPathOpen() {
    return aiReady && typeof aiRunner === "function" && aiBackoff.open;
  }

  function setComposerBusy(busy) {
    if (els.chatForm) els.chatForm.setAttribute("aria-busy", String(busy));
    if (els.chatSendBtn) els.chatSendBtn.disabled = busy;
    if (els.voiceBtn) els.voiceBtn.disabled = busy || !hasSpeechRecognition();
    if (els.miniVoiceBtn) els.miniVoiceBtn.disabled = busy || !hasSpeechRecognition();
    if (els.chatInput) els.chatInput.placeholder = busy ? LINES.busyComposer : COMPOSER_PLACEHOLDER;
  }

  function hasSpeechRecognition() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function notifyReset() {
    for (const cb of resetListeners) {
      try {
        cb();
      } catch {
        // the canvas is already clear
      }
    }
  }

  // One AI turn. Like the runtime's own chat, only the final, cleaned answer is shown (raw
  // model text can be protocol JSON). Until then a "Thinking…" bubble sits at the end of the
  // conversation; the search action draws its own cards, so the bubble moves below them.
  async function runAiTurn(text, epoch) {
    const current = () => turnGate.isCurrent(epoch);
    let thinking = null;
    const showThinking = () => {
      if (thinking?.isConnected || !current()) return;
      thinking = appendMessage("bot", LINES.thinking);
      thinking?.classList.add("thinking");
    };
    const hideThinking = () => {
      thinking?.remove();
      thinking = null;
    };
    showThinking();

    const outcome = await consumeTurnStream(aiRunner(text), {
      onToolStarted: (name) => {
        if (name === SEARCH_TOOL) hideThinking();
      },
      onToolEnded: (name) => {
        if (name === SEARCH_TOOL) showThinking();
      },
    });
    hideThinking();
    // "New" was pressed while this turn ran: show nothing, and forget what the runtime
    // recorded for it (the in-flight turn writes into the fresh history when it ends).
    if (!current()) {
      if (!turnGate.busy) notifyReset();
      return;
    }

    if (outcome.ok) {
      aiBackoff.succeed();
      if (outcome.text) {
        appendMessage("bot", outcome.text);
        speakText(outcome.text);
      }
      return;
    }

    if (outcome.limited) {
      // The demo's allowance is spent. Not a fault, so it does not count towards the backoff:
      // connecting a provider must bring the AI straight back.
      appendMessage("bot", outcome.text);
    } else {
      aiBackoff.fail();
      if (IS_LOCAL_DEV) console.debug("[blanc] AI turn failed:", outcome.error);
    }
    const next = decideFallback({ searchStarted: outcome.searchStarted, parsed: parseVoiceReport(text) });
    if (next === "quick-search") {
      appendNote(outcome.limited ? LINES.limitQuick : LINES.busyQuick);
      // Not awaited: the quick search's consent card must not hold the composer.
      void runSeamlessInvestigation(text);
    } else if (next === "ask-again") {
      appendNote(outcome.limited ? LINES.limitAsk : LINES.busyAsk);
    } else if (!outcome.limited) {
      appendNote(LINES.busyNone);
    }
  }

  async function handleUserMessage(rawText, { fromVoice = false } = {}) {
    const text = String(rawText ?? "").trim();
    if (!text) return;

    if (!aiPathOpen()) {
      reportFromVoice = fromVoice;
      appendMessage("user", text);
      if (aiHint === "connect") appendNote(LINES.connect);
      runSeamlessInvestigation(text);
      return;
    }

    if (!turnGate.tryStart()) return; // Blanc is still answering
    reportFromVoice = fromVoice;
    lastAiText = text;
    stopSpeaking();
    appendMessage("user", text);
    setComposerBusy(true);
    const epoch = turnGate.epoch;
    try {
      await runAiTurn(text, epoch);
    } finally {
      if (turnGate.isCurrent(epoch)) {
        turnGate.end(epoch);
        setComposerBusy(false);
        tour.event("turn-ended");
      }
    }
  }

  async function runAiSearch(rawArgs) {
    if (typeof document === "undefined") return { ok: false, reason: "No page to search from.", field: "" };
    if (!turnGate.claimSearch()) {
      return {
        ok: false,
        reason: "Already searched for this message. Report that result; search again only when the visitor asks.",
        field: "",
      };
    }
    const chatAtStart = chatEpoch;
    const checked = normalizeSearchArgs(rawArgs, { fallbackDate: parseVoiceReport(lastAiText).date });
    if (!checked.ok) return checked;
    const { report, venueIds } = checked;
    // Personal details the model put in its args are removed here and named on the card and X-Ray.
    const stripped = sanitizeOutboundQuery(report).strippedTypes;
    const draft = store.setReportDraft({ ...report, selectedVenueIds: venueIds });
    if (!draft.ok) return { ok: false, reason: draft.reason || "Could not use that report.", field: draft.field || "" };
    pendingReport = null;
    // A newer search replaces an older one whose card is still open.
    cancelActiveSearch();

    const named = venueIds.length < VENUES.length ? venueIds : [];
    const sentText = store.getSanitizedSearchArgs().preview.outboundText;
    const run = investigate({
      preselectedIds: venueIds,
      venueHints: named,
      dateInfo: { iso: report.date, matchedText: "", rule: "" },
      extraStrippedTypes: stripped,
      silent: true,
    }).then((result) => buildSearchSummary(result, VENUES, sentText));

    const answer = await withConsentTimeout(run, AI_CONSENT_WAIT_MS);
    if (answer?.status === "waiting_for_consent") {
      answer.sent = sentText; // what the card will send once the visitor answers
      // The card stays live. When the visitor answers, the next turn learns the result.
      run
        .then((summary) => {
          // A search replaced by a newer one, or a chat cleared with "New", is not news.
          if (summary.status === "cancelled" || chatEpoch !== chatAtStart) return;
          for (const cb of lateSearchListeners) {
            try {
              cb(summary);
            } catch {
              // a broken listener must not affect the canvas
            }
          }
        })
        .catch(() => {});
    }
    return answer;
  }

  // Partner agents (FlightRights Desk): code checks the question first, then the visitor
  // decides on a canvas card that shows exactly what will be sent.
  function askPeerConsent(info = {}) {
    const peerName = String(info.peerLabel || ECOSYSTEM_PEERS.flightRights.name);
    const requestText = String(info.requestText ?? "");
    if (typeof document === "undefined" || !els.chatStream) return Promise.resolve(PEER_DECLINE);
    const check = checkPeerRequest(requestText);
    if (!check.ok) {
      appendNote(`Blanc's question to ${peerName} had personal details or was too long, so it was not sent.`);
      return Promise.resolve(PEER_DECLINE);
    }
    const answer = new Promise((resolve) => {
      const card = el("div", "inline-consent peer-consent");
      card.setAttribute("role", "region");
      card.setAttribute("aria-label", `Consent to ask ${peerName}`);
      const heading = el("h3", "", `Ask ${peerName}?`);
      heading.tabIndex = -1;
      const top = el("div", "consent-top");
      top.append(heading);
      let host = String(info.peerOrigin || "");
      try {
        host = new URL(host).host;
      } catch {
        // keep the raw origin string
      }
      const actions = el("div", "inline-actions");
      const allowBtn = el("button", "btn-primary", "Ask");
      allowBtn.type = "button";
      const cancelBtn = el("button", "btn-secondary", "Cancel");
      cancelBtn.type = "button";
      let settled = false;
      const settle = (allow) => {
        if (settled) return;
        settled = true;
        if (pendingPeerDecline === declineFromOutside) pendingPeerDecline = null;
        actions.replaceChildren(
          el("span", "drawer-note", allow ? `Asked ${peerName}.` : `Cancelled. ${peerName} was not contacted.`)
        );
        if (allow) logContact({ origin: info.peerOrigin || ECOSYSTEM_PEERS.flightRights.origin }, "ask_partner", { requestText });
        resolve(allow ? PEER_ALLOW : PEER_DECLINE);
      };
      // "New", or no answer within the wait, closes the card as Cancel.
      const declineFromOutside = () => settle(false);
      pendingPeerDecline = declineFromOutside;
      setTimeout(declineFromOutside, AI_CONSENT_WAIT_MS);
      allowBtn.addEventListener("click", () => settle(true));
      cancelBtn.addEventListener("click", () => settle(false));
      actions.append(allowBtn, cancelBtn);
      card.append(
        top,
        el("p", "consent-lead", "They will only see this question:"),
        el("p", "consent-code", requestText),
        el("div", "pii-note", host ? `Sent to ${host}. Your name and contact details are never shared.` : "Your name and contact details are never shared."),
        actions
      );
      els.chatStream.append(card);
      scrollToBottom();
      heading.focus({ preventScroll: true });
    });
    // Belt and braces: the turn never waits on this card past the runtime's deadline.
    return settleWithin(answer, AI_CONSENT_WAIT_MS + 1000, PEER_DECLINE);
  }

  function siteStorage() {
    try {
      return window.localStorage;
    } catch {
      return null; // the localStorage getter itself throws when site data is blocked
    }
  }

  function renderSpeechProcessing() {
    const where = speechProcessing?.where || "";
    if (els.speechProcessingEl) {
      els.speechProcessingEl.textContent = where
        ? where === "on-device"
          ? "Voice: on device"
          : "Voice: browser"
        : "";
      els.speechProcessingEl.title = where ? processingLabel(where) : "";
      els.speechProcessingEl.dataset.where = where;
    }
    if (els.speechInstallBtn) els.speechInstallBtn.hidden = !speechProcessing?.canInstall;
    if (els.speechFooter) els.speechFooter.hidden = !where;
  }

  async function refreshSpeechProcessing(SpeechRec) {
    const lang = speechLang;
    speechProcessing = null;
    renderSpeechProcessing();
    const resolved = await resolveProcessing(SpeechRec, lang);
    if (lang !== speechLang) return; // the traveler switched language meanwhile
    speechProcessing = resolved;
    renderSpeechProcessing();
  }

  function wireSpeechControls(SpeechRec) {
    speechLang = pickSpeechLanguage({
      saved: readSpeechLanguage(siteStorage()),
      navigatorLanguages: typeof navigator !== "undefined" ? navigator.languages : [],
    });
    if (els.speechLangSelect) {
      els.speechLangSelect.replaceChildren(
        ...SPEECH_LANGUAGES.map((l) => {
          const opt = el("option", "", l.label);
          opt.value = l.code;
          return opt;
        })
      );
      els.speechLangSelect.value = speechLang;
      els.speechLangSelect.addEventListener("change", () => {
        speechLang = pickSpeechLanguage({ saved: els.speechLangSelect.value });
        saveSpeechLanguage(siteStorage(), speechLang);
        if (voiceSession) stopVoiceRecognition();
        refreshSpeechProcessing(SpeechRec);
      });
    }
    // install() needs a user gesture; it downloads the on-device language pack only.
    els.speechInstallBtn?.addEventListener("click", async () => {
      if (typeof SpeechRec.install !== "function") return;
      const btn = els.speechInstallBtn;
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Downloading…";
      try {
        await SpeechRec.install({ langs: [speechLang] });
      } catch {
        // stays on the browser service; the label below says so
      }
      btn.disabled = false;
      btn.textContent = label;
      await refreshSpeechProcessing(SpeechRec);
    });
    if (els.speechControls) els.speechControls.hidden = false;
    refreshSpeechProcessing(SpeechRec);
  }

  function wireVoice() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      if (els.voiceBtn) els.voiceBtn.disabled = true;
      if (els.miniVoiceBtn) els.miniVoiceBtn.disabled = true;
      if (els.voiceStatus) {
        els.voiceStatus.textContent =
          "Voice needs Chrome, Edge or Safari. Type below instead.";
      }
      return;
    }
    wireSpeechControls(SpeechRec);

    const setStatus = (text) => {
      if (els.voiceStatus) els.voiceStatus.textContent = text;
    };

    const startRecognition = (processLocally, isRetry) => {
      const currentRec = new SpeechRec();
      currentRec.lang = speechLang;
      currentRec.interimResults = true; // needed for the interim fallback below
      currentRec.continuous = false;
      currentRec.maxAlternatives = 3;
      const local = processLocally && "processLocally" in currentRec;
      if ("processLocally" in currentRec) currentRec.processLocally = local;
      speechWhereUsed = local ? "on-device" : "service";
      renderXray();

      const release = () => {
        if (voiceSession === session) voiceSession = null;
        setVoiceButtonState(false);
      };
      const session = createVoiceSession({
        rec: currentRec,
        parse: (text) => parseVoiceReport(text),
        onInterim: (text) => setStatus(`"${text}"`),
        onSubmit: (transcript) => {
          release();
          setStatus(`"${transcript}"`);
          tour.event("own-report");
          handleUserMessage(transcript, { fromVoice: true });
        },
        onNoSpeech: () => {
          release();
          setStatus(describeSpeechError("no-speech"));
        },
        onFail: (code) => {
          release();
          // The on-device pack can disappear between available() and start(): say so, then
          // retry once on the browser's speech service instead of failing silently.
          if (code === "language-not-supported" && local && !isRetry) {
            speechProcessing = { processLocally: false, where: "service", canInstall: false };
            renderSpeechProcessing();
            setStatus("On-device recognition isn't ready for this language. Using your browser's speech service.");
            startRecognition(false, true);
            return;
          }
          setStatus(describeSpeechError(code));
        },
      });
      voiceSession = session;
      // The session, not a "current recognizer" check, decides what counts: a final result
      // that arrives just after `end` must still be used (Chrome on Android).
      currentRec.onresult = (event) => session.handleResult(event);
      currentRec.onerror = (event) => session.handleError(event.error);
      currentRec.onend = () => session.handleEnd();

      setVoiceButtonState(true);
      if (!isRetry) setStatus("Listening…");
      try {
        currentRec.start();
      } catch {
        session.cancel();
        release();
        setStatus("Could not start microphone. Check browser permissions or type below.");
      }
    };

    const toggleVoice = () => {
      if (voiceSession) {
        // Finish with what was heard: stop() asks for a final result; abort() would discard it.
        voiceSession.userStop();
        if (voiceSession) setStatus("Finishing…");
        return;
      }
      startRecognition(Boolean(speechProcessing?.processLocally), false);
    };

    els.voiceBtn?.addEventListener("click", toggleVoice);
    els.miniVoiceBtn?.addEventListener("click", toggleVoice);
  }

  function setSettingsOpen(open) {
    if (!els.settingsDrawer) return;
    els.settingsDrawer.hidden = !open;
    els.settingsToggleBtn?.setAttribute("aria-expanded", String(open));
    els.aiPill?.setAttribute("aria-expanded", String(open));
    if (open) {
      // Focus the sheet itself so keyboard users land inside it without a ring on a control.
      els.settingsDrawer.focus({ preventScroll: true });
    }
  }

  function wireEvents() {
    wireTopbarMenu({ button: els.menuBtn, menu: els.topbarMenu });

    els.routeToggle?.addEventListener("click", () => {
      const route = document.getElementById("route-preview");
      if (!route) return;
      const open = route.hidden;
      route.hidden = !open;
      els.routeToggle.setAttribute("aria-expanded", String(open));
    });

    els.venuesToggleBtn?.addEventListener("click", () => {
      const open = els.venuesDrawer.hidden;
      els.venuesDrawer.hidden = !open;
      els.venuesToggleBtn.setAttribute("aria-expanded", String(open));
    });

    els.settingsToggleBtn?.addEventListener("click", () => setSettingsOpen(els.settingsDrawer.hidden));
    els.aiPill?.addEventListener("click", () => setSettingsOpen(els.settingsDrawer.hidden));
    els.settingsCloseBtn?.addEventListener("click", () => setSettingsOpen(false));
    els.settingsDrawer?.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      setSettingsOpen(false);
      els.aiPill?.focus();
    });

    els.chatForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      if (turnGate.busy) return; // keep the typed text until Blanc has answered
      const text = els.chatInput?.value?.trim() || "";
      if (!text) return;
      els.chatInput.value = "";
      tour.event("own-report");
      handleUserMessage(text);
    });

    els.resetChatBtn?.addEventListener("click", () => {
      tour.event("reset");
      cancelOngoingRun();
      pendingReport = null;
      lastOutbound = null;
      stopSpeaking();
      store.resetVenueStates();
      renderXray();
      els.chatStream?.replaceChildren();
      els.resetChatBtn.hidden = true;
      // A running AI turn becomes stale; the composer is free again at once.
      turnGate.reset();
      chatEpoch += 1;
      lastAiText = "";
      setComposerBusy(false);
      notifyReset();
      els.voiceStage?.classList.remove("compact");
      if (els.composerBar) delete els.composerBar.dataset.started;
      if (els.voiceStatus) {
        els.voiceStatus.textContent = IDLE_STATUS;
      }
      renderVenuesDrawer();
    });

    try {
      readAloudEnabled = readAloudPreference(window.localStorage);
    } catch {
      readAloudEnabled = true; // localStorage getter itself can throw when site data is blocked
    }
    renderReadAloudToggle();
    els.readAloudBtn?.addEventListener("click", () => {
      readAloudEnabled = !readAloudEnabled;
      if (!readAloudEnabled) stopSpeaking();
      try {
        saveReadAloudPreference(window.localStorage, readAloudEnabled);
      } catch {
        // preference stays for this page only
      }
      renderReadAloudToggle();
    });

    if (els.protocolSnippet) els.protocolSnippet.textContent = JOIN_SNIPPET;

    els.tourStartBtn?.addEventListener("click", () => {
      tour.event("start");
      els.tourActions?.querySelector("button")?.focus();
    });
    els.tourEndBtn?.addEventListener("click", () => {
      tour.event("end");
      els.chatInput?.focus();
    });

    els.protocolBtn?.addEventListener("click", () => els.protocolDialog?.showModal());
    els.protocolCloseBtn?.addEventListener("click", () => els.protocolDialog?.close());
    els.personaBtn?.addEventListener("click", () => els.personaDialog?.showModal());
    els.personaCloseBtn?.addEventListener("click", () => els.personaDialog?.close());
    els.copyProtocolBtn?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(JOIN_SNIPPET);
        if (els.copyProtocolStatus) els.copyProtocolStatus.textContent = "Copied to clipboard.";
      } catch {
        if (els.copyProtocolStatus) els.copyProtocolStatus.textContent = "Copy manually from above.";
      }
    });

    wireVoice();
  }

  const mount = () => {
    queryElements();
    xray = mountXrayPanel({
      panel: els.xrayPanel,
      toggleBtn: els.xrayToggleBtn,
      onNotesChange: (patch) => {
        store.updatePrivateVault(patch);
        renderXray();
      },
      onNotesClear: () => {
        store.clearPrivateVault();
        renderXray();
      },
    });
    renderXray();
    renderVenuesDrawer();
    renderQuickChips();
    wireEvents();
    // Deep link: /#ai opens the AI sheet (handy for demos and for sharing the setup step).
    if (location.hash === "#ai") setSettingsOpen(true);
    // /#tour opens the tour at its first step. Nothing is sent until the visitor presses the button.
    if (location.hash === "#tour") tour.event("start");
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }

  return page;
}

export const App = { page: initBlancPage() };
