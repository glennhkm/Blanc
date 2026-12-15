import test from "node:test";
import assert from "node:assert/strict";

// The review card must answer from the button press itself. Chrome fires a dialog's "close"
// event with the next rendered frame, so in a page that is not rendering (a hidden pane, a
// background window) a card that waits for "close" never answers and the consent times out
// as a decline even though the visitor pressed Ask.

class FakeNode {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.attrs = {};
    this.listeners = {};
    this.textContent = "";
    this.className = "";
  }
  append(...nodes) { this.children.push(...nodes); }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatch(type, event = {}) { for (const fn of this.listeners[type] || []) fn(event); }
  remove() { this.removed = true; }
  find(pred) {
    for (const c of this.children) {
      if (pred(c)) return c;
      const hit = c.find?.(pred);
      if (hit) return hit;
    }
    return null;
  }
}

class FakeDialog extends FakeNode {
  constructor() {
    super("dialog");
    this.open = false;
    this.returnValue = "";
  }
  showModal() { this.open = true; }
  // Like a page that is not rendering: closes, but the "close" event never arrives.
  close(value) { this.open = false; if (value !== undefined) this.returnValue = value; }
}

function installFakeDom() {
  const body = new FakeNode("body");
  globalThis.document = {
    body,
    createElement: (tag) => (tag === "dialog" ? new FakeDialog() : new FakeNode(tag)),
  };
  return body;
}

const { openConfirmDialog } = await import("../../shared/venue-kit/venue-dialog.js");

const pending = (p, ms = 50) => Promise.race([p, new Promise((r) => setTimeout(() => r("pending"), ms))]);

test("pressing the OK button answers true without waiting for the close event", async () => {
  const body = installFakeDom();
  const answer = openConfirmDialog({ title: "T", sentence: "S", details: { A: "b" }, okLabel: "Ask" });
  const dialog = body.children[0];
  dialog.find((n) => n.textContent === "Ask").dispatch("click");
  assert.equal(await pending(answer), true);
  assert.equal(dialog.open, false);
  assert.equal(dialog.removed, true);
});

test("pressing Cancel or Escape answers false without waiting for the close event", async () => {
  let body = installFakeDom();
  let answer = openConfirmDialog({ title: "T", sentence: "S", details: {}, cancelLabel: "Cancel" });
  body.children[0].find((n) => n.textContent === "Cancel").dispatch("click");
  assert.equal(await pending(answer), false);

  body = installFakeDom();
  answer = openConfirmDialog({ title: "T", sentence: "S", details: {} });
  body.children[0].dispatch("cancel", { preventDefault() {} });
  assert.equal(await pending(answer), false);
});

test("an abort answers false once, and a late close event changes nothing", async () => {
  const body = installFakeDom();
  const controller = new AbortController();
  const answer = openConfirmDialog({ title: "T", sentence: "S", details: {}, okLabel: "Ask", signal: controller.signal });
  const dialog = body.children[0];
  controller.abort();
  assert.equal(await pending(answer), false);
  dialog.find((n) => n.textContent === "Ask").dispatch("click");
  dialog.dispatch("close");
  assert.equal(await answer, false);
});
