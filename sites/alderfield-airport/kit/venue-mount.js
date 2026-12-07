// Boots the official Open Agentic Web browser runtime on a venue site.
// Keeps the page 100% functional even if the assistant fails to load.

export async function mountVenueAssistant(page, venueConfig, siteModuleUrl) {
  if (typeof window === "undefined") return null;

  const status = document.querySelector("#assistant-status");
  const siteBase = new URL("./", siteModuleUrl).href;

  try {
    const { boot } = await import(new URL("runtime/index.js", siteBase).href);
    const booted = await boot("#agent-app", {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });

    const defaultReview = booted.engine.onActionConfirm;
    booted.engine.onActionConfirm = async (items) => {
      const pageOrigin = new URL(document.URL).origin;
      const list = Array.isArray(items) ? items : [];
      const hasLocalClaim = list.some(
        (item) => item && item.origin === pageOrigin && item.action === "submit_local_claim"
      );

      if (hasLocalClaim && list.length > 1) {
        throw new Error(
          "submit_local_claim cannot be bundled with other actions and must be confirmed individually."
        );
      }

      if (list.length === 1 && hasLocalClaim) {
        const args = list[0].arguments || {};
        const check = page.store.checkClaimInputs(args);
        if (!check.ok) {
          throw new Error(check.reason);
        }
        const safeArgs = {
          candidateId: args.candidateId,
          claimantName: args.claimantName,
          claimantContact: args.claimantContact,
          secretAnswer: "[provided — hidden]",
        };
        return openConfirmDialog({
          title: `Submit claim to ${venueConfig.venueName}?`,
          sentence:
            "This verifies your secret answer against our private vault and issues a pickup claim receipt if matched.",
          details: {
            "Candidate ID": args.candidateId,
            "Claimant Name": args.claimantName,
            "Contact": args.claimantContact,
            "Secret Answer": "[provided — hidden]",
          },
          exact: `${list[0].action} on ${list[0].origin} (${list[0].effect})\n${JSON.stringify(safeArgs, null, 2)}`,
        });
      }

      return typeof defaultReview === "function" ? defaultReview(items) : false;
    };

    const needsKey =
      !booted.engine.mockLLM &&
      (!booted.engine.byokKey || booted.engine.byokKey === "demo");
    if (status) {
      status.textContent = needsKey
        ? "Assistant ready — add your AI key in settings below, or use the direct blind-search form above without a key."
        : `Connected to ${venueConfig.venueName}'s private vault.`;
    }
    if (!needsKey) {
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) {
        first.textContent = `I can check ${venueConfig.venueName}'s lost-and-found desk hours, run a blind search for your missing item, and help verify a claim.`;
      }
    }
    return booted.engine;
  } catch (err) {
    if (status) {
      status.textContent =
        "The assistant could not load. You can still use the blind search and claim form above directly.";
    }
    console.error("Venue assistant boot failed", err);
    return null;
  }
}

function openConfirmDialog({ title, sentence, details, exact }) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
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

    const tech = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Technical details";
    const pre = document.createElement("pre");
    pre.textContent = exact;
    tech.append(summary, pre);

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "btn-primary";
    okBtn.textContent = "Verify & Submit Claim";
    okBtn.addEventListener("click", () => dialog.close("confirm"));

    const noBtn = document.createElement("button");
    noBtn.type = "button";
    noBtn.className = "btn-secondary assistant-decline";
    noBtn.textContent = "Don't Submit";
    noBtn.addEventListener("click", () => dialog.close("decline"));

    const actions = document.createElement("div");
    actions.className = "form-actions";
    actions.append(okBtn, noBtn);

    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirm");
    });

    dialog.append(h2, p, dl, tech, actions);
    document.body.append(dialog);
    dialog.showModal();
  });
}
