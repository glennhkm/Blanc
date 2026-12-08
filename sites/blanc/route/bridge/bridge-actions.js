// Blanc's route check, shared through this bridge with the three route venues only.
// A venue's assistant calls it after the visitor approves a card on the venue's page.
import { searchRoute, SEARCH_ROUTE_SCHEMA, ROUTE_CALLER_ORIGINS } from "../../js/route-search.js";

export function registerActions(actions) {
  actions.register({
    name: "search_route",
    description:
      "Blind-search the other lost-and-found desks on this traveler's route (airport, airline, hotel) by category, color, date and non-personal keywords. Never searches the calling venue. Returns one line per venue: matched, no match, or unreachable. Changes nothing.",
    effect: "read",
    availability: "bridge",
    callerOrigins: [...ROUTE_CALLER_ORIGINS],
    inputSchema: SEARCH_ROUTE_SCHEMA,
    execute: (args, ctx) => searchRoute(args, { callerOrigin: ctx?.callerOrigin }),
  });
}
