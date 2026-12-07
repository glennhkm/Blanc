// turn-gate.js: one conversation turn at a time. A chip or message sent while Blanc is
// still answering is ignored, so the AI is never called twice for one visitor action.
// It also allows one venue search per visitor message, and only inside a live turn: a model
// that calls search_venues again in the same turn, or a turn left over from before "New",
// is refused in code. reset() ("New") makes the running turn stale and frees the composer.
export function createTurnGate() {
  let busy = false;
  let searched = false;
  let epoch = 0;
  return {
    tryStart() {
      if (busy) return false;
      busy = true;
      searched = false;
      epoch += 1;
      return true;
    },
    /** Ends the turn; with an epoch, only if that turn is still the current one. */
    end(turnEpoch) {
      if (turnEpoch !== undefined && turnEpoch !== epoch) return;
      busy = false;
    },
    reset() {
      epoch += 1;
      busy = false;
      searched = false;
    },
    isCurrent(turnEpoch) {
      return turnEpoch === epoch;
    },
    claimSearch() {
      if (!busy || searched) return false;
      searched = true;
      return true;
    },
    get busy() {
      return busy;
    },
    get epoch() {
      return epoch;
    },
  };
}
