import test from "node:test";
import assert from "node:assert/strict";
import { createVoiceSession } from "../../sites/blanc/js/voice-session.js";

// Manual clock: timers only fire when the test advances time.
function clock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    setTimer(fn, ms) {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = until;
    },
  };
}

function fakeRec() {
  const calls = [];
  return { calls, stop: () => calls.push("stop"), abort: () => calls.push("abort") };
}

// SpeechRecognitionResultList-like: array of results, each an array of alternatives + isFinal.
const result = (isFinal, ...alts) =>
  Object.assign(
    alts.map((a) => (typeof a === "string" ? { transcript: a, confidence: 0.5 } : a)),
    { isFinal }
  );
const event = (...results) => ({ results });

const parse = (t) => ({
  category: /payung|umbrella/.test(t) ? "accessory" : "other",
  color: /navy/.test(t) ? "navy" : "",
  date: "",
});

function session(overrides = {}) {
  const c = clock();
  const rec = fakeRec();
  const log = { submitted: [], interim: [], noSpeech: 0, failed: [] };
  const s = createVoiceSession({
    rec,
    parse,
    onSubmit: (t) => log.submitted.push(t),
    onInterim: (t) => log.interim.push(t),
    onNoSpeech: () => {
      log.noSpeech += 1;
    },
    onFail: (code) => log.failed.push(code),
    setTimer: c.setTimer,
    clearTimer: c.clearTimer,
    ...overrides,
  });
  return { s, c, rec, log };
}

test("a final result is submitted once, choosing the alternative that fills the report", () => {
  const { s, c, log } = session();
  s.handleResult(event(result(false, "payung saya")));
  s.handleResult(
    event(result(true, { transcript: "Lang di Bali Brna", confidence: 0.9 }, { transcript: "payung saya hilang berwarna navy", confidence: 0.6 }))
  );
  s.handleEnd();
  c.advance(10_000);
  assert.deepEqual(log.submitted, ["payung saya hilang berwarna navy"]);
  assert.deepEqual(log.interim, ["payung saya"]);
  assert.equal(s.finished, true);
});

test("session ends with only interim results (Android) → the last interim is submitted after a grace period", () => {
  const { s, c, log } = session();
  s.handleResult(event(result(false, "payung saya")));
  s.handleResult(event(result(false, "payung saya hilang di bali berwarna navy")));
  s.handleEnd();
  assert.deepEqual(log.submitted, [], "waits for a late final first");
  c.advance(800);
  assert.deepEqual(log.submitted, ["payung saya hilang di bali berwarna navy"]);
});

test("a final that arrives after end, within the grace period, wins over the interim", () => {
  const { s, c, log } = session();
  s.handleResult(event(result(false, "payung saya hilang")));
  s.handleEnd();
  c.advance(300);
  s.handleResult(event(result(true, "payung saya hilang di bali berwarna navy")));
  c.advance(5_000);
  assert.deepEqual(log.submitted, ["payung saya hilang di bali berwarna navy"]);
});

test("tapping stop asks for a final with stop() — never abort() — and submits it", () => {
  const { s, c, rec, log } = session();
  s.handleResult(event(result(false, "payung saya hilang")));
  s.userStop();
  assert.deepEqual(rec.calls, ["stop"]);
  s.handleResult(event(result(true, "payung saya hilang di bali")));
  s.handleEnd();
  c.advance(5_000);
  assert.deepEqual(log.submitted, ["payung saya hilang di bali"]);
  assert.deepEqual(rec.calls, ["stop"]);
});

test("tapping stop when the recognizer never answers still submits the interim, then aborts", () => {
  const { s, c, rec, log } = session();
  s.handleResult(event(result(false, "payung saya hilang di bali")));
  s.userStop();
  c.advance(1_499);
  assert.deepEqual(log.submitted, []);
  c.advance(1);
  assert.deepEqual(log.submitted, ["payung saya hilang di bali"]);
  assert.deepEqual(rec.calls, ["stop", "abort"]);
});

test("silence after speech auto-finishes: stop() after 2.5 s without new words", () => {
  const { s, c, rec, log } = session();
  s.handleResult(event(result(false, "payung saya")));
  c.advance(2_000);
  s.handleResult(event(result(false, "payung saya hilang"))); // new words reset the silence timer
  c.advance(2_499);
  assert.deepEqual(rec.calls, []);
  c.advance(1);
  assert.deepEqual(rec.calls, ["stop"]);
  s.handleEnd();
  c.advance(800);
  assert.deepEqual(log.submitted, ["payung saya hilang"]);
});

test("cancel discards everything, even a final that arrives later", () => {
  const { s, c, rec, log } = session();
  s.handleResult(event(result(false, "payung saya")));
  s.cancel();
  assert.deepEqual(rec.calls, ["abort"]);
  s.handleResult(event(result(true, "payung saya hilang")));
  s.handleEnd();
  c.advance(10_000);
  assert.deepEqual(log.submitted, []);
  assert.equal(log.noSpeech, 0);
});

test("ending with no words at all reports no speech, once", () => {
  const { s, c, log } = session();
  s.handleResult(event(result(false, "   ")));
  s.handleEnd();
  s.handleEnd();
  c.advance(10_000);
  assert.deepEqual(log.submitted, []);
  assert.equal(log.noSpeech, 1);
});

test("no-speech and network errors keep the interim; permission errors fail without submitting", () => {
  const a = session();
  a.s.handleResult(event(result(false, "payung saya hilang")));
  a.s.handleError("no-speech");
  a.s.handleEnd();
  a.c.advance(800);
  assert.deepEqual(a.log.submitted, ["payung saya hilang"]);

  const b = session();
  b.s.handleResult(event(result(false, "payung saya hilang")));
  b.s.handleError("not-allowed");
  b.s.handleEnd();
  b.c.advance(10_000);
  assert.deepEqual(b.log.submitted, []);
  assert.deepEqual(b.log.failed, ["not-allowed"]);
});

test("several results in one session are joined in order", () => {
  const { s, c, log } = session();
  s.handleResult(event(result(true, "payung saya hilang"), result(false, " di bali berwarna navy")));
  s.handleEnd();
  c.advance(800);
  assert.deepEqual(log.submitted, ["payung saya hilang di bali berwarna navy"]);
});

test("a final list with several results submits the joined top transcripts", () => {
  const { s, log } = session();
  s.handleResult(event(result(true, "payung saya hilang"), result(true, "di bali")));
  assert.deepEqual(log.submitted, ["payung saya hilang di bali"]);
});
