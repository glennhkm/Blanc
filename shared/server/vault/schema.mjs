// The venue vault schema, created by the worker on first use (no manual migration step).
// ensureVault is idempotent: tables use IF NOT EXISTS, the seed runs once (meta.seed_version;
// a newer SEED_VERSION only refreshes the sample questions and fills in missing sample photos),
// and the visitor salt is generated once. Within one isolate it runs once per db object.

export const SCHEMA_VERSION = 1;
// Raise this when a sample item's question, answer or photo changes: existing vaults then take the new one.
export const SEED_VERSION = 3;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL,
  width INTEGER NOT NULL DEFAULT 0, height INTEGER NOT NULL DEFAULT 0,
  is_seed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
  candidate_id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', category TEXT NOT NULL, colors TEXT NOT NULL, keywords TEXT NOT NULL,
  found_date TEXT NOT NULL, venue_desk TEXT NOT NULL, challenge_prompt TEXT NOT NULL,
  secret_groups TEXT NOT NULL, internal_description TEXT NOT NULL DEFAULT '', staff_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'stored', photo_id TEXT, created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL, is_seed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS items_status_category ON items(status, category);
CREATE INDEX IF NOT EXISTS items_found_date ON items(found_date);
CREATE TABLE IF NOT EXISTS claim_attempts (
  candidate_id TEXT NOT NULL, visitor_key TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  locked INTEGER NOT NULL DEFAULT 0, last_attempt_at INTEGER NOT NULL,
  PRIMARY KEY (candidate_id, visitor_key)
);
CREATE TABLE IF NOT EXISTS claims (
  claim_code TEXT PRIMARY KEY, candidate_id TEXT NOT NULL, receipt_hash TEXT NOT NULL, issued_at TEXT NOT NULL,
  claimant_name TEXT NOT NULL, claimant_contact TEXT NOT NULL, caller_origin TEXT NOT NULL,
  handed_over_at TEXT, handed_over_by TEXT, is_seed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS claims_candidate ON claims(candidate_id);
CREATE INDEX IF NOT EXISTS claims_issued_at ON claims(issued_at);
CREATE TABLE IF NOT EXISTS staff (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
  password_hash TEXT, is_demo INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL,
  staff_id TEXT, candidate_id TEXT, detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS events_at ON events(at);
CREATE INDEX IF NOT EXISTS events_kind_at ON events(kind, at);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL, window_start INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
)
`;

const ready = new WeakSet();

function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

const seedPhotoId = (item) => `seed-${item.candidateId}`;

function photoInsert(item, bytes, at) {
  return {
    sql: "INSERT OR IGNORE INTO photos (id, mime, bytes, width, height, is_seed, created_at) VALUES (?, 'image/webp', ?, ?, ?, 1, ?)",
    params: [seedPhotoId(item), bytes, item.photoWidth || 0, item.photoHeight || 0, at],
  };
}

function seedStatements(seed, photos, now) {
  const statements = [];
  const at = now;
  for (const item of seed.items || []) {
    const bytes = item.photo && photos ? photos.get(item.photo) : null;
    const photoId = bytes ? seedPhotoId(item) : null;
    if (bytes) statements.push(photoInsert(item, bytes, at));
    statements.push({
      sql: `INSERT OR IGNORE INTO items (candidate_id, title, category, colors, keywords, found_date, venue_desk, challenge_prompt,
              secret_groups, internal_description, staff_notes, status, photo_id, created_at, created_by, is_seed)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'stored', ?, ?, 'seed', 1)`,
      params: [
        item.candidateId, item.title || "", item.category, JSON.stringify(item.colors || []), JSON.stringify(item.keywords || []),
        item.foundDate, item.venueDesk, item.challengePrompt, JSON.stringify(item.secretTokenGroups || []),
        item.internalDescription || "", item.staffNotes || "", photoId, at,
      ],
    });
  }
  for (const claim of seed.claims || []) {
    statements.push({
      sql: `INSERT OR IGNORE INTO claims (claim_code, candidate_id, receipt_hash, issued_at, claimant_name, claimant_contact,
              caller_origin, handed_over_at, handed_over_by, is_seed, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'seed', ?, ?, 1, ?)`,
      params: [
        claim.claimCode, claim.candidateId, claim.receiptHash || "seed", claim.issuedAt,
        claim.claimantName, claim.claimantContact, claim.handedOverAt || null,
        claim.handedOverAt ? seed.demoStaff?.id || "demo" : null, at,
      ],
    });
  }
  if (seed.demoStaff) {
    statements.push({
      sql: "INSERT OR IGNORE INTO staff (id, email, display_name, password_hash, is_demo, created_at) VALUES (?, ?, ?, NULL, 1, ?)",
      params: [seed.demoStaff.id, seed.demoStaff.email, seed.demoStaff.displayName, at],
    });
  }
  statements.push({ sql: "INSERT OR REPLACE INTO meta (key, value) VALUES ('seed_version', ?)", params: [String(SEED_VERSION)] });
  return statements;
}

/**
 * Brings the sample items' questions up to date and gives a photo to those without one. Titles, notes, photos
 * staff chose, claims and staff items stay untouched.
 */
function seedUpgradeStatements(seed, photos, at, withoutPhoto) {
  const statements = (seed.items || []).map((item) => ({
    sql: "UPDATE items SET challenge_prompt = ?, secret_groups = ?, internal_description = ? WHERE candidate_id = ? AND is_seed = 1",
    params: [item.challengePrompt, JSON.stringify(item.secretTokenGroups || []), item.internalDescription || "", item.candidateId],
  }));
  for (const item of seed.items || []) {
    const bytes = item.photo && photos ? photos.get(item.photo) : null;
    if (!bytes || !withoutPhoto.has(item.candidateId)) continue;
    statements.push(photoInsert(item, bytes, at), {
      sql: "UPDATE items SET photo_id = ? WHERE candidate_id = ? AND is_seed = 1 AND photo_id IS NULL",
      params: [seedPhotoId(item), item.candidateId],
    });
  }
  statements.push({ sql: "UPDATE meta SET value = ? WHERE key = 'seed_version'", params: [String(SEED_VERSION)] });
  return statements;
}

/**
 * What a demo reset runs so the sample items look as shipped: their title, staff notes and picture. A photo uploaded
 * onto a sample item is deleted. Without the picture's bytes the item keeps the stored one, or has none.
 */
export function seedRestoreStatements(seed, photos, at) {
  const statements = [
    { sql: "DELETE FROM photos WHERE is_seed = 0 AND id IN (SELECT photo_id FROM items WHERE is_seed = 1)", params: [] },
  ];
  for (const item of seed?.items || []) {
    const bytes = item.photo && photos ? photos.get(item.photo) : null;
    if (bytes) statements.push(photoInsert(item, bytes, at));
    statements.push({
      sql: `UPDATE items SET title = ?, staff_notes = ?, photo_id = (SELECT id FROM photos WHERE id = ?)
            WHERE candidate_id = ? AND is_seed = 1`,
      params: [item.title || "", item.staffNotes || "", seedPhotoId(item), item.candidateId],
    });
  }
  return statements;
}

/**
 * @param {{ all, first, run, batch, exec }} db
 * @param {{ seed: object, photos?: Map<string, Uint8Array>, now?: () => number }} options
 */
export async function ensureVault(db, { seed, photos, now = Date.now } = {}) {
  if (ready.has(db)) return;
  await db.exec(SCHEMA_SQL);
  const at = now();
  await db.batch([
    { sql: "INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', ?)", params: [String(SCHEMA_VERSION)] },
    { sql: "INSERT OR IGNORE INTO meta (key, value) VALUES ('visitor_salt', ?)", params: [randomHex(32)] },
    { sql: "INSERT OR IGNORE INTO meta (key, value) VALUES ('last_reset_at', ?)", params: [String(at)] },
  ]);
  const seeded = await db.first("SELECT value FROM meta WHERE key = 'seed_version'");
  if (!seeded && seed) await db.batch(seedStatements(seed, photos, at));
  else if (seeded && seed && Number(seeded.value) < SEED_VERSION) {
    const rows = await db.all("SELECT candidate_id FROM items WHERE is_seed = 1 AND photo_id IS NULL");
    await db.batch(seedUpgradeStatements(seed, photos, at, new Set(rows.map((r) => r.candidate_id))));
  }
  ready.add(db);
}

/** Read one meta value (string) or null. */
export async function readMeta(db, key) {
  const row = await db.first("SELECT value FROM meta WHERE key = ?", key);
  return row ? row.value : null;
}
