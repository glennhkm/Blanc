// Deterministic English + Indonesian spoken-date parser for Blanc Hub (no LLM, no network).
// Turns phrases like "yesterday", "last wednesday", "December second", "kemarin" or
// "hari Senin" into an ISO date.
// Returns an empty iso when nothing reliable was said: a wrong date silently narrows the
// venue search, so ambiguity (e.g. "on the 4th" without a month) is ignored on purpose.

const DAY_MS = 86_400_000;
const MAX_LOOKBACK_DAYS = 365;

const EMPTY = Object.freeze({ iso: "", matchedText: "", rule: "" });

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const MONTHS = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5,
  june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
  // Bahasa Indonesia (names shared with English, e.g. "april", are already above)
  januari: 1, februari: 2, maret: 3, mei: 5, juni: 6, juli: 7, agustus: 8, agu: 8, agt: 8,
  oktober: 10, okt: 10, desember: 12, des: 12,
};

const ID_WEEKDAYS = { minggu: 0, senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, sabtu: 6 };
const ID_NUMBERS = new Map(
  ["satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh"].map((w, i) => [w, i + 1])
);

const SIMPLE_ORDINALS = [
  "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
  "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth",
  "eighteenth", "nineteenth", "twentieth",
];

const ORDINAL_WORDS = new Map(SIMPLE_ORDINALS.map((w, i) => [w, i + 1]));
ORDINAL_WORDS.set("thirtieth", 30);
for (let i = 0; i < 9; i += 1) ORDINAL_WORDS.set(`twenty ${SIMPLE_ORDINALS[i]}`, 21 + i);
ORDINAL_WORDS.set("thirty first", 31);

const NUMBER_WORDS = new Map(
  [
    "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen",
    "eighteen", "nineteen", "twenty",
  ].map((w, i) => [w, i + 1])
);
NUMBER_WORDS.set("a", 1).set("an", 1).set("thirty", 30);

// Longest alternatives first so "twenty first" wins over "first".
const ORDINAL_ALT = [...ORDINAL_WORDS.keys()]
  .sort((a, b) => b.length - a.length)
  .map((w) => w.replace(" ", "[-\\s]"))
  .join("|");
const MONTH_ALT = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");
const NUMBER_ALT = [...NUMBER_WORDS.keys()].sort((a, b) => b.length - a.length).join("|");
const DAY_TOKEN = `(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)|(${ORDINAL_ALT})`;
const YEAR_TOKEN = `(?:,?\\s+(\\d{4}))?`;

const ISO_RE = /\b(\d{4})-(\d{2})-(\d{2})\b/;
const DAY_BEFORE_YESTERDAY_RE = /\bthe\s+day\s+before\s+yesterday\b/i;
const YESTERDAY_RE = /\b(?:yesterday|last\s+night)\b/i;
const TODAY_RE = /\b(?:earlier\s+today|this\s+(?:morning|afternoon|evening)|tonight|today)\b/i;
const AGO_RE = new RegExp(`\\b(\\d{1,4}|${NUMBER_ALT})\\s+(days?|weeks?)\\s+ago\\b`, "i");
const WEEKDAY_RE = new RegExp(`\\b(?:(last|this\\s+past|past|on)\\s+)?(${WEEKDAYS.join("|")})\\b`, "i");
const MONTH_FIRST_RE = new RegExp(
  `\\b(${MONTH_ALT})\\.?\\s+(?:the\\s+)?(?:${DAY_TOKEN})\\b${YEAR_TOKEN}`,
  "i"
);
// Indonesian. "kemarin" right after a weekday ("Senin kemarin") belongs to the weekday rule.
const ID_DAY_BEFORE_YESTERDAY_RE = /\bkemarin\s+lusa\b/i;
const ID_YESTERDAY_RE = /(?<!\b(?:senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu)\s+)\bkemarin\b/i;
const ID_TODAY_RE = /\b(?:hari\s+ini|tadi\s+(?:pagi|siang|sore))\b/i;
const ID_AGO_RE = new RegExp(
  `\\b(\\d{1,4}|${[...ID_NUMBERS.keys()].join("|")})\\s+(hari|minggu)\\s+(?:yang\\s+)?lalu\\b`,
  "i"
);
// "minggu" alone also means "week" ("minggu lalu" = last week), so Sunday needs "hari Minggu".
const ID_WEEKDAY_RE = /\b(?:(hari)\s+)?(senin|selasa|rabu|kamis|jum'?at|sabtu|minggu)(?:\s+(lalu|kemarin))?(?![\w'])/gi;
const DAY_FIRST_RE = new RegExp(
  `\\b(?:the\\s+)?(?:${DAY_TOKEN})\\s+(?:of\\s+)?(${MONTH_ALT})\\b\\.?${YEAR_TOKEN}`,
  "i"
);

export function isValidCalendarDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof dateStr === "string" ? dateStr.trim() : "");
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function toIso(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function utcMsFromParts(y, m, d) {
  const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isValidCalendarDate(iso) ? Date.UTC(y, m - 1, d) : null;
}

function result(ms, todayMs, matchedText, rule) {
  if (ms === null || ms > todayMs || todayMs - ms > MAX_LOOKBACK_DAYS * DAY_MS) return EMPTY;
  return { iso: toIso(ms), matchedText: matchedText.trim(), rule };
}

function dayFromToken(digits, word) {
  if (digits) return Number(digits);
  return ORDINAL_WORDS.get(String(word).toLowerCase().replace(/[-\s]+/, " ")) ?? NaN;
}

function monthDay(match, monthName, digits, word, yearText, todayMs, todayYear) {
  const month = MONTHS[monthName.toLowerCase()];
  const day = dayFromToken(digits, word);
  if (!month || !Number.isInteger(day) || day < 1 || day > 31) return EMPTY;
  if (yearText) {
    return result(utcMsFromParts(Number(yearText), month, day), todayMs, match, "month-day");
  }
  let ms = utcMsFromParts(todayYear, month, day);
  // No year spoken: a date later this year must mean last year.
  if (ms !== null && ms > todayMs) ms = utcMsFromParts(todayYear - 1, month, day);
  return result(ms, todayMs, match, "month-day");
}

/**
 * @param {unknown} text spoken or typed report
 * @param {Date} [today] injected for deterministic tests; its LOCAL calendar day is used
 * @returns {{ iso: string, matchedText: string, rule: "" | "iso" | "relative" | "weekday" | "month-day" }}
 */
export function parseSpokenDate(text, today = new Date()) {
  const input = typeof text === "string" ? text : "";
  if (!input.trim()) return EMPTY;
  const base = today instanceof Date && !Number.isNaN(today.getTime()) ? today : new Date();
  const todayYear = base.getFullYear();
  const todayMs = Date.UTC(todayYear, base.getMonth(), base.getDate());

  const iso = ISO_RE.exec(input);
  if (iso) {
    return result(utcMsFromParts(Number(iso[1]), Number(iso[2]), Number(iso[3])), todayMs, iso[0], "iso");
  }

  for (const [re, days] of [
    [DAY_BEFORE_YESTERDAY_RE, 2],
    [ID_DAY_BEFORE_YESTERDAY_RE, 2],
    [YESTERDAY_RE, 1],
    [ID_YESTERDAY_RE, 1],
    [TODAY_RE, 0],
    [ID_TODAY_RE, 0],
  ]) {
    const m = re.exec(input);
    if (m) return result(todayMs - days * DAY_MS, todayMs, m[0], "relative");
  }

  const ago = AGO_RE.exec(input);
  if (ago) {
    const n = /^\d+$/.test(ago[1]) ? Number(ago[1]) : NUMBER_WORDS.get(ago[1].toLowerCase());
    const days = /^week/i.test(ago[2]) ? n * 7 : n;
    return result(todayMs - days * DAY_MS, todayMs, ago[0], "relative");
  }

  const idAgo = ID_AGO_RE.exec(input);
  if (idAgo) {
    const n = /^\d+$/.test(idAgo[1]) ? Number(idAgo[1]) : ID_NUMBERS.get(idAgo[1].toLowerCase());
    const days = /^minggu$/i.test(idAgo[2]) ? n * 7 : n;
    return result(todayMs - days * DAY_MS, todayMs, idAgo[0], "relative");
  }

  const weekdayResult = (target, strictlyPast, matchedText) => {
    let back = (base.getDay() - target + 7) % 7;
    if (back === 0 && strictlyPast) back = 7;
    return result(todayMs - back * DAY_MS, todayMs, matchedText, "weekday");
  };

  const wd = WEEKDAY_RE.exec(input);
  if (wd) {
    return weekdayResult(WEEKDAYS.indexOf(wd[2].toLowerCase()), wd[1] && !/^on$/i.test(wd[1]), wd[0]);
  }

  for (const idWd of input.matchAll(ID_WEEKDAY_RE)) {
    const name = idWd[2].toLowerCase().replace("'", "");
    if (name === "minggu" && !idWd[1]) continue;
    return weekdayResult(ID_WEEKDAYS[name], Boolean(idWd[3]), idWd[0]);
  }

  const mf = MONTH_FIRST_RE.exec(input);
  if (mf) return monthDay(mf[0], mf[1], mf[2], mf[3], mf[4], todayMs, todayYear);

  const df = DAY_FIRST_RE.exec(input);
  if (df) return monthDay(df[0], df[3], df[1], df[2], df[4], todayMs, todayYear);

  return EMPTY;
}

const READBACK_FORMAT = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * One sentence telling the traveler how a spoken date was interpreted, so a wrong
 * reading is visible before it narrows the search. Empty for typed ISO dates.
 */
export function describeDateReading(parsed) {
  if (!parsed || !parsed.iso || !parsed.matchedText || parsed.rule === "iso") return "";
  if (!isValidCalendarDate(parsed.iso)) return "";
  const [y, m, d] = parsed.iso.split("-").map(Number);
  const label = READBACK_FORMAT.format(new Date(Date.UTC(y, m - 1, d))).replace(/,/g, "");
  return `I read “${parsed.matchedText}” as ${label}.`;
}
