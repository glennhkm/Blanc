import test from "node:test";
import assert from "node:assert/strict";
import {
  SPEECH_LANGUAGES,
  pickSpeechLanguage,
  readSpeechLanguage,
  saveSpeechLanguage,
  resolveProcessing,
  processingLabel,
  chooseTranscript,
  describeSpeechError,
} from "../../sites/blanc/js/speech-config.js";

test("offers English and Bahasa Indonesia", () => {
  assert.deepEqual(
    SPEECH_LANGUAGES.map((l) => [l.code, l.label]),
    [
      ["en-US", "English"],
      ["id-ID", "Bahasa Indonesia"],
    ]
  );
  assert.ok(Object.isFrozen(SPEECH_LANGUAGES));
});

test("language choice: saved wins, then the browser's languages by base, then English", () => {
  assert.equal(pickSpeechLanguage({ saved: "id-ID", navigatorLanguages: ["en-US"] }), "id-ID");
  assert.equal(pickSpeechLanguage({ navigatorLanguages: ["id", "en-US"] }), "id-ID");
  assert.equal(pickSpeechLanguage({ navigatorLanguages: ["en-GB"] }), "en-US");
  assert.equal(pickSpeechLanguage({ navigatorLanguages: ["fr-FR", "id-ID"] }), "id-ID");
  assert.equal(pickSpeechLanguage({ navigatorLanguages: ["fr-FR"] }), "en-US");
  assert.equal(pickSpeechLanguage({ saved: "xx", navigatorLanguages: ["id-ID"] }), "id-ID");
  assert.equal(pickSpeechLanguage({}), "en-US");
  assert.equal(pickSpeechLanguage(), "en-US");
});

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

test("the chosen language is remembered, and broken storage never throws", () => {
  const s = memoryStorage();
  assert.equal(readSpeechLanguage(s), "");
  saveSpeechLanguage(s, "id-ID");
  assert.equal(readSpeechLanguage(s), "id-ID");
  const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
  assert.equal(readSpeechLanguage(broken), "");
  assert.doesNotThrow(() => saveSpeechLanguage(broken, "en-US"));
  assert.equal(readSpeechLanguage(null), "");
});

function fakeRec(available) {
  const calls = [];
  const Rec = function () {};
  if (available) {
    Rec.available = (opts) => {
      calls.push(opts);
      return available(opts);
    };
  }
  Rec.calls = calls;
  return Rec;
}

test("on-device only when the browser says the language pack is available", async () => {
  const rec = fakeRec(async () => "available");
  assert.deepEqual(await resolveProcessing(rec, "id-ID"), { processLocally: true, where: "on-device", canInstall: false });
  assert.deepEqual(rec.calls, [{ langs: ["id-ID"], processLocally: true }]);

  assert.deepEqual(await resolveProcessing(fakeRec(async () => "downloadable"), "id-ID"), {
    processLocally: false,
    where: "service",
    canInstall: true,
  });
  for (const status of ["unavailable", "downloading", "weird"]) {
    assert.deepEqual(await resolveProcessing(fakeRec(async () => status), "en-US"), {
      processLocally: false,
      where: "service",
      canInstall: false,
    });
  }
});

test("no available() API, a throw, or a hang all fall back to the browser service", async () => {
  const service = { processLocally: false, where: "service", canInstall: false };
  assert.deepEqual(await resolveProcessing(fakeRec(null), "en-US"), service);
  assert.deepEqual(await resolveProcessing(null, "en-US"), service);
  assert.deepEqual(
    await resolveProcessing(fakeRec(() => { throw new Error("boom"); }), "en-US"),
    service
  );
  assert.deepEqual(await resolveProcessing(fakeRec(async () => { throw new Error("boom"); }), "en-US"), service);
  assert.deepEqual(
    await resolveProcessing(fakeRec(() => new Promise(() => {})), "en-US", { timeoutMs: 20 }),
    service
  );
});

test("labels say plainly where audio is processed", () => {
  assert.equal(processingLabel("on-device"), "On-device");
  assert.equal(processingLabel("service"), "Processed by your browser's speech service");
});

test("chooseTranscript: code prefers the alternative that fills the report, then confidence", () => {
  const parse = (t) => ({
    category: /umbrella|payung/.test(t) ? "accessory" : "other",
    color: /navy/.test(t) ? "navy" : "",
    date: /kemarin/.test(t) ? "2026-12-04" : "",
  });
  const alts = [
    { transcript: "pain saya hilang", confidence: 0.92 },
    { transcript: "payung saya hilang berwarna navy", confidence: 0.61 },
    { transcript: "payung saya hilang", confidence: 0.7 },
  ];
  assert.deepEqual(chooseTranscript(alts, parse), { transcript: "payung saya hilang berwarna navy", index: 1 });

  const tie = [
    { transcript: "nothing useful", confidence: 0.4 },
    { transcript: "also nothing", confidence: 0.8 },
  ];
  assert.deepEqual(chooseTranscript(tie, parse), { transcript: "also nothing", index: 1 });
  assert.deepEqual(chooseTranscript([], parse), { transcript: "", index: -1 });
  assert.deepEqual(chooseTranscript([{ transcript: "   ", confidence: 1 }], parse), { transcript: "", index: -1 });
  assert.deepEqual(chooseTranscript([{ transcript: " payung ", confidence: Number.NaN }], parse), {
    transcript: "payung",
    index: 0,
  });
});

test("speech errors become human messages", () => {
  assert.match(describeSpeechError("not-allowed"), /microphone/i);
  assert.match(describeSpeechError("no-speech"), /didn't hear/i);
  assert.match(describeSpeechError("audio-capture"), /microphone/i);
  assert.match(describeSpeechError("network"), /connection/i);
  assert.match(describeSpeechError("language-not-supported"), /language/i);
  assert.match(describeSpeechError("mystery"), /mystery/);
  assert.match(describeSpeechError(undefined), /unavailable/);
});
