// Writes sites/blanc/join/venue-protocol-v1.json from shared/protocol/venue-protocol.js.
// Runs as part of `npm run sync:all`; tests/blanc/join-page.test.mjs fails if the two drift.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { protocolDocument } from "../shared/protocol/venue-protocol.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "sites/blanc/join/venue-protocol-v1.json");

await writeFile(OUT, `${JSON.stringify(protocolDocument(), null, 2)}\n`);
console.log(`Wrote ${path.relative(ROOT, OUT)}`);
