// Browser client for a venue's own vault API (/api/public, /api/staff, /api/auth).
// Used by the bridge actions, the claim window, the site actions and the staff console.
// Every method resolves; none throws. A network failure or a non-JSON reply becomes
// { ok: false, reason: "<venue> could not be reached right now." }.

/**
 * @param {{ base: string | URL, fetchImpl?: typeof fetch, venueName?: string }} options
 *   base: the venue site's root URL (the folder that holds agent-manifest.json).
 */
export function createVenueApi({ base, fetchImpl = globalThis.fetch?.bind(globalThis), venueName = "This venue" } = {}) {
  const root = new URL("./", base);
  const unreachable = () => ({ ok: false, reason: `${venueName} could not be reached right now.` });

  async function call(path, { method = "GET", body, query } = {}) {
    const url = new URL(path.replace(/^\//, ""), root);
    if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    const init = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetchImpl(url.href, init);
    } catch {
      return unreachable();
    }
    let data;
    try {
      data = await res.json();
    } catch {
      return unreachable();
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return unreachable();
    if (!res.ok && data.ok !== false) return { ok: false, reason: unreachable().reason, status: res.status };
    if (!res.ok) Object.defineProperty(data, "status", { value: res.status, enumerable: false });
    return data;
  }

  return {
    call,
    getPublicInfo: () => call("/api/public/info"),
    search: (query) => call("/api/public/search", { method: "POST", body: query ?? null }),
    getBlindCandidate: (candidateId) => call("/api/public/candidate", { query: { id: String(candidateId ?? "") } }),
    /** Public claim from the claim window. input: { candidateId, secretAnswer, claimantName, claimantContact, callerOrigin } */
    claim: (input) => call("/api/public/claim", { method: "POST", body: input ?? {} }),
    /** Desk-assisted claim by staff with a session (spec §7.8). */
    deskClaim: (input) => call("/api/staff/claims", { method: "POST", body: input ?? {} }),

    // Session
    me: () => call("/api/auth/me"),
    signInDemo: () => call("/api/auth/demo", { method: "POST" }),
    signIn: ({ email, password } = {}) => call("/api/auth/login", { method: "POST", body: { email, password } }),
    signOut: () => call("/api/auth/logout", { method: "POST" }),

    // Staff console
    overview: () => call("/api/staff/overview"),
    /** query: { q, category, color, status, from, to, limit, offset } — empty values are dropped. */
    items: (query = {}) => call("/api/staff/items", { query }),
    item: (id) => call(`/api/staff/items/${encodeURIComponent(String(id ?? ""))}`),
    reveal: (id) => call(`/api/staff/items/${encodeURIComponent(String(id ?? ""))}/reveal`, { method: "POST" }),
    unlock: (id) => call(`/api/staff/items/${encodeURIComponent(String(id ?? ""))}/unlock`, { method: "POST" }),
    handover: (id, claimCode) =>
      call(`/api/staff/items/${encodeURIComponent(String(id ?? ""))}/handover`, { method: "POST", body: { claimCode } }),
    /** edit: { title?, staffNotes?, photo?: { mime, base64, width, height }, removePhoto?: true } — left-out fields stay. */
    editItem: (id, edit) => call(`/api/staff/items/${encodeURIComponent(String(id ?? ""))}/edit`, { method: "POST", body: edit ?? {} }),
    createItem: (input) => call("/api/staff/items", { method: "POST", body: input ?? {} }),
    claims: () => call("/api/staff/claims"),
    resetDemo: () => call("/api/staff/demo/reset", { method: "POST" }),
  };
}
