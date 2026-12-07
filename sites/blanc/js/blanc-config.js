// Route venues, live ecosystem peers, and curated 1-click scenarios for Blanc Hub.

function deepFreeze(value) {
  if (!value || typeof value !== "object") return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child && typeof child === "object" && !Object.isFrozen(child)) {
      deepFreeze(child);
    }
  }
  return value;
}

export const VENUES = deepFreeze([
  {
    venueId: "alderfield_airport",
    venueName: "Alderfield Airport",
    shortLabel: "Alderfield Airport (ALD)",
    venueType: "airport",
    origin: "http://127.0.0.1:8081",
    pageUrl: "http://127.0.0.1:8081/",
    networkUrl: "http://127.0.0.1:8081/alderfield_vault",
    bridgeUrl: "http://127.0.0.1:8081/bridge/action-bridge.html",
    toolName: "alderfield_vault",
    accentColor: "#0f4c81",
    stopLabel: "Stop 1 • Security & Gates",
  },
  {
    venueId: "larkspur_air",
    venueName: "Larkspur Air",
    shortLabel: "Larkspur Air (LK-408)",
    venueType: "airline",
    origin: "http://[::1]:8082",
    pageUrl: "http://[::1]:8082/",
    networkUrl: "http://[::1]:8082/larkspur_vault",
    bridgeUrl: "http://[::1]:8082/bridge/action-bridge.html",
    toolName: "larkspur_vault",
    accentColor: "#7f1d1d",
    stopLabel: "Stop 2 • In-Flight Cabin",
  },
  {
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    shortLabel: "Windbell Grand Hotel",
    venueType: "hotel",
    origin: "http://127.0.0.1:8083",
    pageUrl: "http://127.0.0.1:8083/",
    networkUrl: "http://127.0.0.1:8083/windbell_vault",
    bridgeUrl: "http://127.0.0.1:8083/bridge/action-bridge.html",
    toolName: "windbell_vault",
    accentColor: "#14532d",
    stopLabel: "Stop 3 • Hotel & Shuttle",
  },
]);

export const ECOSYSTEM_PEERS = deepFreeze({
  flightRights: {
    name: "FlightRights Desk",
    origin: "https://flightrights-desk.bedir-ai.workers.dev",
    pageUrl: "https://flightrights-desk.bedir-ai.workers.dev/",
    networkUrl: "https://flightrights-desk.bedir-ai.workers.dev/flightrights_desk",
    toolName: "flightrights_desk",
    purpose:
      "Independent Open Agentic Web peer calculating air passenger & Montreal Convention baggage entitlements.",
  },
});

export const DEMO_SCENARIOS = deepFreeze([
  {
    id: "hero_backpack",
    chipLabel: "Gray canvas backpack",
    prompt: "I lost my gray canvas laptop backpack on December 2",
    title: "Scenario 1: Lost Gray Backpack (Hero Demo)",
    badge: "Found at Stop 3",
    summary:
      "Traces a gray canvas backpack across all 3 origins. Only Windbell Grand Hotel returns a blind match (WG-204). Answer hint for popup verification: \"green turtle\".",
    report: {
      category: "backpack",
      color: "gray",
      date: "2026-12-02",
      keywords: "canvas laptop",
    },
    samplePrivateVault: {
      fullName: "Rina Pratama",
      email: "rina.demo@example.com",
      phone: "+1-555-0194",
      idNumber: "P8841209",
      secretDetails: "Green turtle keychain clipped inside front zippered pocket",
    },
    selectedVenueIds: ["alderfield_airport", "larkspur_air", "windbell_grand"],
    verificationHint: "the answer is \"green turtle\".",
    hintFor: { venueId: "windbell_grand", candidateId: "WG-204" },
  },
  {
    id: "unfound_suitcase",
    chipLabel: "Red suitcase on flight",
    prompt: "I lost my red hardshell suitcase on my Larkspur Air flight on December 2",
    title: "Scenario 2: Missing Red Suitcase -> FlightRights Desk",
    badge: "Live Ecosystem Peer",
    summary:
      "Checks all 3 venues for a red hardshell suitcase from Flight LK-408. None match (Larkspur holds a blue trolley), triggering Montreal Convention handoff to live FlightRights Desk.",
    report: {
      category: "luggage",
      color: "red",
      date: "2026-12-02",
      keywords: "hardshell suitcase",
    },
    samplePrivateVault: {
      fullName: "Daniel Tan",
      email: "daniel.demo@example.com",
      phone: "+1-555-0148",
      idNumber: "P4492017",
      secretDetails: "Yellow ribbon tied on side handle",
    },
    selectedVenueIds: ["alderfield_airport", "larkspur_air", "windbell_grand"],
    verificationHint: "No venue matches -> escalates to live FlightRights Desk",
  },
  {
    id: "impostor_lockout",
    chipLabel: "Black airport earbuds",
    prompt: "I left my black wireless earbuds near the airport gate on December 2",
    title: "Scenario 3: Airport Earbuds (AF-102) & Impostor Lockout",
    badge: "Anti-Fraud Test",
    summary:
      "Matches black wireless earbuds at Alderfield Airport (AF-102). Try 3 wrong guesses in the popup to witness deterministic 3-attempt lockout — or answer \"MKP\" to verify.",
    report: {
      category: "electronics",
      color: "black",
      date: "2026-12-02",
      keywords: "wireless earbuds",
    },
    samplePrivateVault: {
      fullName: "Maya Patel",
      email: "maya.demo@example.com",
      phone: "+1-555-0126",
      idNumber: "P7723104",
      secretDetails: "Monogram MKP engraved on charging case lid",
    },
    selectedVenueIds: ["alderfield_airport", "larkspur_air", "windbell_grand"],
    verificationHint: "the answer is \"MKP\". Three wrong answers lock the claim.",
    hintFor: { venueId: "alderfield_airport", candidateId: "AF-102" },
  },
]);

/**
 * Judge-facing demo hint for one match card. Each scenario's answer belongs to exactly one
 * candidate, so the hint is shown only on that card (venue and candidate must both match).
 */
export function demoHintFor(scenario, venueId, candidateId) {
  const target = scenario?.hintFor;
  if (!target || typeof scenario.verificationHint !== "string") return "";
  return target.venueId === venueId && target.candidateId === candidateId ? scenario.verificationHint : "";
}
