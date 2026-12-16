// The phone top bar folds "For venues" and "Privacy" into one menu button. The menu opens and
// closes from the button, closes on Escape (focus returns to the button), on a tap outside, and
// after an item is chosen.
import test from "node:test";
import assert from "node:assert/strict";
import { wireTopbarMenu } from "../../sites/blanc/js/topbar-menu.js";

class Node {
  constructor(name, parent = null) {
    this.name = name;
    this.parentNode = parent;
    this.attrs = {};
    this.dataset = {};
    this.listeners = {};
    this.children = [];
    parent?.children.push(this);
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
  removeEventListener(t, fn) { this.listeners[t] = (this.listeners[t] || []).filter((f) => f !== fn); }
  // Bubbles to the parents like a real DOM event.
  dispatch(t, e = {}) {
    const event = { target: this, ...e };
    for (let n = this; n; n = n.parentNode) for (const fn of [...(n.listeners[t] || [])]) fn(event);
  }
  contains(n) { for (let c = n; c; c = c.parentNode) if (c === this) return true; return false; }
  focus() { focused = this; }
  querySelector() { return this.children.find((c) => c.name.startsWith("item")) || null; }
}

let focused = null;

function setup() {
  focused = null;
  const doc = new Node("doc");
  const button = new Node("button", doc);
  const menu = new Node("menu", doc);
  const item = new Node("item-privacy", menu);
  const outside = new Node("outside", doc);
  const api = wireTopbarMenu({ button, menu, doc });
  return { doc, button, menu, item, outside, api };
}

test("the button toggles the menu and keeps aria-expanded true to state", () => {
  const { button, menu, item, api } = setup();
  assert.equal(button.getAttribute("aria-expanded"), "false");
  button.dispatch("click");
  assert.equal(api.isOpen(), true);
  assert.equal(button.getAttribute("aria-expanded"), "true");
  assert.equal(menu.dataset.open, "true");
  assert.equal(focused, item);
  button.dispatch("click");
  assert.equal(api.isOpen(), false);
  assert.equal(menu.dataset.open, "false");
});

test("Escape closes the menu and returns focus to the button", () => {
  const { doc, button, api } = setup();
  button.dispatch("click");
  doc.dispatch("keydown", { key: "Escape" });
  assert.equal(api.isOpen(), false);
  assert.equal(focused, button);
});

test("a tap outside closes it; a tap inside does not", () => {
  const { doc, button, menu, outside, api } = setup();
  button.dispatch("click");
  menu.dispatch("pointerdown");
  assert.equal(api.isOpen(), true);
  outside.dispatch("pointerdown");
  assert.equal(api.isOpen(), false);
  assert.notEqual(focused, button, "a tap elsewhere does not steal focus");
});

test("choosing an item closes the menu", () => {
  const { button, item, menu, api } = setup();
  button.dispatch("click");
  item.dispatch("click");
  assert.equal(api.isOpen(), false);
});

test("missing elements are a no-op", () => {
  const api = wireTopbarMenu({});
  assert.equal(api.isOpen(), false);
  api.close();
});
