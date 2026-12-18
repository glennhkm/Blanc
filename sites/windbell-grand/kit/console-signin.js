// Staff console sign-in: one-click demo account first, email and password below it.

import { el, fill, travelerViewUrl } from "./console-ui.js";

export const SIGNIN_LINE = "This is a sample staff page. Use the demo account to look around.";

/** Two letters for the venue mark: "Larkspur Air" -> "LA". */
export function venueInitials(name) {
  const words = String(name || "").split(/\s+/).filter((w) => /^[A-Za-z]/.test(w));
  return (words.slice(0, 2).map((w) => w[0]).join("") || "V").toUpperCase();
}

/**
 * Renders the sign-in card into root. Resolves when a session exists.
 * @param {HTMLElement} root
 * @param {{ api: object, venueConfig: object, message?: string }} options
 */
export function renderSignIn(root, { api, venueConfig, message = "" }) {
  return new Promise((resolve) => {
    const status = el("p", { class: "signin-error", role: "alert", hidden: !message }, message);
    const demoBtn = el("button", { class: "c-btn primary large block", type: "button" }, "Continue as demo staff");
    const email = el("input", { class: "c-input", type: "email", name: "email", autocomplete: "username", required: true, maxlength: 120 });
    const password = el("input", { class: "c-input", type: "password", name: "password", autocomplete: "current-password", required: true, maxlength: 200 });
    const submit = el("button", { class: "c-btn large block", type: "submit" }, "Sign in");

    const busy = (on) => {
      demoBtn.disabled = on;
      submit.disabled = on;
    };
    const fail = (res) => {
      busy(false);
      status.hidden = false;
      status.textContent = res?.reason || `${venueConfig.venueName} could not be reached right now.`;
    };

    demoBtn.addEventListener("click", async () => {
      busy(true);
      demoBtn.textContent = "Signing in…";
      const res = await api.signInDemo();
      demoBtn.textContent = "Continue as demo staff";
      if (res?.ok) resolve(res);
      else fail(res);
    });

    const form = el(
      "form",
      { class: "signin-form", novalidate: true },
      el("label", { class: "c-field" }, el("span", {}, "Email"), email),
      el("label", { class: "c-field" }, el("span", {}, "Password"), password),
      submit
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!email.value.trim() || !password.value) {
        fail({ reason: "Enter your email and password." });
        return;
      }
      busy(true);
      const res = await api.signIn({ email: email.value.trim(), password: password.value });
      password.value = "";
      if (res?.ok) resolve(res);
      else fail(res);
    });

    document.title = `Sign in · ${venueConfig.venueName} lost property`;
    fill(
      root,
      el(
        "main",
        { class: "signin" },
        el(
          "div",
          { class: "signin-card" },
          el("span", { class: "venue-mark", "aria-hidden": "true" }),
          el("h1", {}, venueConfig.venueName),
          el("p", { class: "lede" }, "Lost property desk"),
          status,
          demoBtn,
          el("div", { class: "signin-or" }, "or sign in"),
          form,
          el("p", { class: "signin-note" }, SIGNIN_LINE)
        ),
        el(
          "p",
          { class: "signin-foot" },
          `${venueConfig.venueName} is a fictional demo venue.`,
          travelerLink(venueConfig)
        )
      )
    );
    demoBtn.focus();
  });
}

/** " Traveler view" link to Blanc, or nothing when the config names no Blanc origin. */
function travelerLink(venueConfig) {
  const href = travelerViewUrl(venueConfig);
  return href
    ? [" ", el("a", { class: "persona-link", href, target: "_blank", rel: "noopener noreferrer" }, "Traveler view")]
    : null;
}
