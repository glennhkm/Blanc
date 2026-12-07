import { VENUE_CONFIG } from "./venue-config.js";
import { initVenuePage } from "./kit/venue-page.js";

export const App = {
  page: initVenuePage(VENUE_CONFIG),
};

