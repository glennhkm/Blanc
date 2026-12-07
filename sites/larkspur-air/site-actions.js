import { App } from "./page.js";
import { registerVenueSiteActions } from "./kit/venue-actions.js";

export function registerActions(actions) {
  registerVenueSiteActions(actions, App.page);
}

