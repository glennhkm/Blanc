// route-venues.js: the demo route a traveler's lost-item report covers, as the venues see it.
// Origins are the local profile; scripts/package-dist.mjs rewrites them for production.

const freeze = (list) => Object.freeze(list.map((v) => Object.freeze({ ...v })));

/** Blanc's origin: the only peer a venue asks to check the rest of the route. */
export const BLANC_ORIGIN = "http://localhost:8080";

export const ROUTE_VENUES = freeze([
  { venueId: "alderfield_airport", venueName: "Alderfield Airport", origin: "http://127.0.0.1:8081" },
  { venueId: "larkspur_air", venueName: "Larkspur Air", origin: "http://[::1]:8082" },
  { venueId: "windbell_grand", venueName: "Windbell Grand Hotel", origin: "http://127.0.0.1:8083" },
]);
