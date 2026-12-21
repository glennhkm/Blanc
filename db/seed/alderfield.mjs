// Private seed for Alderfield Airport: item secrets, staff notes and fictional claims.
// Never served: bundled only into the venue Pages _worker.js/ directory by scripts/package-dist.mjs,
// and read directly by scripts/dev-front.mjs. All data is fictional.

export const SEED = {
  "venueKey": "alderfield",
  "items": [
    {
      "candidateId": "AF-101",
      "title": "Black laptop sleeve",
      "photo": "AF-101.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "electronics",
      "colors": [
        "black",
        "matte"
      ],
      "keywords": [
        "laptop",
        "sleeve",
        "macbook",
        "pouch"
      ],
      "foundDate": "2026-12-01",
      "venueDesk": "Terminal 2 Lost Property Office (Security Lane 4)",
      "challengePrompt": "What city and landmark or symbol appear on the sticker affixed to the bottom corner of the laptop lid?",
      "secretTokenGroups": [
        [
          "kyoto",
          "japan"
        ],
        [
          "fox",
          "shrine",
          "torii"
        ]
      ],
      "internalDescription": "Black neoprene sleeve holding silver laptop with Kyoto torii shrine sticker",
      "staffNotes": "Security tray #4, 08:15"
    },
    {
      "candidateId": "AF-102",
      "title": "Black wireless earbuds",
      "photo": "AF-102.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "electronics",
      "colors": [
        "black",
        "charcoal"
      ],
      "keywords": [
        "earbuds",
        "wireless",
        "case",
        "audio"
      ],
      "foundDate": "2026-12-02",
      "venueDesk": "Terminal 2 Lost Property Office (Gate B14)",
      "challengePrompt": "What three-letter monogram is engraved on the charging case lid?",
      "secretTokenGroups": [
        [
          "mkp",
          "m k p"
        ]
      ],
      "internalDescription": "Black wireless earbuds case engraved MKP on top lid",
      "staffNotes": "Found near Gate B14 charging bench"
    },
    {
      "candidateId": "AF-103",
      "title": "Tan leather bifold wallet",
      "photo": "AF-103.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "wallet",
      "colors": [
        "brown",
        "tan",
        "leather"
      ],
      "keywords": [
        "wallet",
        "bifold",
        "cardholder"
      ],
      "foundDate": "2026-12-02",
      "venueDesk": "Terminal 2 Lost Property Office (Security Lane 2)",
      "challengePrompt": "What foreign coin is tucked inside the inner zip pocket, and what animal is the small charm next to it?",
      "secretTokenGroups": [
        [
          "yen",
          "500",
          "japanese"
        ],
        [
          "fox"
        ]
      ],
      "internalDescription": "Tan leather bifold wallet with a 500 yen coin and a small fox charm in the inner zip pocket",
      "staffNotes": "Turned in by TSA demo officer"
    },
    {
      "candidateId": "AF-104",
      "title": "Navy folding umbrella",
      "photo": "AF-104.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "accessory",
      "colors": [
        "navy",
        "blue"
      ],
      "keywords": [
        "umbrella",
        "folding",
        "compact"
      ],
      "foundDate": "2026-12-02",
      "venueDesk": "Terminal 2 Lost Property Office (Arrivals Hall)",
      "challengePrompt": "What wooden animal shape is carved on the umbrella handle?",
      "secretTokenGroups": [
        [
          "duck",
          "mallard"
        ]
      ],
      "internalDescription": "Compact navy folding umbrella with carved wooden duck handle",
      "staffNotes": "Left near baggage belt 3"
    },
    {
      "candidateId": "AF-105",
      "title": "Burgundy passport cover",
      "photo": "AF-105.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "documents",
      "colors": [
        "burgundy",
        "red"
      ],
      "keywords": [
        "passport",
        "holder",
        "cover"
      ],
      "foundDate": "2026-12-01",
      "venueDesk": "Terminal 2 Lost Property Office (Gate A09)",
      "challengePrompt": "What gold emblem is embossed on the front of the passport cover?",
      "secretTokenGroups": [
        [
          "compass",
          "rose"
        ]
      ],
      "internalDescription": "Burgundy leather passport cover with gold compass rose",
      "staffNotes": "Empty cover, no passport inside"
    },
    {
      "candidateId": "AF-106",
      "title": "Silver analog watch",
      "photo": "AF-106.webp",
      "photoWidth": 1200,
      "photoHeight": 900,
      "category": "accessory",
      "colors": [
        "silver",
        "steel"
      ],
      "keywords": [
        "watch",
        "analog",
        "strap"
      ],
      "foundDate": "2026-11-29",
      "venueDesk": "Terminal 2 Lost Property Office (Security Lane 1)",
      "challengePrompt": "What four-digit year and what small symbol are engraved on the back of the watch case?",
      "secretTokenGroups": [
        [
          "2019"
        ],
        [
          "anchor"
        ]
      ],
      "internalDescription": "Silver analog watch engraved 2019 with a small anchor on case back",
      "staffNotes": "Found in security bin"
    }
  ],
  "claims": [
    {
      "claimCode": "BLC-AF-104-K7Q2MX",
      "candidateId": "AF-104",
      "claimantName": "Marta Okonkwo-Lind",
      "claimantContact": "marta.ol@example.org",
      "issuedAt": "2026-12-03T09:12:00.000Z",
      "handedOverAt": "2026-12-03T11:40:00.000Z"
    },
    {
      "claimCode": "BLC-AF-106-P3VN8D",
      "candidateId": "AF-106",
      "claimantName": "Theo Brandvik",
      "claimantContact": "+1-555-0144",
      "issuedAt": "2026-12-04T15:05:00.000Z"
    }
  ],
  "demoStaff": {
    "id": "demo",
    "email": "demo@alderfield.example",
    "displayName": "Demo desk agent"
  }
};
