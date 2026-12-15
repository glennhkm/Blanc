// venue-dialog.js: the venue's modal review card (claim submit, asking Blanc). textContent only.

/**
 * @param {{ title: string, sentence: string, details: Record<string, string>, exact?: string,
 *   okLabel?: string, cancelLabel?: string, signal?: AbortSignal }} options
 * @returns {Promise<boolean>} true only when the visitor pressed the OK button.
 */
export function openConfirmDialog({ title, sentence, details, exact = "", okLabel = "Confirm", cancelLabel = "Cancel", signal }) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    // Answer from the press itself: Chrome fires "close" with the next rendered frame, so a page
    // that is not rendering would otherwise never answer. The first answer wins.
    let settled = false;
    const finish = (confirmed) => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close(confirmed ? "confirm" : "decline");
      dialog.remove();
      resolve(confirmed);
    };
    dialog.className = "assistant-review";

    const h2 = document.createElement("h2");
    h2.id = "assistant-review-title";
    h2.textContent = title;
    h2.tabIndex = -1;
    h2.autofocus = true;

    const p = document.createElement("p");
    p.id = "assistant-review-desc";
    p.textContent = sentence;

    dialog.setAttribute("aria-labelledby", h2.id);
    dialog.setAttribute("aria-describedby", p.id);

    const dl = document.createElement("dl");
    for (const [k, v] of Object.entries(details)) {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = String(v);
      dl.append(dt, dd);
    }

    const parts = [h2, p, dl];
    if (exact) {
      const tech = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "Technical details";
      const pre = document.createElement("pre");
      pre.textContent = exact;
      tech.append(summary, pre);
      parts.push(tech);
    }

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "btn-primary";
    okBtn.textContent = okLabel;
    okBtn.addEventListener("click", () => finish(true));

    const noBtn = document.createElement("button");
    noBtn.type = "button";
    noBtn.className = "btn-secondary assistant-decline";
    noBtn.textContent = cancelLabel;
    noBtn.addEventListener("click", () => finish(false));

    const actions = document.createElement("div");
    actions.className = "form-actions";
    actions.append(okBtn, noBtn);
    parts.push(actions);

    // Escape is a Cancel.
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(false);
    });
    dialog.addEventListener("close", () => finish(dialog.returnValue === "confirm"));
    // A timeout elsewhere closes the card as Cancel, so nothing is left asking.
    signal?.addEventListener("abort", () => finish(false), { once: true });

    dialog.append(...parts);
    document.body.append(dialog);
    dialog.showModal();
  });
}
