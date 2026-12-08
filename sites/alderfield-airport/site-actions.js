// Website actions for this venue's assistant (loaded by the runtime from agent-manifest.json).
// They call this venue's own vault API; staff actions need the console's session cookie.
import { VENUE_CONFIG } from "./venue-config.js";
import { createVenueApi } from "./kit/venue-api.js";
import { registerVenueSiteActions } from "./kit/venue-actions.js";

const api = createVenueApi({ base: new URL("./", import.meta.url), venueName: VENUE_CONFIG.venueName });

export function registerActions(actions) {
  registerVenueSiteActions(actions, { api });
}
