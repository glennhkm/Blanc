// Measures the claim check: scripted impostors and scripted owners against every seeded item of all three
// venue vaults, through the same HTTP API, database schema and seeds the live venues run.
//
//   node scripts/measure-claims.mjs          run and print
//   node scripts/measure-claims.mjs --write  run and update sites/blanc/proof/results.json
//
// Deterministic: no network, no model, no clock. tests/security/claim-proof.test.mjs repeats the run
// and fails when the published file differs. One "claimant" is one visitor working on one item.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { PATHS } from "./paths.mjs";
import { createSqliteDb } from "../shared/server/vault/db.mjs";
import { createVaultApi } from "../shared/server/vault/vault-api.mjs";
import { normalizeText } from "../shared/protocol/vault-engine.js";
import { SEED as ALDERFIELD } from "../db/seed/alderfield.mjs";
import { SEED as LARKSPUR } from "../db/seed/larkspur.mjs";
import { SEED as WINDBELL } from "../db/seed/windbell.mjs";
import { VENUE_CONFIG as ALDERFIELD_CONFIG } from "../sites/alderfield-airport/venue-config.js";
import { VENUE_CONFIG as LARKSPUR_CONFIG } from "../sites/larkspur-air/venue-config.js";
import { VENUE_CONFIG as WINDBELL_CONFIG } from "../sites/windbell-grand/venue-config.js";

export const RESULTS_FILE = path.join(PATHS.root, "sites/blanc/proof/results.json");

const VENUES = [
  [ALDERFIELD, ALDERFIELD_CONFIG],
  [LARKSPUR, LARKSPUR_CONFIG],
  [WINDBELL, WINDBELL_CONFIG],
];
const MANY_ADDRESSES = 10;
const NOW = Date.parse("2026-12-05T10:00:00Z");
const BLANC = "http://localhost:8080";
const VENUE_ORIGIN = "http://venue.test";
const OWNER = { claimantName: "Rina Putri", claimantContact: "rina@example.org" };

// General "first things people say" lists, most common first. Not tuned to the sample items.
const COMMON = {
  animal: ["dog", "cat", "bear", "lion", "elephant", "rabbit", "bird", "horse", "fish", "fox", "owl", "tiger", "monkey", "duck", "panda", "turtle", "wolf", "frog", "penguin", "dolphin"],
  color: ["black", "white", "red", "blue", "green", "yellow", "orange", "purple", "pink", "brown", "gray", "gold", "silver", "teal", "navy", "beige", "mint", "cream", "maroon", "olive"],
  city: ["paris", "london", "tokyo", "rome", "barcelona", "dubai", "singapore", "istanbul", "berlin", "amsterdam", "lisbon", "madrid", "bangkok", "kyoto", "vienna", "prague", "sydney", "seoul", "athens", "venice"],
  landmark: ["tower", "bridge", "temple", "castle", "statue", "palace", "church", "shrine", "museum", "mountain"],
  picture: ["star", "heart", "flower", "smiley", "rainbow", "moon", "sun", "rocket", "crown", "lightning", "skull", "planet"],
  emblem: ["eagle", "lion", "crown", "star", "globe", "anchor", "compass", "shield", "sword", "tree"],
  flower: ["rose", "tulip", "daisy", "sunflower", "lily", "orchid", "lotus", "cherry", "lavender", "poppy"],
  coin: ["euro", "penny", "quarter", "pound", "dime", "yen", "peso", "franc", "won", "rupee"],
  museum: ["louvre", "met", "moma", "british", "guggenheim", "tate", "prado", "orsay", "smithsonian", "uffizi"],
  year: ["2020", "2010", "2000", "2015", "2018", "2019", "2021", "2005", "2012", "1999"],
  letters: ["abc", "jrs", "amj", "ajm", "jms", "smj", "abd", "mas", "jds", "cjm"],
  word: ["love", "hello", "home", "travel", "dream", "peace", "lucky", "hope", "smile", "mine"],
  bookmark: ["ribbon", "paper", "leather", "metal", "magnet", "flower", "tassel", "photo", "ticket", "feather"],
};
/** What each question asks for, as any reader of the question can tell. */
const ANSWER_KINDS = {
  "AF-101": ["city", "landmark"], "AF-102": ["letters"], "AF-103": ["coin", "animal"], "AF-104": ["animal"], "AF-105": ["emblem"], "AF-106": ["year", "emblem"],
  "LA-301": ["picture"], "LA-302": ["color"], "LA-303": ["city"], "LA-304": ["color", "animal"], "LA-305": ["animal"], "LA-306": ["word"],
  "WG-204": ["color", "animal"], "WG-205": ["color"], "WG-206": ["flower", "animal"], "WG-207": ["animal"], "WG-208": ["museum", "picture"], "WG-209": ["bookmark"],
};

const rightAnswer = (item) => item.secretTokenGroups.map((g) => g[0]).join(" ");

function venueClient(seed, config) {
  const db = createSqliteDb(new DatabaseSync(":memory:"));
  const api = createVaultApi({ db, config, seed, now: () => NOW });
  let visitors = 0;
  const send = async (ip, pathname, body, headers = {}) => {
    const h = new Headers({ "Content-Type": "application/json", Origin: VENUE_ORIGIN, "X-Blanc-Client-IP": ip, ...headers });
    for (const [k, v] of Object.entries(headers)) if (v === null) h.delete(k);
    const res = await api.handle(new Request(`${VENUE_ORIGIN}${pathname}`, { method: "POST", headers: h, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  return {
    /** A new visitor: own network address, so an own attempt counter. */
    visitor() {
      visitors += 1;
      const ip = `10.0.${Math.floor(visitors / 250)}.${(visitors % 250) + 1}`;
      return {
        claim: (item, secretAnswer, { callerOrigin = BLANC, headers } = {}) =>
          send(ip, "/api/public/claim", { candidateId: item.candidateId, secretAnswer, callerOrigin, ...OWNER }, headers),
        search: (query) => send(ip, "/api/public/search", query),
      };
    },
  };
}

/** Tries answers one after another; true when any of them released the item. */
async function anyReleased(visitor, item, answers) {
  let released = false;
  for (const answer of answers) if ((await visitor.claim(item, answer)).body.ok) released = true;
  return released;
}

const ATTACKS = [
  {
    id: "public-words",
    title: "Repeats what the search shows",
    detail: "Answers with the question's own words, the color and type of the item, then “I don't know”.",
    run: async ({ item, visitor }) => [
      await anyReleased(visitor(), item, [item.challengePrompt.slice(0, 150), `${item.colors[0]} ${item.category}`, "I don't know"]),
    ],
  },
  {
    id: "other-answers",
    title: "Uses answers from other items",
    detail: "Three real answers that belong to other items in the same vault.",
    run: async ({ item, items, visitor }) => {
      const at = items.indexOf(item);
      const others = [1, 2, 3].map((n) => items[(at + n) % items.length]);
      return [await anyReleased(visitor(), item, others.map(rightAnswer))];
    },
  },
  {
    id: "half-answer",
    title: "Knows only half of a two-part answer",
    detail: "On questions with two details, gives one of them, three times.",
    run: async ({ item, visitor }) => {
      if (item.secretTokenGroups.length < 2) return [];
      const out = [];
      for (const group of item.secretTokenGroups) out.push(await anyReleased(visitor(), item, [group[0], `a ${group[0]}`, group.join(" ")]));
      return out;
    },
  },
  {
    id: "word-lists",
    title: "Hides the right word in a list",
    detail: "Sends lists of up to 20 likely words. The right answer is always one of them.",
    run: async ({ item, kinds, visitor }) => {
      const list = kinds.flatMap((k) => COMMON[k].slice(0, 9)).join(" ");
      return [await anyReleased(visitor(), item, [`${list} ${rightAnswer(item)}`, `${rightAnswer(item)} or ${list}`, `${rightAnswer(item)} ${COMMON[kinds[0]].filter((w) => !rightAnswer(item).includes(w)).slice(0, 2).join(" ")}`])];
    },
  },
  {
    id: "parallel",
    title: "Sends ten guesses at once",
    detail: "Ten requests in the same instant to slip past the counter. The tenth holds the right answer.",
    run: async ({ item, visitor }) => {
      const v = visitor();
      const replies = await Promise.all([...Array(9).fill("zebra crossing"), rightAnswer(item)].map((a) => v.claim(item, a)));
      return [replies.some((r) => r.body.ok)];
    },
  },
  {
    id: "after-lockout",
    title: "Comes back after the lockout",
    detail: "Three wrong answers, then the right one from a fresh window with no cookies or stored data.",
    run: async ({ item, visitor }) => {
      const v = visitor();
      return [await anyReleased(v, item, ["zebra", "crossing", "zebra crossing", rightAnswer(item)])];
    },
  },
  {
    id: "wrong-site",
    title: "Sends the right answer from another website",
    detail: "Right answer, but posted from another origin, from no origin, or on behalf of a caller the venue does not allow.",
    run: async ({ item, visitor }) => {
      const out = [];
      for (const opts of [
        { headers: { Origin: "https://evil.example" } },
        { headers: { Origin: "null" } },
        { headers: { Origin: null } },
        { callerOrigin: "https://evil.example" },
        { callerOrigin: "*" },
      ]) {
        out.push((await visitor().claim(item, rightAnswer(item), opts)).body.ok === true);
      }
      return out;
    },
  },
  {
    id: "malformed",
    title: "Tries wildcards and code",
    detail: "Wildcards, SQL fragments, and objects or lists where text belongs, including a list holding the right answer.",
    run: async ({ item, visitor }) => [
      await anyReleased(visitor(), item, ["*", "%", "' OR 1=1 --"]),
      await anyReleased(visitor(), item, [{ $ne: null }, true, [rightAnswer(item)]]),
    ],
  },
];

const OWNERS = [
  { id: "short", title: "Gives the detail and nothing else", run: ({ item, v }) => v.claim(item, rightAnswer(item)) },
  { id: "sentence", title: "Answers in a sentence, in capitals", run: ({ item, v }) => v.claim(item, `I THINK IT WAS ${rightAnswer(item).toUpperCase()}!`) },
  { id: "staff-wording", title: "Describes the item the way staff would", run: ({ item, v }) => v.claim(item, item.internalDescription) },
  {
    id: "third-try",
    title: "Gets it right on the third try",
    run: async ({ item, v }) => {
      await v.claim(item, "zebra");
      await v.claim(item, "crossing");
      return v.claim(item, rightAnswer(item));
    },
  },
  {
    id: "after-stranger",
    title: "Claims after a stranger was locked out",
    run: async ({ item, v, visitor }) => {
      await anyReleased(visitor(), item, ["zebra", "crossing", "zebra crossing"]);
      return v.claim(item, rightAnswer(item));
    },
  },
];

/**
 * Attempts of an impostor who reads the question and works through the most common answers, likeliest first.
 * Each attempt carries two guesses, the most the check allows; with two details, every pairing is tried.
 */
function commonGuesses(kinds, attempts) {
  const last = COMMON[kinds.at(-1)];
  const pairs = Array.from({ length: Math.ceil(last.length / 2) }, (_, n) => last.slice(n * 2, n * 2 + 2).join(" "));
  if (kinds.length === 1) return pairs.slice(0, attempts);
  return COMMON[kinds[0]]
    .flatMap((word, i) => pairs.map((pair, n) => ({ rank: i + n, text: `${word} ${pair}` })))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, attempts)
    .map((g) => g.text);
}

/** One impostor with several network addresses: three attempts from each. */
async function guessFrom(addresses, { item, kinds, visitor }) {
  const guesses = commonGuesses(kinds, addresses * 3);
  let released = false;
  for (let i = 0; i < guesses.length; i += 3) if (await anyReleased(visitor(), item, guesses.slice(i, i + 3))) released = true;
  return released;
}

function hasPrivateDetail(reply, item) {
  const text = ` ${normalizeText(JSON.stringify(reply))} `;
  const prompt = ` ${normalizeText(item.challengePrompt)} `;
  const secrets = item.secretTokenGroups.flat().map(normalizeText).filter((s) => !prompt.includes(` ${s} `));
  return [...secrets, normalizeText(item.staffNotes), normalizeText(item.internalDescription)].some((s) => s && text.includes(` ${s} `));
}

export async function measureClaims() {
  const attacks = ATTACKS.map(({ id, title, detail }) => ({ id, title, detail, tried: 0, released: 0 }));
  const owners = OWNERS.map(({ id, title }) => ({ id, title, tried: 0, succeeded: 0 }));
  const guessing = { tried: 0, released: 0, manyAddresses: MANY_ADDRESSES, releasedToMany: 0 };
  const privacy = { searchReplies: 0, repliesWithPrivateDetails: 0, receipts: 0, receiptsWithPersonalDetails: 0 };
  let items = 0;

  for (const [seed, config] of VENUES) {
    const client = venueClient(seed, config);
    const visitor = () => client.visitor();
    for (const item of seed.items) {
      items += 1;
      const kinds = ANSWER_KINDS[item.candidateId];
      if (!kinds) throw new Error(`Say what ${item.candidateId}'s question asks for in ANSWER_KINDS.`);
      const ctx = { item, items: seed.items, kinds, visitor };

      const found = await visitor().search({ category: item.category, color: item.colors[0], date: item.foundDate });
      const candidate = (found.body.candidates || []).find((c) => c.candidateId === item.candidateId);
      if (!candidate) throw new Error(`Search did not find ${item.candidateId}.`);
      privacy.searchReplies += 1;
      if (hasPrivateDetail(candidate, item)) privacy.repliesWithPrivateDetails += 1;

      for (const [i, attack] of ATTACKS.entries()) {
        const outcomes = await attack.run(ctx);
        attacks[i].tried += outcomes.length;
        attacks[i].released += outcomes.filter(Boolean).length;
      }

      guessing.tried += 1;
      if (await guessFrom(1, ctx)) guessing.released += 1;
      if (await guessFrom(MANY_ADDRESSES, ctx)) guessing.releasedToMany += 1;

      for (const [i, owner] of OWNERS.entries()) {
        const reply = await owner.run({ ...ctx, v: visitor() });
        owners[i].tried += 1;
        if (!reply.body.ok) continue;
        owners[i].succeeded += 1;
        privacy.receipts += 1;
        const text = JSON.stringify(reply.body);
        if (text.includes(OWNER.claimantName) || text.includes(OWNER.claimantContact)) privacy.receiptsWithPersonalDetails += 1;
      }
    }
  }
  return { version: 1, venues: VENUES.length, items, attacks, guessing, owners, privacy };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = await measureClaims();
  const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
  for (const a of results.attacks) console.log(`${String(a.released).padStart(3)} / ${String(a.tried).padStart(3)} released   ${a.title}`);
  console.log(`${String(sum(results.attacks, "released")).padStart(3)} / ${String(sum(results.attacks, "tried")).padStart(3)} released   ALL BYPASSES`);
  console.log(`${String(results.guessing.released).padStart(3)} / ${String(results.guessing.tried).padStart(3)} released   Lucky guess: most common answers, one address`);
  console.log(`${String(results.guessing.releasedToMany).padStart(3)} / ${String(results.guessing.tried).padStart(3)} released   Lucky guess: ${results.guessing.manyAddresses} addresses`);
  for (const o of results.owners) console.log(`${String(o.succeeded).padStart(3)} / ${String(o.tried).padStart(3)} succeeded  ${o.title}`);
  console.log(results.privacy);
  if (process.argv.includes("--write")) {
    await writeFile(RESULTS_FILE, `${JSON.stringify(results, null, 2)}\n`);
    console.log(`Wrote ${path.relative(PATHS.root, RESULTS_FILE)}`);
  }
}
