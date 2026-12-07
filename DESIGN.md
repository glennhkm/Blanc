---
name: Blanc
description: Lost something? Just say it. A quiet, Apple-style system shared by the hub and three venue websites.
colors:
  ground: "#fbfbfd"
  ground-dark: "#000000"
  venue-ground: "#f5f5f7"
  surface: "#ffffff"
  surface-dark: "#1c1c1e"
  fill: "#f5f5f7"
  fill-strong: "#e8e8ed"
  bubble: "#e9e9eb"
  ink: "#1d1d1f"
  ink-secondary: "#6e6e73"
  ink-tertiary: "#737378"
  ink-dark: "#f5f5f7"
  accent-amber: "#f5a524"
  accent-amber-dark: "#ffb020"
  link: "#a15c00"
  status-green: "#34c759"
  status-orange: "#ff9f0a"
  status-red: "#ff3b30"
  pass: "#1d1d1f"
  venue-alderfield-indigo: "#4f4bd6"
  venue-larkspur-ember: "#c4410f"
  venue-windbell-green: "#1f7a3a"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Display, Segoe UI, Helvetica Neue, sans-serif"
    fontSize: "clamp(34px, 5.2vw, 58px)"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.028em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Display, Segoe UI, Helvetica Neue, sans-serif"
    fontSize: "clamp(36px, 5vw, 56px)"
    fontWeight: 700
    lineHeight: 1.07
    letterSpacing: "-0.025em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Display, Segoe UI, Helvetica Neue, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Segoe UI, Helvetica Neue, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.47
    letterSpacing: "-0.012em"
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Segoe UI, Helvetica Neue, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.38
    letterSpacing: "-0.01em"
  code:
    fontFamily: "ui-monospace, SF Mono, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "12px"
rounded:
  sm: "10px"
  md: "14px"
  lg: "22px"
  pill: "999px"
spacing:
  gutter: "16px"
  card: "22px"
  section: "48px"
components:
  button-primary:
    backgroundColor: "{colors.accent-amber}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.fill-strong}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "44px"
  mic-button:
    backgroundColor: "{colors.accent-amber}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    size: "76px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "22px"
  bubble-user:
    backgroundColor: "{colors.accent-amber}"
    textColor: "{colors.ink}"
    rounded: "20px"
  bubble-bot:
    backgroundColor: "{colors.bubble}"
    textColor: "{colors.ink}"
    rounded: "20px"
  receipt-pass:
    backgroundColor: "{colors.pass}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.lg}"
  input:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: "44px"
---

# Blanc design system

## Overview

The Creative North Star is **one question, one button**. Blanc reads like an Apple product page that is also the product: a large, quiet headline, one amber mic button, and the route of three independent websites drawn live underneath. Copy is written for a real traveler: plain words ("places", "Ask all 3", "Good news", "Your claim code"), no origins, hosts, character counts or hashes on the main path. Technical proof lives one level deeper: the Privacy X-Ray panel, the "Places" sheet, "Receipt details" on the pass, and the "For venues" dialog. Light and dark both follow the system setting.

## Colors

- **Grounds:** neutral, with one amber accent (`accent-amber`, yellow leaning orange) for the primary action, links and the user's own bubbles. Text on amber is dark ink (`#1d1d1f`), never white; links use the deeper `link` amber so they pass 4.5:1. Every component (example pills, field, cards, pills, grouped lists) carries a 1px hairline edge (`--line`) so its boundary reads at a glance.
- **Status:** shown only as small dots and short words:
  - green = match or verified;
  - orange = waiting or searching;
  - red = removed, error or tampering.
- **Venue identity:** each venue website keeps its own accent (Alderfield indigo, Larkspur ember, Windbell green) as a small square mark and as its primary-button color. Never use a venue accent on the hub.
- **Contrast:** tertiary text is `#737378` in light mode so small labels pass 4.5:1.

## Typography

- **Font:** the system stack, which is SF Pro on Apple devices.
- **Tracking:** gets tighter as size grows, from -0.022em on display type to -0.01em on labels.
- **Hierarchy:** built from size and weight. The second headline line is set in tertiary gray, not with a gradient.
- **Monospace:** only for origins, codes and digests.

## Layout

- **Hub:** a single centered column (720px); the composer floats at the bottom.
- **Hero:** collapses to a quiet header (`.voice-stage.compact`) once a conversation starts.
- **Venues:** a 1080px two-column console that becomes one column below 760px.
- **Gutters and targets:** 16px side gutters; 44px touch targets.

## Elevation & Depth

- **Translucent chrome:** the nav, the composer and the X-Ray sheet use `saturate(180%) blur(20px)` with content scrolling underneath.
- **Cards:** soft neutral shadows; in dark mode, a hairline instead of a shadow.
- **No colored glows.**
- **Reduced transparency:** switches every material to a solid surface.

## Shapes

- **Radii:** 10 (inputs), 14 (grouped lists, code), 22 (cards, sheets), and pill shapes for buttons, chips and the composer.
- **Lists:** grouped and inset, with hairline separators; never a colored side stripe.

## Components

- **Consent card:**
  - Title "Ask these places?" and the exact outbound text, in the body font, in a gray field.
  - A green reassurance line.
  - An inset grouped list of places, each with a round iOS-style check and its type (Airport, Airline, Hotel).
  - Actions: "Ask all 3" and "Cancel".
- **Stop pills:** dot, venue name and state, inside Blanc's bubble.
- **Match card:** the venue's question as the headline, then one full-width "Prove it's yours at …" button.
- **Receipt:** a dark pass showing:
  - the claim code in monospace, with a "Verified" badge;
  - where to pick the item up;
  - a collapsed "Receipt details" section, behind a dashed tear line, holding the SHA-256 digest and the "Flip one byte" tamper test.
- **AI pill and sheet:** the nav pill always says who runs the AI ("Demo AI", "Your AI", "Connect AI", "AI off") with a green or gray dot, and opens a floating sheet anchored under it (a bottom sheet on phones; `/#ai` opens it directly). The sheet holds an iOS segmented control, Demo | Your provider:
  - Demo: a gray card with state, the model name as the title (Claude Haiku 5.5) and one line on who pays; a "Switch to demo" button only while another choice is active; the sheet's own "Done" closes it. There is no mode to enter: the AI leads whenever it is ready.
  - Your provider: the same card ("No provider yet" or "Provider · model"), then the official runtime's provider form, unfolded until connected, restyled with pill buttons.
  - A tertiary footnote says what is sent to the model.
- **AI bubble:** an ordinary Blanc bubble. While the AI works it holds a gray "Thinking…" line with a gentle pulse (static under reduced motion), kept at the end of the conversation so the search cards appear above it; then the final answer, plain text only (no Markdown, no tables).
- **Fallback note:** one 12px tertiary line ("AI is busy, using quick search.") when the AI cannot answer and the canvas carries on without it. It reports what happened to the AI, never a result.
- **Partner consent card:** the venue consent card's twin for FlightRights Desk: "Ask FlightRights Desk?", the exact question (at most 140 characters) in the code block, then Ask and Cancel.
- **Venue vault:** one grouped list per venue; metrics are set as large figures separated by hairlines, not boxed.

## Do's and Don'ts

- **Do:** keep the first viewport to the headline, one-line lede, the mic, the voice pills (language and Read aloud), the route (type and name only), and the field with its example pills. The hero fills the first screen so the fine print starts below it. The nav holds only the AI pill and Privacy.
- **Do:** put examples inside the field's card, as a row of quiet pills above the input (sideways scroll with a faded edge on phones). While they show, the card is rounded (26px); once a conversation starts they leave and the field returns to a pill.
- **Do:** keep the footer as fine print at the end of the page, after a hairline: "Demo places are fictional", Places, For venues and where voice is transcribed. Nothing sits under the field.
- **Do:** say "integrity", "digest" or "receipt"; never "signature".
- **Don't:** use eyebrows or kickers, emoji or glyph icons, gradient text, colored glows, or boxed stat tiles.
- **Don't:** use a venue's accent on the hub or the hub's amber on a venue's primary action.
