import { VENUE_CONFIG } from "../venue-config.js";
import { registerVenueBridgeActions } from "../kit/venue-actions.js";
import { createClaimWindow } from "../kit/venue-claim-window.js";

export function registerActions(actions) {
  registerVenueBridgeActions(actions, VENUE_CONFIG, createClaimWindow(VENUE_CONFIG));
}

