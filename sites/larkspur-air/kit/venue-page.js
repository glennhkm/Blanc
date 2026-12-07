// Staff Lost & Found Vault Console controller for Blanc-compatible venue origins.
// Displays private staff inventory, lets staff log new found items into the vault (live-discoverable by Blanc),
// and auto-updates status when a traveler verifies ownership in the venue's cross-origin popup.

import { ITEM_CATEGORIES } from "../protocol/schema.js";
import { VenueStore } from "./venue-store.js";

function el(doc, tag, text = "", className = "") {
  const node = doc.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export class VenuePage {
  constructor(config) {
    this.config = config;
    this.store = new VenueStore(config);
    this.lastReceipt = null;
    this.doc = null;
  }

  mount(doc = document) {
    this.doc = doc;
    this.populateCategorySelect();
    this.renderVenueFacts();
    this.renderInventory();
    this.bindIntakeForm();
    this.bindResetButton();
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (ev) => {
        if (ev.key === this.store.staffItemsKey || ev.key === this.store.claimedStorageKey) {
          this.renderInventory();
        }
      });
    }
    return this;
  }

  renderVenueFacts() {
    if (!this.doc) return;
    const info = this.store.getPublicInfo();
    const map = {
      "venue-desk": info.pickupDesk,
      "venue-hours": info.pickupHours,
      "venue-phone": info.contactPhone,
      "venue-retention": `${info.retentionDays} days`,
      "venue-location": info.location,
      "venue-lockout":
        info.lockoutPersistence === "origin-storage"
          ? "3 tries, kept in this site's storage (survives popup reopen)"
          : "3 tries, this page only (browser storage unavailable)",
    };
    for (const [id, text] of Object.entries(map)) {
      const node = this.doc.getElementById(id);
      if (node) node.textContent = text;
    }
  }

  populateCategorySelect() {
    if (!this.doc) return;
    const select = this.doc.getElementById("intake-category");
    if (!select) return;
    select.replaceChildren();
    for (const cat of ITEM_CATEGORIES) {
      const opt = this.doc.createElement("option");
      opt.value = cat;
      opt.textContent = cat.charAt(0).toUpperCase() + cat.slice(1);
      select.append(opt);
    }
  }

  renderInventory() {
    if (!this.doc) return;
    const items = this.store.getStaffInventory();
    const inVaultCount = items.filter((it) => it.status === "in_vault").length;
    const claimedCount = items.filter((it) => it.status === "claimed").length;

    const setMetric = (id, val) => {
      const node = this.doc.getElementById(id);
      if (node) node.textContent = String(val);
    };
    setMetric("metric-total", items.length);
    setMetric("metric-sealed", inVaultCount);
    setMetric("metric-claimed", claimedCount);

    const list = this.doc.getElementById("vault-inventory-list");
    if (!list) return;
    list.replaceChildren();

    for (const item of items) {
      const row = el(
        this.doc,
        "article",
        "",
        `vault-item${item.status === "claimed" ? " is-claimed" : ""}`
      );

      const head = el(this.doc, "div", "", "vault-item-head");
      const titleWrap = el(this.doc, "div", "", "vault-item-id-group");
      titleWrap.append(
        el(this.doc, "strong", item.candidateId, "vault-id"),
        el(this.doc, "span", `${item.colors.join(" / ")} ${item.category}`, "vault-title")
      );
      if (item.isCustom) {
        titleWrap.append(el(this.doc, "span", "New", "tag-new"));
      }

      const statusBadge = el(
        this.doc,
        "span",
        item.status === "claimed" ? `Claimed · ${item.claimCode || "verified"}` : "Sealed",
        item.status === "claimed" ? "status-tag claimed" : "status-tag sealed"
      );
      head.append(titleWrap, statusBadge);

      const meta = el(
        this.doc,
        "p",
        `${item.foundDate} · ${item.venueDesk}${item.keywords.length ? ` · ${item.keywords.join(", ")}` : ""}`,
        "muted small vault-meta"
      );
      const challenge = el(
        this.doc,
        "p",
        `“${item.challengePrompt}”`,
        "vault-challenge"
      );
      const note = el(
        this.doc,
        "p",
        item.staffNotes ? `Staff note (private): ${item.staffNotes}` : "Answer sealed on this website.",
        "muted small vault-note"
      );

      row.append(head, meta, challenge, note);
      list.append(row);
    }
  }

  bindIntakeForm() {
    if (!this.doc) return;
    const form = this.doc.getElementById("staff-intake-form");
    const feedback = this.doc.getElementById("intake-feedback");
    if (!form) return;

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const res = this.store.addStaffItem({
        category: form.elements.category?.value,
        color: form.elements.color?.value,
        keywords: form.elements.keywords?.value,
        foundDate: form.elements.foundDate?.value,
        venueDesk: form.elements.venueDesk?.value,
        challengePrompt: form.elements.challengePrompt?.value,
        secretAnswer: form.elements.secretAnswer?.value,
        staffNotes: form.elements.staffNotes?.value,
      });

      if (!res.ok) {
        if (feedback) {
          feedback.textContent = res.reason;
          feedback.className = "field-error";
          feedback.hidden = false;
        }
        form.elements[res.field]?.focus();
        return;
      }

      form.reset();
      if (feedback) {
        feedback.textContent = `Sealed ${res.item.candidateId}. Blanc can find it now.`;
        feedback.className = "intake-ok";
        feedback.hidden = false;
      }
      this.renderInventory();
    });
  }

  bindResetButton() {
    if (!this.doc) return;
    const btn = this.doc.getElementById("reset-vault-btn");
    if (!btn) return;
    btn.addEventListener("click", () => {
      this.store.resetDemoVaultState();
      const feedback = this.doc.getElementById("intake-feedback");
      if (feedback) {
        feedback.textContent = "Demo vault reset.";
        feedback.className = "muted small";
        feedback.hidden = false;
      }
      this.renderInventory();
    });
  }

  onClaimIssued(receipt) {
    this.lastReceipt = receipt;
    if (!this.doc) return;
    this.renderInventory();
    const receiptBox = this.doc.getElementById("receipt-panel");
    if (!receiptBox || !receipt?.payload) return;
    receiptBox.replaceChildren(
      el(this.doc, "h2", "Latest claim"),
      el(this.doc, "p", receipt.payload.claimCode, "claim-code"),
      el(this.doc, "p", `${receipt.payload.candidateId} · ${receipt.payload.pickupDesk}`),
      el(this.doc, "p", `SHA-256: ${receipt.receiptHash}`, "hash-line")
    );
    receiptBox.hidden = false;
  }
}

export function initVenuePage(config) {
  const page = new VenuePage(config);
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => page.mount(document), { once: true });
    } else {
      page.mount(document);
    }
  }
  return page;
}
