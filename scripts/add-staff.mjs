// Creates a real staff account for one venue vault. The password is read from stdin (typed by the
// site owner, never echoed, never printed). Prints one INSERT for D1, or writes the local dev vault.
//
//   node scripts/add-staff.mjs --venue larkspur --email dimas@larkspur.example --name "Dimas"
//   node scripts/add-staff.mjs --venue larkspur --email dimas@larkspur.example --name "Dimas" --local
//
// Then, for production, run the printed command yourself:
//   npx wrangler d1 execute larkspur-vault --remote --command "<the INSERT>"

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { hashPassword, PBKDF2_ITERATIONS } from "../shared/server/vault/auth.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const VENUES = { alderfield: "alderfield-vault", larkspur: "larkspur-vault", windbell: "windbell-vault" };

function sqlText(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

export async function buildStaffInsert({ email, name, password, iterations = PBKDF2_ITERATIONS, now = Date.now() }) {
  const id = `staff-${Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("")}`;
  const hash = await hashPassword(password, { iterations });
  const sql = `INSERT INTO staff (id, email, display_name, password_hash, is_demo, created_at) VALUES (${sqlText(id)}, ${sqlText(email)}, ${sqlText(name)}, ${sqlText(hash)}, 0, ${now});`;
  return { id, sql, hash };
}

function parseArgs(argv) {
  const out = { local: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--local") out.local = true;
    else if (["--venue", "--email", "--name"].includes(flag)) out[flag.slice(2)] = argv[++i];
    else throw new Error(`Unknown argument: ${flag}`);
  }
  if (!Object.hasOwn(VENUES, out.venue || "")) throw new Error(`--venue must be one of ${Object.keys(VENUES).join(", ")}.`);
  out.email = String(out.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email) || out.email.length > 120) throw new Error("--email must be an email address.");
  out.name = String(out.name || "").trim();
  if (out.name.length < 1 || out.name.length > 60) throw new Error("--name must be 1 to 60 characters.");
  return out;
}

/** Reads one line from stdin. On a terminal, typing is not echoed. */
async function readPassword() {
  const stdin = process.stdin;
  if (stdin.isTTY) process.stderr.write("Password (not shown): ");
  if (stdin.isTTY) stdin.setRawMode(true);
  return new Promise((resolve) => {
    let buf = "";
    stdin.setEncoding("utf8");
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\n" || ch === "\r" || ch === "\u0004") return finish();
        if (ch === "\u0003") process.exit(130);
        if (ch === "\u007f") buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    const finish = () => {
      stdin.off("data", onData);
      stdin.off("end", finish);
      if (stdin.isTTY) {
        stdin.setRawMode(false);
        process.stderr.write("\n");
      }
      stdin.pause();
      resolve(buf);
    };
    stdin.on("data", onData);
    stdin.on("end", finish);
  });
}

async function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exitCode = 1;
    return;
  }
  const password = await readPassword();
  if (password.length < 12) {
    console.error("ERROR: use a password of at least 12 characters.");
    process.exitCode = 1;
    return;
  }
  const { sql, id } = await buildStaffInsert({ email: args.email, name: args.name, password });
  if (args.local) {
    const { ensureVault } = await import("../shared/server/vault/schema.mjs");
    const { createSqliteDb } = await import("../shared/server/vault/db.mjs");
    const { SEED } = await import(pathToFileURL(path.join(ROOT, "db", "seed", `${args.venue}.mjs`)).href);
    await mkdir(path.join(ROOT, ".data"), { recursive: true });
    const db = createSqliteDb(new DatabaseSync(path.join(ROOT, ".data", `${args.venue}.sqlite`)));
    await ensureVault(db, { seed: SEED });
    await db.exec(sql);
    console.log(`Added ${id} (${args.email}) to .data/${args.venue}.sqlite.`);
    return;
  }
  console.log("Run this yourself to add the account to the deployed vault:\n");
  console.log(`npx wrangler d1 execute ${VENUES[args.venue]} --remote --command "${sql.replace(/"/g, '\\"')}"`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
