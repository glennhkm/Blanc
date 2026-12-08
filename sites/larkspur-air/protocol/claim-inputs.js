// Claim form checks shared by the venue server (shared/server/vault) and the staff console.
// Pure: no item lookup. The server re-runs these before any vault work.

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * @returns {{ ok: true, candidateId: string, name: string, contact: string, answer: string }
 *   | { ok: false, field: string, reason: string }}
 */
export function checkClaimInputs(rawInput) {
  const input = isPlainObject(rawInput) ? rawInput : {};
  const candidateId = typeof input.candidateId === "string" ? input.candidateId.trim().toUpperCase() : "";
  if (candidateId.length < 3 || candidateId.length > 32) {
    return { ok: false, field: "candidateId", reason: "Choose the item to claim (its candidate ID)." };
  }
  const name = typeof input.claimantName === "string" ? input.claimantName.trim() : "";
  if (name.length < 2 || name.length > 80) {
    return { ok: false, field: "claimantName", reason: "Please enter your full name (at least 2 characters)." };
  }
  const contact = typeof input.claimantContact === "string" ? input.claimantContact.trim() : "";
  if (contact.length < 5 || contact.length > 120) {
    return {
      ok: false,
      field: "claimantContact",
      reason: "Please enter a valid email address or phone number for pickup notification.",
    };
  }
  const answer = typeof input.secretAnswer === "string" ? input.secretAnswer.trim() : "";
  if (!answer) {
    return { ok: false, field: "secretAnswer", reason: "Please answer the secret verification question." };
  }
  return { ok: true, candidateId, name, contact, answer };
}
