// /proof/: renders results.json, written by scripts/measure-claims.mjs. DOM writes use textContent only.

const $ = (id) => document.getElementById(id);
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);

function el(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function stat(id, count, total) {
  $(id).replaceChildren(document.createTextNode(`${count} `), el("small", `of ${total}`));
}

function row(title, detail, count, total) {
  const tr = el("tr");
  const what = el("td");
  what.append(el("strong", title));
  if (detail) what.append(el("span", detail));
  tr.append(what, el("td", `${count} of ${total}`));
  return tr;
}

try {
  const res = await fetch("./results.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { attacks, owners, guessing, privacy } = await res.json();
  stat("attack-count", sum(attacks, "released"), sum(attacks, "tried"));
  stat("owner-count", sum(owners, "succeeded"), sum(owners, "tried"));
  stat("guess-count", guessing.released, guessing.tried);
  $("guess-text").textContent = `it got ${guessing.released} of ${guessing.tried} items`;
  $("guess-many").textContent = `${guessing.manyAddresses} addresses it got ${guessing.releasedToMany} of ${guessing.tried}`;
  $("attack-rows").append(...attacks.map((a) => row(a.title, a.detail, a.released, a.tried)));
  $("owner-rows").append(...owners.map((o) => row(o.title, "", o.succeeded, o.tried)));
  $("privacy-rows").append(
    row("Search replies", "Sealed answers and staff notes.", privacy.repliesWithPrivateDetails, privacy.searchReplies),
    row("Claim replies", "The owner's name and contact.", privacy.receiptsWithPersonalDetails, privacy.receipts)
  );
} catch {
  $("proof-error").textContent = "The results could not be loaded. Reload the page to try again.";
  $("proof-error").hidden = false;
}
