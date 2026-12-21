// Private seed for Windbell Grand Hotel: item secrets, staff notes and fictional claims.
// Never served: bundled only into the venue Pages _worker.js/ directory by scripts/package-dist.mjs,
// and read directly by scripts/dev-front.mjs. All data is fictional.

export const SEED = {
  "venueKey": "windbell",
  "items": [
    {
      "candidateId": "WG-204",
      "title": "Gray canvas laptop backpack",
      "photo": "WG-204.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "backpack",
      "colors": [
        "gray",
        "grey",
        "charcoal"
      ],
      "keywords": [
        "canvas",
        "laptop",
        "daypack",
        "bag"
      ],
      "foundDate": "2026-12-02",
      "venueDesk": "Lobby Concierge & Guest Relations Desk",
      "challengePrompt": "What color and animal or shape is the small charm or keychain clipped inside the front zippered pocket?",
      "secretTokenGroups": [
        [
          "green",
          "emerald"
        ],
        [
          "turtle",
          "tortoise"
        ]
      ],
      "internalDescription": "Gray canvas laptop backpack with a green turtle keychain clipped inside the front pocket",
      "staffNotes": "Found beside conservatory lounge armchair at 18:40"
    },
    {
      "candidateId": "WG-205",
      "title": "White USB-C laptop charger",
      "photo": "WG-205.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "electronics",
      "colors": [
        "white",
        "ivory"
      ],
      "keywords": [
        "charger",
        "adapter",
        "usb-c",
        "cable"
      ],
      "foundDate": "2026-12-02",
      "venueDesk": "Lobby Concierge & Guest Relations Desk",
      "challengePrompt": "What colored tape is wrapped around the cable plug?",
      "secretTokenGroups": [
        [
          "orange",
          "tangerine"
        ]
      ],
      "internalDescription": "White USB-C laptop charger with orange electrical tape on plug",
      "staffNotes": "Suite 604 bedside outlet"
    },
    {
      "candidateId": "WG-206",
      "title": "Emerald silk scarf",
      "photo": "WG-206.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "clothing",
      "colors": [
        "emerald",
        "green"
      ],
      "keywords": [
        "scarf",
        "silk",
        "shawl"
      ],
      "foundDate": "2026-12-01",
      "venueDesk": "Lobby Concierge & Guest Relations Desk",
      "challengePrompt": "What flower is printed along the scarf border, and what animal is stitched in one corner?",
      "secretTokenGroups": [
        [
          "lotus",
          "lily"
        ],
        [
          "bird",
          "swallow"
        ]
      ],
      "internalDescription": "Emerald silk scarf with gold lotus border and a small bird stitched in one corner",
      "staffNotes": "Terrace dining room chair"
    },
    {
      "candidateId": "WG-207",
      "title": "Gold-rimmed reading glasses",
      "photo": "WG-207.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "accessory",
      "colors": [
        "gold",
        "brass"
      ],
      "keywords": [
        "glasses",
        "reading",
        "spectacles"
      ],
      "foundDate": "2026-12-02",
      "venueDesk": "Lobby Concierge & Guest Relations Desk",
      "challengePrompt": "What animal is embossed on the hard spectacles case?",
      "secretTokenGroups": [
        [
          "owl"
        ]
      ],
      "internalDescription": "Round gold-rimmed reading glasses in dark case with owl emblem",
      "staffNotes": "Library lounge table"
    },
    {
      "candidateId": "WG-208",
      "title": "Slim black cardholder",
      "photo": "WG-208.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "wallet",
      "colors": [
        "black",
        "leather"
      ],
      "keywords": [
        "cardholder",
        "wallet",
        "slim"
      ],
      "foundDate": "2026-12-01",
      "venueDesk": "Lobby Concierge & Guest Relations Desk",
      "challengePrompt": "What museum membership card is tucked in the center slot, and what shape is on the sticker on its back?",
      "secretTokenGroups": [
        [
          "tate",
          "modern"
        ],
        [
          "moon",
          "crescent"
        ]
      ],
      "internalDescription": "Slim black leather cardholder with Tate Modern card that has a moon sticker on its back",
      "staffNotes": "Airport shuttle van seat 3"
    },
    {
      "candidateId": "WG-209",
      "title": "Cobalt hardcover journal",
      "photo": "WG-209.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "other",
      "colors": [
        "blue",
        "cobalt"
      ],
      "keywords": [
        "notebook",
        "journal",
        "sketchbook"
      ],
      "foundDate": "2026-11-30",
      "venueDesk": "Lobby Concierge & Guest Relations Desk",
      "challengePrompt": "What bookmark is clipped to the last written page?",
      "secretTokenGroups": [
        [
          "feather",
          "brass"
        ]
      ],
      "internalDescription": "Cobalt hardcover journal with brass feather clip bookmark",
      "staffNotes": "Poolside cabana 2"
    }
  ],
  "claims": [
    {
      "claimCode": "BLC-WG-206-M4XF7B",
      "candidateId": "WG-206",
      "claimantName": "Sofia Pellegrini-Ash",
      "claimantContact": "sofia.pa@example.org",
      "issuedAt": "2026-12-03T13:02:00.000Z",
      "handedOverAt": "2026-12-03T17:15:00.000Z"
    },
    {
      "claimCode": "BLC-WG-208-D8LQ3S",
      "candidateId": "WG-208",
      "claimantName": "Abel Moreau-Tan",
      "claimantContact": "+1-555-0179",
      "issuedAt": "2026-12-05T10:40:00.000Z"
    }
  ],
  "demoStaff": {
    "id": "demo",
    "email": "demo@windbell.example",
    "displayName": "Demo desk agent"
  }
};
