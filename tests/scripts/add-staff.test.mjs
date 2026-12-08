import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { buildStaffInsert } from "../../scripts/add-staff.mjs";
import { verifyPassword } from "../../shared/server/vault/auth.mjs";

const SCRIPT = path.resolve(import.meta.dirname, "../../scripts/add-staff.mjs");

function run(args, input) {
  return new Promise((resolve) => {
    const child = execFile(process.execPath, [SCRIPT, ...args], (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
    child.stdin.end(input);
  });
}

test("add-staff prints SQL with a pbkdf2-sha256 hash and never the password", async () => {
  const res = await run(["--venue", "larkspur", "--email", "dimas@larkspur.example", "--name", "Dimas O'Neil"], "a long enough passphrase\n");
  assert.equal(res.code, 0, res.stderr);
  assert.ok(!res.stdout.includes("a long enough passphrase"));
  assert.ok(!res.stderr.includes("a long enough passphrase"));
  assert.match(res.stdout, /INSERT INTO staff \(id, email, display_name, password_hash, is_demo, created_at\) VALUES \('staff-[0-9a-f]{8}', 'dimas@larkspur\.example', 'Dimas O''Neil', 'pbkdf2-sha256\$\d+\$/);
  assert.match(res.stdout, /npx wrangler d1 execute larkspur-vault --remote/);
});

test("add-staff refuses a short password, a bad email and an unknown venue", async () => {
  assert.notEqual((await run(["--venue", "larkspur", "--email", "d@l.example", "--name", "D"], "short\n")).code, 0);
  assert.notEqual((await run(["--venue", "larkspur", "--email", "not-an-email", "--name", "D"], "a long enough passphrase\n")).code, 0);
  assert.notEqual((await run(["--venue", "gotham", "--email", "d@l.example", "--name", "D"], "a long enough passphrase\n")).code, 0);
});

test("buildStaffInsert hashes a password that verifies", async () => {
  const { sql, hash } = await buildStaffInsert({ email: "a@b.example", name: "A", password: "a long enough passphrase", iterations: 1000, now: 1 });
  assert.ok(sql.includes(hash));
  assert.equal(await verifyPassword("a long enough passphrase", hash), true);
});
