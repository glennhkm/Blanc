// Carries Blanc's private vault into BYOK mode as real sly_data, without patching the runtime.
//
// Verified against runtime/ (engine.js, runner.js, kernel.js):
//  - ctx.slyData is never placed into an LLM prompt (only coded tools, peer calls and the
//    REST bearer token read it);
//  - a peer call forwards only keys listed in the calling agent's allow.to_downstream.sly_data
//    (no Blanc agent has an allow block, so peers receive {} and nothing they return is
//    kept), and the trace runs redactSlyData on top;
//  - only keys in the front-man's allow.to_upstream are shown back as "private" notes, so the
//    claimant vault never appears in the chat.
// streamTurn() calls this.runTurn(), so wrapping runTurn on the instance covers both paths.

export const CLAIMANT_SLY_KEY = "blanc_claimant";
const WRAPPED = Symbol.for("blanc.slyBridge.wrapped");

/**
 * @param {{ runTurn: Function }} engine booted runtime engine instance
 * @param {() => Readonly<Record<string, string>>} readVault returns a frozen vault copy
 * @returns {boolean} true when the wrapper was attached
 */
export function attachClaimantSlyData(engine, readVault) {
  if (!engine || typeof engine.runTurn !== "function" || engine.runTurn[WRAPPED]) return false;
  const original = engine.runTurn.bind(engine);

  const wrapped = (userText, options = {}) => {
    const opts = options && typeof options === "object" ? options : {};
    const slyData = { ...(opts.slyData || {}) };
    let vault = null;
    try {
      vault = readVault();
    } catch {
      vault = null; // a broken reader must never break the visitor's turn
    }
    if (vault && typeof vault === "object" && Object.keys(vault).length > 0) {
      slyData[CLAIMANT_SLY_KEY] = vault;
    }
    return original(userText, { ...opts, slyData });
  };
  wrapped[WRAPPED] = true;
  engine.runTurn = wrapped;
  return true;
}
