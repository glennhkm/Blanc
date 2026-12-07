import { App } from "./page.js";
import { VENUE_CONFIG } from "./venue-config.js";
import { mountVenueAssistant } from "./kit/venue-mount.js";

if (typeof window !== "undefined") {
  await mountVenueAssistant(App.page, VENUE_CONFIG, import.meta.url);
}

