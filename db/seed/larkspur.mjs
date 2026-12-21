// Private seed for Larkspur Air: item secrets, staff notes and fictional claims.
// Never served: bundled only into the venue Pages _worker.js/ directory by scripts/package-dist.mjs,
// and read directly by scripts/dev-front.mjs. All data is fictional.

export const SEED = {
  "venueKey": "larkspur",
  "items": [
    {
      "candidateId": "LA-301",
      "title": "Black over-ear headphones",
      "photo": "LA-301.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "electronics",
      "colors": [
        "black",
        "obsidian"
      ],
      "keywords": [
        "headphones",
        "over-ear",
        "wireless",
        "case"
      ],
      "foundDate": "2026-12-02",
      "venueDesk": "Larkspur Air Baggage Services Counter (Flight LK-408)",
      "challengePrompt": "What colorful sticker is placed inside the headphone carrying case lid?",
      "secretTokenGroups": [
        [
          "rocket",
          "spaceship"
        ]
      ],
      "internalDescription": "Black over-ear headphones with red rocket sticker inside carrying case",
      "staffNotes": "Seat 14A seatback pocket, Flight LK-408"
    },
    {
      "candidateId": "LA-302",
      "title": "Silver tablet with stylus",
      "photo": "LA-302.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "electronics",
      "colors": [
        "silver",
        "white"
      ],
      "keywords": [
        "tablet",
        "ipad",
        "stylus"
      ],
      "foundDate": "2026-12-02",
      "venueDesk": "Larkspur Air Baggage Services Counter (Flight LK-210)",
      "challengePrompt": "What color is the silicone sleeve wrapped around the stylus?",
      "secretTokenGroups": [
        [
          "mint",
          "teal",
          "aqua"
        ]
      ],
      "internalDescription": "Silver tablet with mint silicone sleeve on stylus",
      "staffNotes": "Overhead bin row 7"
    },
    {
      "candidateId": "LA-303",
      "title": "Tortoiseshell sunglasses",
      "photo": "LA-303.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "accessory",
      "colors": [
        "tortoiseshell",
        "brown",
        "amber"
      ],
      "keywords": [
        "sunglasses",
        "glasses",
        "case"
      ],
      "foundDate": "2026-12-01",
      "venueDesk": "Larkspur Air Baggage Services Counter (Flight LK-408)",
      "challengePrompt": "What city name is printed on the microfiber cleaning cloth inside the case?",
      "secretTokenGroups": [
        [
          "lisbon",
          "portugal"
        ]
      ],
      "internalDescription": "Tortoiseshell sunglasses with Lisbon cloth inside",
      "staffNotes": "Row 22 window seat"
    },
    {
      "candidateId": "LA-304",
      "title": "Beige knit cardigan",
      "photo": "LA-304.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "clothing",
      "colors": [
        "beige",
        "tan",
        "cream"
      ],
      "keywords": [
        "cardigan",
        "sweater",
        "wool"
      ],
      "foundDate": "2026-12-02",
      "venueDesk": "Larkspur Air Baggage Services Counter (Flight LK-112)",
      "challengePrompt": "What color thread holds the bottom spare button, and what animal is on the small patch inside the collar?",
      "secretTokenGroups": [
        [
          "red",
          "crimson"
        ],
        [
          "horse",
          "pony"
        ]
      ],
      "internalDescription": "Beige knit cardigan with red thread on bottom spare button and a horse patch inside the collar",
      "staffNotes": "Overhead bin row 19"
    },
    {
      "candidateId": "LA-305",
      "title": "Navy hardshell carry-on",
      "photo": "LA-305.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "luggage",
      "colors": [
        "blue",
        "navy"
      ],
      "keywords": [
        "suitcase",
        "trolley",
        "carry-on",
        "hardshell"
      ],
      "foundDate": "2026-12-02",
      "venueDesk": "Larkspur Air Baggage Services Counter (Flight LK-408)",
      "challengePrompt": "What animal luggage tag is looped onto the top handle?",
      "secretTokenGroups": [
        [
          "penguin"
        ]
      ],
      "internalDescription": "Navy blue hardshell carry-on trolley with penguin tag",
      "staffNotes": "Unclaimed gate-checked cabin bag (NOTE: blue, not red)"
    },
    {
      "candidateId": "LA-306",
      "title": "Olive green power bank",
      "photo": "LA-306.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "electronics",
      "colors": [
        "green",
        "olive"
      ],
      "keywords": [
        "powerbank",
        "charger",
        "battery"
      ],
      "foundDate": "2026-11-30",
      "venueDesk": "Larkspur Air Baggage Services Counter (Flight LK-305)",
      "challengePrompt": "What single word is written in white marker on the back of the power bank?",
      "secretTokenGroups": [
        [
          "aurora"
        ]
      ],
      "internalDescription": "Olive green power bank marked AURORA in white pen",
      "staffNotes": "Seat 9C"
    }
  ],
  "claims": [
    {
      "claimCode": "BLC-LA-303-H9WZ4C",
      "candidateId": "LA-303",
      "claimantName": "Ines Valcourt",
      "claimantContact": "ines.valcourt@example.org",
      "issuedAt": "2026-12-03T07:48:00.000Z",
      "handedOverAt": "2026-12-03T08:30:00.000Z"
    },
    {
      "claimCode": "BLC-LA-306-R2TJ6E",
      "candidateId": "LA-306",
      "claimantName": "Kenji Arbuthnot",
      "claimantContact": "+1-555-0167",
      "issuedAt": "2026-12-04T19:21:00.000Z"
    }
  ],
  "demoStaff": {
    "id": "demo",
    "email": "demo@larkspur.example",
    "displayName": "Demo desk agent"
  }
};
