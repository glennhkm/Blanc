// Privacy X-Ray panel (DOM). Renders the whitelisted model from privacy-xray.js and hosts the
// "private notes" form. Every dynamic write uses textContent; no private value is ever rendered.

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function section(title, icon) {
  const wrap = el("section", "xray-section");
  const h = el("h3", "xray-heading");
  if (icon) h.append(el("span", "xray-icon", icon));
  h.append(document.createTextNode(title));
  const body = el("div", "xray-body");
  wrap.append(h, body);
  return { wrap, body };
}

function formatTime(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

const NOTE_FIELDS = Object.freeze([
  { key: "fullName", label: "Full name", type: "text", autocomplete: "name" },
  { key: "email", label: "Email", type: "email", autocomplete: "email" },
  { key: "phone", label: "Phone", type: "tel", autocomplete: "tel" },
  { key: "secretDetails", label: "Secret detail only you know", type: "text", autocomplete: "off" },
]);

/**
 * @param {{ panel: HTMLElement, toggleBtn: HTMLElement | null, onNotesChange: (patch) => void, onNotesClear: () => void }} opts
 */
export function mountXrayPanel({ panel, toggleBtn, onNotesChange, onNotesClear }) {
  if (!panel) return null;

  const head = el("div", "xray-head");
  const title = el("h2", "", "Privacy X-Ray");
  title.id = "xray-title";
  const closeBtn = el("button", "nav-btn", "Done");
  closeBtn.type = "button";
  head.append(title, closeBtn);
  const intro = el(
    "p",
    "drawer-note",
    "What stays here, what leaves, and who received it."
  );

  const stays = section("Stays in your browser");
  const leaves = section("Leaves your browser");
  const contacted = section("Who was contacted");
  const receipts = section("Claim receipts");
  const notes = section("Private notes");

  // Private notes form — writes into the page-local private vault only.
  const notesHelp = el("p", "drawer-note", "Optional. Only you see these. They are never sent to any venue.");
  const form = el("form", "xray-notes");
  form.noValidate = true;
  const inputs = new Map();
  for (const f of NOTE_FIELDS) {
    const label = el("label", "xray-field");
    const span = el("span", "", f.label);
    const input = document.createElement("input");
    input.type = f.type;
    input.autocomplete = f.autocomplete;
    input.name = f.key;
    input.maxLength = 160;
    label.append(span, input);
    form.append(label);
    inputs.set(f.key, input);
  }
  const formActions = el("div", "inline-actions");
  const saveBtn = el("button", "btn-primary", "Keep in private vault");
  saveBtn.type = "submit";
  const clearBtn = el("button", "btn-secondary", "Clear vault");
  clearBtn.type = "button";
  const formStatus = el("p", "drawer-note");
  formStatus.setAttribute("role", "status");
  formActions.append(saveBtn, clearBtn);
  form.append(formActions, formStatus);
  notes.body.append(notesHelp, form);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const patch = {};
    for (const [key, input] of inputs) {
      if (input.value.trim()) patch[key] = input.value;
      input.value = "";
    }
    if (Object.keys(patch).length === 0) {
      formStatus.textContent = "Nothing to keep — type in at least one field.";
      return;
    }
    onNotesChange?.(patch);
    formStatus.textContent = "Kept in your private vault. The fields were emptied so nothing stays on screen.";
  });
  clearBtn.addEventListener("click", () => {
    for (const input of inputs.values()) input.value = "";
    onNotesClear?.();
    formStatus.textContent = "Private vault cleared.";
  });

  panel.replaceChildren(head, intro, stays.wrap, leaves.wrap, contacted.wrap, receipts.wrap, notes.wrap);
  panel.setAttribute("aria-labelledby", "xray-title");

  let strippedBadge = null;

  // Focus moves only when the visitor opens the panel; an automatic open must not
  // pull focus away from the consent card they are answering.
  const setOpen = (open, { moveFocus = false } = {}) => {
    panel.hidden = !open;
    toggleBtn?.setAttribute("aria-expanded", String(open));
    if (open) toggleBtn?.classList.remove("attention");
    document.body.classList.toggle("xray-open", open);
    if (open && moveFocus) title.focus?.();
  };
  title.tabIndex = -1;
  closeBtn.addEventListener("click", () => {
    setOpen(false);
    toggleBtn?.focus();
  });
  toggleBtn?.addEventListener("click", () => setOpen(panel.hidden, { moveFocus: true }));
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      setOpen(false);
      toggleBtn?.focus();
    }
  });

  function render(model) {
    // 1. Stays in your browser
    const list = el("ul", "xray-list");
    for (const f of model.vault.fields) {
      const li = el("li", `xray-field-row${f.held ? " held" : ""}`);
      li.append(el("span", "", f.label), el("span", "xray-state", f.held ? "Held" : "Empty"));
      list.append(li);
    }
    stays.body.replaceChildren(
      el(
        "p",
        "drawer-note",
        model.vault.heldCount > 0
          ? `${model.vault.heldCount} private field${model.vault.heldCount === 1 ? "" : "s"} locked here. Policy: deny by default — forwarded to nobody.`
          : "Your private vault is empty. Policy: deny by default."
      ),
      list
    );

    // 2. Leaves your browser (plus where spoken audio was processed, when the mic was used)
    strippedBadge = null;
    const speechNote = model.speech ? el("p", "drawer-note", `Voice: ${model.speech.label}.`) : null;
    const aiNote = model.ai ? el("p", "xray-ai", `Conversation text → ${model.ai.label}`) : null;
    if (!model.outbound) {
      leaves.body.replaceChildren(
        ...[aiNote, el("p", "drawer-note", "Nothing has been prepared to leave yet."), speechNote].filter(Boolean)
      );
    } else {
      const parts = [
        el("pre", "consent-code", model.outbound.text),
        el("p", "drawer-note", `${model.outbound.charCount}/${model.outbound.limit} characters`),
      ];
      if (model.outbound.stripped.length > 0) {
        strippedBadge = el("p", "xray-stripped", `Stripped before sending: ${model.outbound.stripped.join(", ")}`);
        parts.push(strippedBadge);
      } else {
        parts.push(el("p", "xray-clean", "No personal data found in this request."));
      }
      if (speechNote) parts.push(speechNote);
      if (aiNote) parts.unshift(aiNote);
      leaves.body.replaceChildren(...parts);
    }

    // 3. Who was contacted
    if (model.contacts.length === 0) {
      contacted.body.replaceChildren(el("p", "drawer-note", "No website has been contacted yet."));
    } else {
      const log = el("ol", "xray-log");
      for (const c of model.contacts) {
        const li = el("li");
        li.append(
          el("span", "xray-host", c.host),
          el(
            "span",
            "xray-meta",
            `${formatTime(c.at)} · ${c.action} · ${c.requestChars} chars · personal data sent: ${c.personalDataSent}`
          )
        );
        log.append(li);
      }
      contacted.body.replaceChildren(log);
    }

    // 4. Receipts
    if (model.receipts.length === 0) {
      receipts.body.replaceChildren(el("p", "drawer-note", "No claims verified yet."));
    } else {
      const rl = el("ul", "xray-list");
      for (const r of model.receipts) {
        const li = el("li", "xray-field-row held");
        li.append(el("span", "", `${r.claimCode} · ${r.venueName}`), el("span", "xray-state", `integrity ${r.integrity}`));
        rl.append(li);
      }
      receipts.body.replaceChildren(rl);
    }
  }

  function pulseStripped() {
    if (!strippedBadge) return;
    strippedBadge.classList.remove("pulse");
    void strippedBadge.offsetWidth; // restart the animation
    strippedBadge.classList.add("pulse");
  }

  return {
    render,
    open: () => setOpen(true),
    close: () => setOpen(false),
    isOpen: () => !panel.hidden,
    pulseStripped,
  };
}
