# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary, for the competition:** judges of The Open Agentic Web Challenge, who watch a demo of under 2 minutes and score technology, design, impact and idea. They need to see the mechanism working within seconds.
- **Product user:** a traveler who lost something somewhere along a trip (airport, flight, hotel). They are stressed, often on a phone, and may speak Indonesian or English.
- **Venue staff:** lost-property desk staff at each venue. They log found items with a sealed secret question and see claims arrive.

## Product Purpose

The traveler files one report, by voice or text. Blanc asks every venue on the route to run a blind search of its own private vault. The traveler proves ownership inside the venue's own window. Success is a recovered item, with no personal data ever sent in a search.

## Positioning

Lost and found works across independent websites (separate origins) without a central database:

- Searches are blind, capped at 140 characters, and contain no PII.
- Ownership is checked by deterministic code with a 3-strike lockout.
- Only a non-personal claim code and a SHA-256 integrity digest come back.

## Operating Context

- **Four origins:**
  - Blanc hub
  - Alderfield Airport
  - Larkspur Air
  - Windbell Grand Hotel
  
  Each is its own origin. Locally they run on ports 8080 to 8083; in production each has its own `.pages.dev` site.
- **Two modes:**
  - The zero-key mode works without an API key.
  - The optional BYOK mode is driven by the official Open Agentic Web runtime.
- **Linked peer:** FlightRights Desk, a live agent run by another team, is linked as an escalation peer.

## Capabilities and Constraints

- **Voice input:** Web Speech with the chosen language (en-US or id-ID). Firefox falls back to typing.
- **Search flow:** grouped consent before any search, Privacy X-Ray panel, claim popup window with lockout, and receipts with a tamper test.
- **Code constraints:**
  - Zero npm dependencies.
  - DOM writes use `textContent` only.
  - Never patch `runtime/`.
- **Language:** UI and outbound text are in English.
- **Honest wording:** a digest proves integrity, never a "signature".
- **Demo data:** all venue data is fictional, and every venue must show a fictional-demo notice.

## Brand Commitments

- **Name:** Blanc, a nod to the detective Benoit Blanc; the product is the investigator.
- **Visual direction (pinned by Glenn, 2026-12-07):**
  - Apple product UI: simple, clean, elegant, still selling.
  - Minimal copy.
  - Venues share the system but keep their own accent so they read as separate origins.

## Evidence on Hand

- **Real:** sourced problem statistics in `docs/superpowers/specs/2026-12-03-blanc-design.md`.
- **Synthetic:** demo scenarios (gray backpack at Windbell WG-204; impostor lockout at Alderfield AF-102). They must be labelled as demo data.
- **Absent:** no testimonials, customers or partners exist; never fabricate them.

## Product Principles

1. Code decides, the model explains.
2. Nothing personal leaves the browser in a search.
3. Show the mechanism; don't describe it.
4. Every claim on screen must be literally true.

## Accessibility & Inclusion

- Keyboard and screen-reader operable.
- Respects reduced motion.
- 44px touch targets on phones.
- Typed fallback always available.
