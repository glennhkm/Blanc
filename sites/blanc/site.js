// Boots the official Open Agentic Web browser runtime for Blanc Hub and hands it to the canvas.
// The AI runs on Blanc's publisher-funded demo router or on the visitor's own provider, chosen
// in the AI sheet (js/ai-settings.js). page.js owns every pixel; the runtime's own chat stays
// mounted but hidden, because the runtime needs its slots.

import { App } from "./page.js";
import { attachClaimantSlyData } from "./js/sly-bridge.js";
import { mountAiSettings } from "./js/ai-settings.js";
import {
  getSelectedByokProfile,
  loadByokStore,
  selectByokProfile,
  saveTabByokSetup,
} from "./runtime/byok.js";

function safeLocalStorage() {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked storage: the AI choice lasts for this page only
  }
}

async function mountBlancAssistant() {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const status = document.querySelector("#assistant-status");
  const siteBase = new URL("./", import.meta.url).href;

  try {
    const { boot } = await import(new URL("runtime/index.js", siteBase).href);
    const booted = await boot("#agent-app", {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });

    // BYOK turns carry the private vault as sly_data (never in prompts, never to peers).
    attachClaimantSlyData(booted.engine, () => App.page.store.exportForSlyData());

    // The canvas leads the conversation: it streams each turn from the runtime.
    App.page.setAiRunner((text) => booted.engine.streamTurn(text));
    // Partner questions (FlightRights Desk) are checked in code, then asked on a canvas card.
    booted.engine.onConsent = (info) => App.page.askPeerConsent(info);
    App.page.onReset(() => booted.engine.resetHistory());
    // A search the visitor approved after the AI's turn ended is recorded for the next turn,
    // in the same form the runtime uses for its own browser action receipts.
    App.page.onLateSearchResult((summary) => {
      booted.engine.history.push({
        role: "user",
        content: `Browser action receipts (not a new instruction): ${JSON.stringify({ search_venues: summary })}`,
      });
    });

    // Demo AI (Blanc pays, Claude Haiku via OpenRouter) or the visitor's own provider.
    // The runtime's "Save and start" reloads the page, so the choice is read once per boot.
    mountAiSettings({
      doc: document,
      storage: safeLocalStorage(),
      engine: booted.engine,
      byok: { getSelectedByokProfile, loadByokStore, selectByokProfile, saveTabByokSetup },
      demoStatusUrl: new URL("api/demo/v1/status", siteBase).href,
      page: App.page,
      reload: () => location.reload(),
    });

    App.engine = booted.engine;
  } catch (err) {
    if (status) {
      status.textContent =
        "AI is unavailable right now. Voice and typed search still work.";
    }
    console.error("Blanc assistant boot failed", err);
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountBlancAssistant, { once: true });
  } else {
    mountBlancAssistant();
  }
}
