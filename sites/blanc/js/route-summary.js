// The label on the hero's route button, computed from the venues so it stays true as venues join
// and still tells the traveler what is happening while the list is closed.

const BUSY = new Set(["checking", "awaiting_consent"]);
const FOUND = new Set(["matched", "verified"]);

const places = (n) => `${n} ${n === 1 ? "place" : "places"}`;

/**
 * @param {ReadonlyArray<{ status?: string }>} venues
 * @returns {{ label: string, tone: "idle" | "busy" | "found" }}
 */
export function routeSummary(venues) {
  const list = Array.isArray(venues) ? venues : [];
  if (list.length === 0) return { label: "No places yet", tone: "idle" };
  const found = list.filter((v) => FOUND.has(v?.status)).length;
  if (found > 0) return { label: `Found at ${places(found)}`, tone: "found" };
  if (list.some((v) => BUSY.has(v?.status))) return { label: `Checking ${places(list.length)}`, tone: "busy" };
  return { label: `Checks ${places(list.length)}`, tone: "idle" };
}
