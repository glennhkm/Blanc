// The phone top bar's menu button. On wide screens CSS shows the menu items inline and the button
// is hidden, so this only matters where the menu is folded. No DOM writes beyond attributes.

/**
 * @param {{ button?: HTMLElement, menu?: HTMLElement, doc?: Document }} els
 * @returns {{ open(): void, close(options?: { returnFocus?: boolean }): void, isOpen(): boolean }}
 */
export function wireTopbarMenu({ button, menu, doc = globalThis.document } = {}) {
  let open = false;
  if (!button || !menu || !doc) {
    return { open() {}, close() {}, isOpen: () => false };
  }

  const set = (next) => {
    open = next;
    button.setAttribute("aria-expanded", String(next));
    menu.dataset.open = String(next);
  };

  const onKey = (e) => {
    if (e.key === "Escape") close({ returnFocus: true });
  };
  const onPointer = (e) => {
    if (!menu.contains(e.target) && !button.contains(e.target)) close();
  };

  function openMenu() {
    if (open) return;
    set(true);
    doc.addEventListener("keydown", onKey);
    doc.addEventListener("pointerdown", onPointer);
    menu.querySelector("a, button")?.focus();
  }

  function close({ returnFocus = false } = {}) {
    if (!open) return;
    set(false);
    doc.removeEventListener("keydown", onKey);
    doc.removeEventListener("pointerdown", onPointer);
    if (returnFocus) button.focus();
  }

  set(false);
  button.addEventListener("click", () => (open ? close() : openMenu()));
  // An item was chosen: its own handler runs, then the menu folds away.
  menu.addEventListener("click", (e) => {
    if (e.target !== menu) close();
  });

  return { open: openMenu, close, isOpen: () => open };
}
