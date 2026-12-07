---
version: 1
slug: "sites-blanc-index-html"
primary_target: "sites/blanc/index.html"
related_targets: ["shared/venue-kit/venue-styles.css"]
---

Scope: Blanc hub (sites/blanc) plus shared venue kit used by the three venue origins. Mode: Persuade (hub first viewport, judged in a <2 min demo) over an Operate flow (report, consent, match, claim). Venue pages: Operate.

Audience/job: judges must grasp "speak once, three independent origins searched blind, prove it in the venue's own window" within seconds; travelers must finish a report fast.

Constraints: keep every id, behavior and security claim; textContent-only DOM; no runtime patch; zero deps; copy short, technical detail moved to X-Ray / dialog.

## Direction contract

THESIS: One question, one button. The hub refuses the chatbot-dashboard default (chip rows, colored alert boxes, badges everywhere) and behaves like an Apple product page that is also the product: a huge quiet headline, a single glowing mic, and the route of three venues drawn live underneath.

OWN-WORLD: Apple light/dark system. Ground #fbfbfd / #000, ink #1d1d1f / #f5f5f7, secondary #6e6e73 / #a1a1a6, one accent amber #f5a524 / #ffb020 with dark ink on it (changed from Apple blue by Glenn, 2026-12-07). SF Pro via the system stack, tight tracking on display. Frosted nav and composer (backdrop blur), 18-22px radii, hairline separators, iOS grouped lists for consent and venues, iMessage bubbles, Wallet-pass receipt. Status color only as small dots. Venues keep their own accent tint.

STORY: The visitor reads "Lost something?", sees the three stops it will ask, taps the mic or a sample, reviews exactly the 140-char text in a grouped list, watches each stop resolve, then verifies in the venue window and gets a pass-like receipt.

FIRST VIEWPORT: Frosted 52px nav (wordmark left; Venues, Privacy, AI right). Centered: display headline ~58px desktop / 34px phone, one-line subhead, 76px amber mic button, language control beneath as a quiet inline select, a route row of three venue nodes connected by a hairline (airport → airline → hotel) with origin hosts, then sample prompts as text links. Composer pill floats at the bottom; primary action = mic.

FORM: Apple product page + iOS Messages/Settings vocabulary. seed: none (pinned) — "saya ingin tampilannya bertema seperti ui produk-produk apple".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
