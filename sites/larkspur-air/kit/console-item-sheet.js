// Item sheet: opens from its card on the right (bottom on phones) and closes back to it.
// Secret answer and internal description stay hidden until Reveal, which is logged.

import { el, encodeWebp, fill, formatDate, formatTime, icon, statusPill } from "./console-ui.js";
import { photoBlock } from "./console-catalog.js";

export const SAMPLE_LINE = "Sample item: stays claimable for the demo";

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const VIA = { online: "Claimed online via Blanc", desk: "Claimed at the desk", sample: "Sample claim" };

/** @returns {{ scrim: HTMLElement, panel: HTMLElement, open(id: string): void, close(opts?: { silent?: boolean }): void }} */
export function createItemSheet(ctx) {
  const { api, siteBase } = ctx;
  const idLabel = el("span", { class: "mono" }, "");
  const pillSlot = el("span", {});
  const closeBtn = el("button", { class: "icon-btn", type: "button", "aria-label": "Close" }, icon("close"));
  const body = el("div", { class: "sheet-body" });
  const foot = el("div", { class: "sheet-foot" });
  const panel = el(
    "aside",
    { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "Item", hidden: true },
    el("div", { class: "sheet-head" }, idLabel, pillSlot, el("span", { class: "spacer" }), closeBtn),
    body,
    foot
  );
  const scrim = el("div", { class: "scrim", hidden: true });

  let openId = "";
  let seq = 0;
  let hideTimer = 0;

  function close({ silent = false } = {}) {
    if (!openId) return;
    const id = openId;
    openId = "";
    document.body.classList.remove("sheet-open");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!openId) {
        panel.hidden = true;
        scrim.hidden = true;
      }
    }, 400);
    for (const c of document.querySelectorAll(".card[aria-current]")) c.removeAttribute("aria-current");
    if (!silent) {
      history.pushState(null, "", "#/catalog");
      dispatchEvent(new HashChangeEvent("hashchange"));
    }
    const card = document.querySelector(`.card[data-id="${CSS.escape(id)}"], .row-link[data-id="${CSS.escape(id)}"]`);
    if (card && typeof card.focus === "function") card.focus({ preventScroll: false });
  }

  closeBtn.addEventListener("click", () => close());
  scrim.addEventListener("click", () => close());
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });

  function markCard(id) {
    for (const c of document.querySelectorAll(".card[aria-current]")) c.removeAttribute("aria-current");
    const card = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    if (card) {
      card.setAttribute("aria-current", "true");
      panel.style.setProperty("--origin-y", `${card.getBoundingClientRect().top}px`);
    }
  }

  function open(id) {
    const same = id === openId;
    openId = id;
    clearTimeout(hideTimer);
    panel.hidden = false;
    scrim.hidden = false;
    markCard(id);
    if (!same) {
      idLabel.textContent = id;
      fill(pillSlot);
      fill(body, el("p", { class: "muted state" }, "Loading…"));
      fill(foot);
      requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add("sheet-open")));
      closeBtn.focus({ preventScroll: true });
      load(id);
    }
  }

  async function load(id) {
    const mine = ++seq;
    const res = await api.item(id);
    if (mine !== seq || openId !== id) return;
    if (!res?.ok) {
      fill(body, el("p", { class: "state error" }, res?.reason || "This item could not load."));
      return;
    }
    draw(res.item);
  }

  function draw(item) {
    panel.setAttribute("aria-label", item.title || item.candidateId);
    fill(pillSlot, statusPill(item.status));
    const answer = el("span", { class: "a" }, "Answer hidden");
    const internal = el("p", { class: "muted internal", hidden: true });
    const revealBtn = el("button", { class: "c-btn", type: "button" }, "Reveal");
    revealBtn.addEventListener("click", async () => {
      revealBtn.disabled = true;
      const r = await api.reveal(item.candidateId);
      if (!r?.ok) {
        revealBtn.disabled = false;
        answer.textContent = r?.reason || "The answer could not be revealed.";
        return;
      }
      answer.textContent = `Answer: ${r.secretAnswer}`;
      answer.classList.add("shown");
      if (r.internalDescription) {
        internal.hidden = false;
        internal.textContent = `Staff description: ${r.internalDescription}`;
      }
      revealBtn.remove();
    });

    const locked = item.attempts.some((a) => a.locked);
    const unlockBtn = locked
      ? el("button", { class: "c-btn quiet", type: "button", onclick: async (e) => {
          e.currentTarget.disabled = true;
          const r = await api.unlock(item.candidateId);
          if (r?.ok) load(item.candidateId);
        } }, "Unlock")
      : null;

    const claimRows = item.claims.map((c) =>
      el(
        "div",
        { class: "row" },
        el(
          "span",
          { class: "grow" },
          el("span", {}, c.claimantName, " · ", c.claimantContact),
          el("small", {}, `${c.claimCode} · ${VIA[c.via] || c.via} · ${formatTime(c.issuedAt)}`),
          c.handedOverAt ? el("small", {}, `Handed over ${formatTime(c.handedOverAt)}`) : null
        ),
        c.handedOverAt
          ? statusPill("handed_over")
          : el("button", { class: "c-btn", type: "button", onclick: async (e) => {
              e.currentTarget.disabled = true;
              const r = await api.handover(item.candidateId, c.claimCode);
              if (r?.ok) {
                load(item.candidateId);
                ctx.refresh?.();
              } else {
                e.currentTarget.disabled = false;
                e.currentTarget.textContent = "Try again";
              }
            } }, "Mark handed over")
      )
    );

    fill(
      body,
      photoBlock(item, siteBase),
      el("h2", {}, item.title || item.candidateId),
      el("p", { class: "sub" }, item.isSeed ? SAMPLE_LINE : `Logged ${formatTime(item.createdAt)}`),
      el(
        "dl",
        { class: "facts" },
        el("dt", {}, "Category"), el("dd", {}, cap(item.category)),
        el("dt", {}, "Colors"), el("dd", {}, item.colors.map(cap).join(", ")),
        item.keywords.length ? [el("dt", {}, "Keywords"), el("dd", {}, item.keywords.join(", "))] : null,
        el("dt", {}, "Found"), el("dd", {}, formatDate(item.foundDate)),
        el("dt", {}, "Desk"), el("dd", {}, item.venueDesk),
        item.staffNotes ? [el("dt", {}, "Notes"), el("dd", {}, item.staffNotes)] : null
      ),
      el(
        "div",
        { class: "section" },
        el("h3", {}, "Ownership question"),
        el("div", { class: "secret" }, el("p", {}, el("span", { class: "q" }, item.challengePrompt), answer), revealBtn),
        internal
      ),
      el(
        "div",
        { class: "section" },
        el("div", { class: "section-head" }, el("h3", {}, "Claim attempts"), unlockBtn),
        item.attempts.length
          ? el(
              "div",
              { class: "rows" },
              item.attempts.map((a) =>
                el(
                  "div",
                  { class: "row" },
                  el("span", { class: "grow" }, a.who, el("small", {}, `${a.attempts} of 3 wrong · ${formatTime(a.lastAttemptAt)}`)),
                  a.locked ? statusPill("locked") : statusPill("open", "Open")
                )
              )
            )
          : el("p", { class: "muted state" }, "No wrong answers so far.")
      ),
      el("div", { class: "section" }, el("h3", {}, "Claims"), claimRows.length ? el("div", { class: "rows" }, claimRows) : el("p", { class: "muted state" }, "No claims yet.")),
      item.history.length
        ? el(
            "div",
            { class: "section" },
            el("h3", {}, "History"),
            el("ol", { class: "feed" }, item.history.map((h) => el("li", {}, el("span", { class: "feed-what" }, h.kind.replace(/_/g, " ")), el("span", { class: "feed-when" }, [h.staff, formatTime(h.at)].filter(Boolean).join(" · ")))))
          )
        : null
    );

    // Sample items stay claimable for every judge, whatever their latest claim shows.
    const claimable = item.isSeed || item.status === "stored";
    fill(
      foot,
      el("button", { class: "c-btn", type: "button", onclick: () => editItem(item) }, "Edit"),
      claimable
        ? el("button", { class: "c-btn primary", type: "button", onclick: () => deskClaim(item) }, "Claim at the desk")
        : el("p", { class: "muted foot-note" }, item.status === "handed_over" ? "This item has been handed over." : "This item already has a claim.")
    );
  }

  /** Edit the photo, title and staff notes. What the blind search reads and the sealed question stay as logged. */
  function editItem(item) {
    const title = el("input", { class: "c-input", name: "title", maxlength: 60, required: true, value: item.title || "" });
    const notes = item.staffNotes === null ? null : el("input", { class: "c-input", name: "staffNotes", maxlength: 140, value: item.staffNotes || "" });
    const photoInput = el("input", { type: "file", accept: "image/*", class: "file-input", id: "edit-photo" });
    const preview = el("div", { class: "edit-photo-preview" }, photoBlock(item, siteBase));
    const photo = { value: null, remove: false, url: "" };
    const photoMsg = el("p", { class: "hint", role: "status" }, item.photoId ? "Staff see the photo; Blanc and travelers never do." : "No photo yet.");
    const removeBtn = el("button", { class: "c-btn quiet", type: "button", hidden: !item.photoId }, "Remove photo");
    const err = el("p", { class: "form-error", role: "alert", hidden: true });
    const save = el("button", { class: "c-btn primary", type: "submit" }, "Save changes");
    const cancel = el("button", { class: "c-btn", type: "button", onclick: () => load(item.candidateId) }, "Cancel");

    photoInput.addEventListener("change", async () => {
      const file = photoInput.files?.[0];
      if (!file) return;
      photoMsg.textContent = "Preparing the photo…";
      save.disabled = true;
      const out = await encodeWebp(file);
      save.disabled = false;
      if (out.ok === false) {
        photoMsg.textContent = out.reason;
        return;
      }
      photo.value = out;
      photo.remove = false;
      if (photo.url) URL.revokeObjectURL(photo.url);
      photo.url = URL.createObjectURL(file);
      fill(preview, el("div", { class: "photo" }, el("img", { src: photo.url, alt: "" })));
      photoMsg.textContent = `${out.width} × ${out.height}, ${Math.round((out.base64.length * 3) / 4 / 1024)} KB WebP. Saved when you press Save changes.`;
      removeBtn.hidden = false;
    });
    removeBtn.addEventListener("click", () => {
      photo.value = null;
      photo.remove = Boolean(item.photoId);
      photoInput.value = "";
      fill(preview, el("div", { class: "photo" }, icon("photo")));
      photoMsg.textContent = item.photoId ? "The photo will be removed when you press Save changes." : "No photo yet.";
      removeBtn.hidden = true;
    });

    const form = el(
      "form",
      { class: "desk-claim edit-item", novalidate: true },
      el("h3", {}, "Edit item"),
      el("p", { class: "muted" }, "Category, colors, keywords, the found date and the ownership question stay as logged, so Blanc's search keeps finding this item."),
      preview,
      el("div", { class: "edit-photo-actions" }, photoInput, el("label", { for: "edit-photo", class: "c-btn" }, item.photoId ? "Replace photo" : "Add photo"), removeBtn),
      photoMsg,
      el("label", { class: "c-field" }, el("span", {}, "Title"), title),
      notes ? el("label", { class: "c-field" }, el("span", {}, "Shelf or note"), notes) : null,
      err,
      el("div", { class: "form-actions" }, cancel, save)
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.hidden = true;
      title.removeAttribute("aria-invalid");
      const edit = { title: title.value };
      if (notes) edit.staffNotes = notes.value;
      if (photo.value) edit.photo = { mime: "image/webp", base64: photo.value.base64, width: photo.value.width, height: photo.value.height };
      else if (photo.remove) edit.removePhoto = true;
      save.disabled = true;
      save.textContent = "Saving…";
      const res = await api.editItem(item.candidateId, edit);
      save.disabled = false;
      save.textContent = "Save changes";
      if (!res?.ok) {
        err.hidden = false;
        err.textContent = res?.reason || "The changes could not be saved.";
        const bad = res?.field === "photo" ? photoInput : res?.field === "title" ? title : null;
        bad?.setAttribute("aria-invalid", "true");
        bad?.focus();
        return;
      }
      if (photo.url) URL.revokeObjectURL(photo.url);
      load(item.candidateId);
      ctx.refresh?.();
    });
    fill(body, form);
    fill(foot);
    title.focus();
  }

  function deskClaim(item) {
    const fields = {
      secretAnswer: el("input", { class: "c-input", name: "secretAnswer", autocomplete: "off", maxlength: 100, required: true }),
      claimantName: el("input", { class: "c-input", name: "claimantName", autocomplete: "off", maxlength: 80, required: true }),
      claimantContact: el("input", { class: "c-input", name: "claimantContact", autocomplete: "off", maxlength: 120, required: true }),
    };
    const err = el("p", { class: "form-error", role: "alert", hidden: true });
    const submit = el("button", { class: "c-btn primary", type: "submit" }, "Check answer and issue claim");
    const cancel = el("button", { class: "c-btn", type: "button", onclick: () => load(item.candidateId) }, "Cancel");
    const form = el(
      "form",
      { class: "desk-claim", novalidate: true },
      el("h3", {}, "Claim at the desk"),
      el("p", { class: "muted" }, `Ask the traveler: ${item.challengePrompt} Three wrong answers lock this item.`),
      el("label", { class: "c-field" }, el("span", {}, "Traveler's answer"), fields.secretAnswer),
      el("label", { class: "c-field" }, el("span", {}, "Traveler's name"), fields.claimantName),
      el("label", { class: "c-field" }, el("span", {}, "Email or phone"), fields.claimantContact),
      err,
      el("div", { class: "form-actions" }, cancel, submit)
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      submit.disabled = true;
      for (const f of Object.values(fields)) f.removeAttribute("aria-invalid");
      const res = await api.deskClaim({
        candidateId: item.candidateId,
        secretAnswer: fields.secretAnswer.value,
        claimantName: fields.claimantName.value,
        claimantContact: fields.claimantContact.value,
      });
      submit.disabled = false;
      if (!res?.ok) {
        err.hidden = false;
        err.textContent = res?.reason || "The claim could not be issued.";
        fields[res?.field]?.setAttribute("aria-invalid", "true");
        fields[res?.field]?.focus();
        if (res?.locked) {
          for (const input of Object.values(fields)) input.disabled = true;
          submit.hidden = true;
          cancel.textContent = "Back to the item";
          cancel.focus();
        }
        return;
      }
      fill(
        body,
        el(
          "div",
          { class: "issued" },
          el("h2", {}, "Claim issued"),
          el("p", { class: "muted" }, "Give the traveler this code. Hand the item over when they are ready."),
          el("p", { class: "claim-code mono" }, res.publicReceipt.claimCode),
          el("p", { class: "muted small-print" }, `SHA-256 integrity digest ${res.publicReceipt.receiptHash.slice(0, 16)}…`)
        )
      );
      fill(foot, el("button", { class: "c-btn primary", type: "button", onclick: () => load(item.candidateId) }, "Back to the item"));
      ctx.refresh?.();
    });
    fill(body, form);
    fill(foot);
    fields.secretAnswer.focus();
  }

  return { scrim, panel, open, close };
}
