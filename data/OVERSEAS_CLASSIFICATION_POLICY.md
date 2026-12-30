# IPL Draft Arena overseas classification policy

## Arena rule

The draft applies this product rule: a player with recognized nationality **India** is Domestic; a player with any other recognized nationality is Overseas. `data/player-eligibility-evidence.json` stores the raw nationality, normalized nationality, evidence URL, confidence, and the resulting boolean. Nationality and classification evidence do not establish when the player last appeared in the IPL.

Country aliases are normalized by `scripts/nationality-policy.mjs`. The literal supplied label `Overseas` is not a country and cannot be classified. Missing or unrecognized nationality and disagreement between verified sources fail validation or remain unresolved.

## Supplied dataset and limits

The user supplied an 809-row TSV containing names, a country-or-label suffix, franchises, season ranges, and career totals. The file has no publisher, original URL, or license. It is retained at `data/research-snapshots/user-supplied-ipl-player-summary.tsv`; it is not described as an official IPL source. It is used as the requested primary research reference for bulk matching, while exact-ID nationality evidence already in the manifest is used for accepted classification and official profiles resolve conflicts. The unknown provenance means the TSV alone cannot verify nationality or participation.

The current research index maps 287 roster records to exactly one source row, finds one ambiguous duplicate-row match (Harmeet Singh), and has 101 unmatched roster records. Two country disagreements have documented official-profile resolutions: Azhar Mahmood (Pakistan rather than the supplied England label) and Sunny Sohal (United States of America rather than the supplied India label). The ambiguous Harmeet row is not selected. For unmatched or ambiguous dataset records, accepted nationality comes from the existing exact Cricsheet-ID-linked nationality evidence, not a guessed TSV row.

The Arena policy yields 226 Domestic and 163 Overseas records from 389 accepted recognized nationality values. These totals represent the product rule, not historical IPL registration categories. A Raghuvanshi is Domestic under this rule because his accepted nationality is India, even though an official 2026 squad marker describes his IPL registration as overseas; that difference is documented as a resolved policy conflict.

## Latest season and participation

Latest IPL season actually played is retained as optional metadata, separate from the classification. A season range in the TSV, squad membership, retention, auction selection, or franchise association is not proof of playing. Current season evidence covers 16 players, all in 2026, from official IPL player-stat pages. The remaining 373 latest-season fields are pending. The supplied season ranges are leads only; the index's distribution is not verified participation evidence.

Latest-season evidence is not required for draft eligibility or import readiness. The evidence manifest is `import_ready: true` because all required nationality, nationality-policy classification, appearance, and wicketkeeper facts have verified evidence. The season coverage limitation remains visible as historical research metadata.

## Source index

Bulk season references are catalogued in `scripts/build-overseas-research-index.mjs`. Official 2023 and 2025 retention lists are partial; absence is not evidence. The 2026 official Playing Squad PDF marks overseas registration with `*`, but squad membership does not prove an appearance. Official IPL Stats pages are used only where a player-specific season record supports participation.

The index also uses the exact Cricsheet-ID crosswalk from `data/research-snapshots/iplt20players-players-v1.csv` (CC BY 4.0; attribution to iplt20players.com). The Cricsheet ID preserves identity; names are aliases, not proof of eligibility.

## Backend implications

The database field remains a boolean consumed by the overseas cap, while season and provenance columns record optional participation metadata separately. Draft RPCs require verified classification provenance, but do not require a latest season. Existing four-overseas, wicketkeeper, minimum appearance, and franchise rules remain backend enforced. No migration or SQL has been applied to production.
