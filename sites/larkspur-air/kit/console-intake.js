// Log item: a found item with a photo and a sealed ownership question. Blanc can find it at once.

import { ITEM_CATEGORIES } from "../protocol/schema.js";
import { el, encodeWebp, fill, icon } from "./console-ui.js";

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const today = () => new Date().toISOString().slice(0, 10);

function field(label, input, hint = "") {
  return el("label", { class: "c-field" }, el("span", {}, label), input, hint ? el("small", { class: "hint" }, hint) : null);
}

export function renderIntake({ api, venueConfig }) {
  const f = {
    title: el("input", { class: "c-input", name: "title", maxlength: 60, placeholder: "e.g. Navy hardshell carry-on" }),
    category: el("select", { class: "c-select", name: "category", required: true }, el("option", { value: "" }, "Choose…"), ITEM_CATEGORIES.map((c) => el("option", { value: c }, cap(c)))),
    color: el("input", { class: "c-input", name: "color", maxlength: 80, required: true, placeholder: "e.g. navy, silver" }),
    keywords: el("input", { class: "c-input", name: "keywords", maxlength: 120, placeholder: "e.g. hardshell spinner" }),
    foundDate: el("input", { class: "c-input", name: "foundDate", type: "date", required: true, value: today(), max: today() }),
    challengePrompt: el("input", { class: "c-input", name: "challengePrompt", maxlength: 180, required: true, placeholder: "e.g. What tag is looped on the handle?" }),
    secretAnswer: el("input", { class: "c-input", name: "secretAnswer", maxlength: 100, required: true, autocomplete: "off", placeholder: "e.g. blue whale" }),
    internalDescription: el("input", { class: "c-input", name: "internalDescription", maxlength: 200, placeholder: "Details only staff should see" }),
    staffNotes: el("input", { class: "c-input", name: "staffNotes", maxlength: 140, placeholder: "e.g. Shelf B2" }),
  };
  const photoInput = el("input", { type: "file", accept: "image/*", class: "file-input", id: "intake-photo" });
  const preview = el("div", { class: "photo intake-photo" }, icon("photo"), el("span", { class: "photo-hint" }, "Add a photo"));
  const photoState = { value: null, url: "" };
  const photoMsg = el("p", { class: "hint", role: "status" }, "Staff see the photo; Blanc and travelers never do.");
  const err = el("p", { class: "form-error", role: "alert", hidden: true });
  const submit = el("button", { class: "c-btn primary large", type: "submit" }, "Seal and log item");
  const result = el("div", { "aria-live": "polite" });

  photoInput.addEventListener("change", async () => {
    const file = photoInput.files?.[0];
    if (!file) return;
    photoMsg.textContent = "Preparing the photo…";
    submit.disabled = true;
    const out = await encodeWebp(file);
    submit.disabled = false;
    if (out.ok === false) {
      photoState.value = null;
      photoMsg.textContent = out.reason;
      return;
    }
    photoState.value = out;
    if (photoState.url) URL.revokeObjectURL(photoState.url);
    photoState.url = URL.createObjectURL(file);
    fill(preview, el("img", { src: photoState.url, alt: "" }));
    photoMsg.textContent = `${out.width} × ${out.height}, ${Math.round((out.base64.length * 3) / 4 / 1024)} KB WebP. Staff only.`;
  });

  const form = el(
    "form",
    { class: "intake", novalidate: true },
    el(
      "div",
      { class: "intake-photo-col" },
      el("label", { for: "intake-photo", class: "photo-pick" }, preview),
      photoInput,
      el("label", { for: "intake-photo", class: "c-btn" }, "Choose photo"),
      photoMsg
    ),
    el(
      "div",
      { class: "intake-fields" },
      el(
        "fieldset",
        {},
        el("legend", {}, "What was found"),
        el("div", { class: "field-grid" }, field("Title", f.title, "Shown to staff; Blanc sees only category and color."), field("Category", f.category), field("Colors", f.color, "Up to 4, comma separated."), field("Keywords", f.keywords), field("Found on", f.foundDate), field("Shelf or note", f.staffNotes))
      ),
      el(
        "fieldset",
        {},
        el("legend", {}, "Sealed ownership check"),
        el("p", { class: "hint" }, "Ask about a detail only the owner would know and the photo does not show. Two details, such as a color and an animal, are much harder to guess than one."),
        el("div", { class: "field-grid one" }, field("Question for the traveler", f.challengePrompt), field("Answer (sealed)", f.secretAnswer, "Checked by code. Hidden until a staff member presses Reveal."), field("Staff-only description", f.internalDescription))
      ),
      err,
      el("div", { class: "form-actions" }, submit),
      result
    )
  );

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.hidden = true;
    for (const input of Object.values(f)) input.removeAttribute("aria-invalid");
    submit.disabled = true;
    submit.textContent = "Sealing…";
    const body = Object.fromEntries(Object.entries(f).map(([k, input]) => [k, input.value]));
    if (photoState.value) body.photo = { mime: "image/webp", base64: photoState.value.base64, width: photoState.value.width, height: photoState.value.height };
    const res = await api.createItem(body);
    submit.disabled = false;
    submit.textContent = "Seal and log item";
    if (!res?.ok) {
      err.hidden = false;
      err.textContent = res?.reason || `${venueConfig.venueName} could not be reached right now.`;
      const bad = res?.field === "photo" ? photoInput : f[res?.field];
      bad?.setAttribute("aria-invalid", "true");
      bad?.focus();
      return;
    }
    const id = res.item.candidateId;
    form.reset();
    f.foundDate.value = today();
    photoState.value = null;
    fill(preview, icon("photo"), el("span", { class: "photo-hint" }, "Add a photo"));
    photoMsg.textContent = "Staff see the photo; Blanc and travelers never do.";
    fill(result, el("div", { class: "success" }, el("p", {}, el("strong", {}, `${id} is sealed.`), " Blanc can find it in a blind search now."), el("a", { class: "c-btn", href: `#/items/${encodeURIComponent(id)}` }, "Open item")));
  });

  return el(
    "section",
    {},
    el("div", { class: "page-head" }, el("div", {}, el("h1", {}, "Log item"), el("p", {}, `Found at ${venueConfig.pickupDesk || venueConfig.venueName}`))),
    form
  );
}
