// One microphone session, from start to exactly one outcome: submit, no speech, fail, or cancel.
// Pure logic (no DOM, injected timers) so every browser quirk below is unit-tested.
//
// Why this exists — real Web Speech behavior that a naive "submit on isFinal" handler loses:
//  - Chrome on Android can end a session with interim results only, never sending isFinal.
//  - The last result can arrive just AFTER the `end` event.
//  - Some language models end slowly or not at all on silence, so the traveler taps Stop;
//    Stop must call rec.stop() (asks for a final result), never rec.abort() (discards audio).
// So: keep the latest interim transcript, wait briefly for a late final, and fall back to the
// interim rather than dropping what the traveler said.

import { chooseTranscript } from "./speech-config.js";

export const VOICE_TIMINGS = Object.freeze({
  silenceMs: 2500, // no new words for this long → ask the recognizer to finish
  graceMs: 800, // after `end`, wait this long for a late final result
  finalizeMs: 1500, // after asking to stop, give up waiting and use the interim
});

// Errors after which nothing the recognizer heard can be trusted or used.
const FATAL_ERRORS = new Set(["not-allowed", "service-not-allowed", "audio-capture", "language-not-supported", "bad-grammar"]);

const noop = () => {};

/**
 * @param {{
 *   rec: { stop(): void, abort(): void },
 *   parse: (text: string) => object,
 *   onSubmit: (transcript: string) => void,
 *   onInterim?: (transcript: string) => void,
 *   onNoSpeech?: () => void,
 *   onFail?: (code: string) => void,
 *   silenceMs?: number, graceMs?: number, finalizeMs?: number,
 *   setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout,
 * }} options
 */
export function createVoiceSession({
  rec,
  parse,
  onSubmit,
  onInterim = noop,
  onNoSpeech = noop,
  onFail = noop,
  silenceMs = VOICE_TIMINGS.silenceMs,
  graceMs = VOICE_TIMINGS.graceMs,
  finalizeMs = VOICE_TIMINGS.finalizeMs,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let finished = false;
  let stopping = false;
  let ended = false;
  let interim = "";
  const timers = { silence: null, grace: null, finalize: null };

  const clear = (name) => {
    if (timers[name] !== null) clearTimer(timers[name]);
    timers[name] = null;
  };
  const finish = () => {
    finished = true;
    clear("silence");
    clear("grace");
    clear("finalize");
  };
  const call = (method) => {
    try {
      rec[method]();
    } catch {
      // the recognizer may already be stopped
    }
  };
  const submit = (text) => {
    if (finished) return;
    finish();
    onSubmit(text);
  };
  const flush = () => {
    if (finished) return;
    const text = interim.trim();
    if (text) {
      submit(text);
    } else {
      finish();
      onNoSpeech();
    }
  };
  const requestStop = () => {
    if (finished || stopping) return;
    stopping = true;
    clear("silence");
    call("stop");
    timers.finalize = setTimer(() => {
      timers.finalize = null;
      if (finished) return;
      flush();
      call("abort");
    }, finalizeMs);
  };

  return {
    get finished() {
      return finished;
    },

    handleResult(event) {
      if (finished) return;
      const results = Array.from(event?.results ?? []);
      if (results.length === 0) return;
      const joined = results
        .map((r) => String(r?.[0]?.transcript ?? ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();

      if (results.every((r) => r?.isFinal)) {
        if (results.length === 1) {
          const alternatives = Array.from(results[0], (a) => ({ transcript: a?.transcript, confidence: a?.confidence }));
          const { transcript } = chooseTranscript(alternatives, parse);
          if (transcript) return submit(transcript);
        }
        if (joined) submit(joined);
        return;
      }

      // Only new words restart the silence timer: Android may resend the same interim.
      if (joined && joined !== interim) {
        interim = joined;
        onInterim(joined);
        if (!stopping && !ended) {
          clear("silence");
          timers.silence = setTimer(() => {
            timers.silence = null;
            requestStop();
          }, silenceMs);
        }
      }
    },

    handleEnd() {
      if (finished || ended) return;
      ended = true;
      clear("silence");
      timers.grace = setTimer(() => {
        timers.grace = null;
        flush();
      }, graceMs);
    },

    handleError(code) {
      if (finished || !FATAL_ERRORS.has(code)) return; // no-speech / network / aborted: `end` decides
      finish();
      call("abort");
      onFail(code);
    },

    /** The traveler tapped the mic again: finish now and use what was heard. */
    userStop() {
      if (finished) return;
      if (ended) return flush();
      requestStop();
    },

    /** Language change, reset or a new run: drop everything, submit nothing. */
    cancel() {
      if (finished) return;
      finish();
      call("abort");
    },
  };
}
