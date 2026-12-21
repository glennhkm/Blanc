// The guided tour: a small bar above the composer that says what to do next. It holds no result of
// its own. The page reports what really happened (consent shown, a venue matched, a receipt came
// back) and the tour moves only on those events, so it can never show a step that did not occur.

/** The sample the tour uses. The item and its answer live in the hotel's own vault. */
export const TOUR = Object.freeze({
  scenarioId: "hero_backpack",
  venueId: "windbell_grand",
  candidateId: "WG-204",
  answer: "green turtle",
});

export const TOUR_STEPS = 4;

const isTourItem = (e) => e.venueId === TOUR.venueId && e.candidateId === TOUR.candidateId;

// phase → { event type: next phase }. An event that is not listed changes nothing.
const NEXT = {
  off: { start: "report" },
  report: { sent: "asking" },
  asking: { consent: "consent", "turn-ended": "no-search" },
  "no-search": { sent: "asking", consent: "consent" },
  consent: { allowed: "searching", declined: "declined" },
  declined: { sent: "asking" },
  searching: { matched: "claim", "search-ended": "no-match" },
  "no-match": { sent: "asking" },
  claim: { "claim-open": "window" },
  window: { receipt: "receipt", "claim-failed": "refused" },
  refused: { "claim-open": "window" },
  receipt: {},
};
const STOPS = new Set(["end", "reset", "own-report"]);

export function nextPhase(phase, event = {}) {
  if (phase !== "off" && STOPS.has(event.type)) return "off";
  if (event.type === "matched" && !isTourItem(event)) return phase;
  return NEXT[phase]?.[event.type] || phase;
}

const SEND_QUICK = Object.freeze({ id: "send-quick", label: "Search again" });
const VIEWS = {
  report: {
    step: 1,
    text: "Say you left a gray backpack at a hotel. Send this sample report. The search is real.",
    actions: [{ id: "send", label: "Send the report" }],
  },
  asking: { step: 1, text: "Blanc is reading the report.", actions: [] },
  "no-search": {
    step: 1,
    text: "The AI replied without searching. You can run the same search without it.",
    actions: [{ id: "send-quick", label: "Search without AI" }],
  },
  consent: {
    step: 2,
    text: "No venue has been asked yet. The card shows the exact words each place will see. Choose Ask.",
    actions: [{ id: "show", label: "Show me" }],
  },
  declined: { step: 2, text: "You cancelled, so no venue was contacted.", actions: [SEND_QUICK] },
  searching: { step: 2, text: "Three separate websites are checking their own records.", actions: [] },
  "no-match": { step: 2, text: "The hotel holds this backpack, but it was not asked or did not answer.", actions: [SEND_QUICK] },
  claim: {
    step: 3,
    text: `The hotel may have it. Prove it in the hotel's own window: answer "${TOUR.answer}" with any made-up name and contact.`,
    actions: [{ id: "show", label: "Show me" }],
  },
  window: {
    step: 3,
    text: `Answer "${TOUR.answer}" in the hotel's window. Blanc never sees what you type there.`,
    actions: [],
  },
  refused: {
    step: 3,
    text: `The claim did not go through. Three wrong answers lock it. The right one is "${TOUR.answer}".`,
    actions: [{ id: "show", label: "Try again" }],
  },
  receipt: {
    step: 4,
    text: "Done. The hotel sent back a claim code and a digest, not your name or answer. See what left your browser, or visit the hotel's side.",
    actions: [
      { id: "privacy", label: "Privacy" },
      { id: "staff", label: "Staff view" },
    ],
  },
};

/** @returns {{ step: number, text: string, actions: { id: string, label: string }[] } | null} null while off */
export function tourView(phase) {
  return VIEWS[phase] || null;
}

/** Keeps the phase and calls render(phase) only when it changes. */
export function createTour({ render = () => {} } = {}) {
  let phase = "off";
  return {
    get phase() {
      return phase;
    },
    get active() {
      return phase !== "off";
    },
    event(type, detail = {}) {
      const next = nextPhase(phase, { ...detail, type });
      if (next === phase) return;
      phase = next;
      render(phase);
    },
  };
}
