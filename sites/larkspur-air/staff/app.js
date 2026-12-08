// Staff console entry: this venue's config, its own vault API, and the shared console app.
// The runtime is imported only when the Route check view first opens (kit/venue-mount.js).
import { VENUE_CONFIG } from "../venue-config.js";
import { createVenueApi } from "../kit/venue-api.js";
import { startConsole } from "../kit/console-app.js";
import { mountVenueAssistant } from "../kit/venue-mount.js";

const siteBase = new URL("../", import.meta.url).href;

startConsole({
  api: createVenueApi({ base: siteBase, venueName: VENUE_CONFIG.venueName }),
  venueConfig: VENUE_CONFIG,
  siteBase,
  mountAssistant: mountVenueAssistant,
});
