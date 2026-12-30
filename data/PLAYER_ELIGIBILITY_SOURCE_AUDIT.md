# Player eligibility evidence audit

## Current status

The manifest contains one row for each existing player and retains the UUID, exact display name, Cricsheet ID, and appearance count. This research does not modify the player roster or franchise relationships. `scripts/export-player-eligibility-import.mjs` converts the validated evidence into the roster-bound import JSON; the SQL builder produces text only.

| Field | Verified | Pending |
| --- | ---: | ---: |
| IPL appearances | 389 | 0 |
| Nationality | 389 | 0 |
| Arena overseas classification | 389 | 0 |
| Wicketkeeper role | 389 | 0 |
| Latest IPL season actually played | 16 | 373 |

The classification counts are the Arena rule (India => Domestic; every other recognized nationality => Overseas), not a claim about IPL registration status. Counts are 226 Domestic and 163 Overseas. The import validator reports the manifest import-ready: all required facts are verified, while latest played-season metadata remains pending for 373 players and is optional.

## Sources and evidence limits

- **Appearances:** counted from 1,243 Cricsheet IPL JSON match files by exact Cricsheet person ID. Cricsheet licensing is [ODC-BY](https://cricsheet.org/licensing/).
- **Nationality:** exact Cricsheet-ID-linked ESPNcricinfo-derived metadata records a country of representation and maps to an ESPN ID. The raw metadata URL is retained per record. Its specific dataset license is not stated, so these values have medium confidence and need source-use review before external import.
- **Wicketkeeper role:** uses the ESPNcricinfo-derived `playing_role`, with cross-checks against the CC BY 4.0 iplt20players dataset and direct official/franchise sources where records conflict. A positive value requires an explicit wicketkeeper or wicketkeeper-batter role; occasional keeping alone is insufficient.
- **Identity crosswalk:** `data/research-snapshots/iplt20players-players-v1.csv` is CC BY 4.0; attribute iplt20players.com. The source dataset is not complete for every historical roster player, so exact Cricsheet IDs remain the stable key.
- **Supplied bulk TSV:** 809 rows, no header, publisher, original URL, or license. The provided country column is retained and matched as research input, not called official or licensed. A single A Chandila row agrees with the official [IPL stats page](https://www.iplt20.com/players/a06eb57c-99b2-4962-91c0-00d49165161d/ajit-chandila-24819/stats) on career matches, runs, wickets, franchise, and seasons; this does not establish whole-file provenance or reliability.
- **Latest played season:** official IPLT20 player Stats pages support 16 players in 2026. A squad marker alone is not participation evidence. The bulk TSV's season ranges are candidate leads only.

## Bulk nationality matching

`npm run research:overseas` regenerates `data/overseas-classification-research-index.json`. It normalizes exact names and aliases from the Cricsheet-ID crosswalk and preserves all roster IDs.

| Supplied dataset match | Roster records |
| --- | ---: |
| Exact unique row | 287 |
| Ambiguous duplicate rows (Harmeet Singh) | 1 |
| Unmatched | 101 |

The candidate season distribution for the 287 exact unique rows is: 2010: 2; 2011: 6; 2012: 6; 2013: 8; 2014: 1; 2015: 1; 2016: 1; 2017: 4; 2018: 10; 2019: 13; 2020: 6; 2021: 16; 2022: 15; 2023: 15; 2024: 22; 2025: 31; 2026: 130. These are not verified latest seasons.

Two supplied country labels conflict with profile evidence and are documented in the manifest. Azhar Mahmood's source row says England; his [official IPL profile](https://www.iplt20.com/players/fe53dc47-11b2-4a14-9d30-c7a2b54a82bd/azhar-mahmood-sagar-12327/stats) says Pakistan. Sunny Sohal's row says India; his [official IPL profile](https://www.iplt20.com/players/a52962b5-c2ff-4c09-9f31-527e391d9d95/sunny-sohal-17700/stats) says United States of America, corroborated by [USA Cricket](https://usacricket.org/wp-content/uploads/2025/02/List-of-USA-National-Players-Male.pdf) and [Windies Cricket](https://www.windiescricket.com/players/sunny-sohal-4967/). Both are resolved to the profile nationality. Harmeet's duplicate rows remain unselected. Unmatched and ambiguous supplied rows use existing exact-ID nationality evidence; no dataset country is guessed for them.

## Season-wise source reuse

The source index in `scripts/build-overseas-research-index.mjs` records official 2023 and 2025 retention lists and the official 2026 Playing Squad PDF. The 2023 [retention list](https://www.iplt20.com/cms/files/jot2qw8s50z1/3qiOMHGiwvZafPGzG2Fi8F/5b4eaa6122db6e61423653a2bf97a4db/TATA_IPL_2023-Playing_Retention_List-15.11.pdf) and 2025 [retained players list](https://documents.iplt20.com/smart-images/1730381551643_IPL-2025-Retained-Players.pdf) are partial. The 2026 [Playing Squad PDF](https://www.iplt20.com/cms/files/jot2qw8s50z1/1LXGg547XOLG4WJIDs5zXj/522255a812aba04723a2557714749115/TATA_IPL_2026_-_Playing_Squad_-_15.11.2025.pdf) defines `*` as overseas registration. Squad listing is not proof of playing and registration markers do not override the Arena nationality policy.

A Raghuvanshi is a documented policy discrepancy: the official 2026 squad marker says overseas IPL registration, while the accepted nationality evidence says India. The Arena rule therefore yields Domestic; his latest-season participation evidence is stored separately.

## Other resolved conflicts

- RV Uthappa: official IPL article supports wicketkeeper-batter role over an ESPN-derived Batter label.
- KL Rahul: official auction list supports wicketkeeper role over an ESPN-derived Opening Batter label.
- D Ferreira: Delhi Capitals profile supports wicketkeeper role over an ESPN-derived Allrounder label.
- D Wiese: sources reflect South Africa and later Namibia representation. The manifest uses the documented latest senior international representation convention (Namibia), supported by ICC and retirement reporting. This convention informs nationality, then the Arena policy applies.

## Backend and import

The evidence validator checks identity, appearance snapshots, source shape, normalized country values, policy consistency, and optional latest-season evidence. The import validator requires verified classification evidence, all required fact sources, exact roster identity, and valid values. Latest-season metadata is optional. The validated import JSON and generated SQL are local artifacts only; neither connects to Supabase.

The season-aware migration's draft gate requires verified classification provenance, a minimum of 15 IPL appearances, and a verified wicketkeeper in the regular XI. Latest-season evidence is optional. The draft RPCs enforce selection constraints server side. Tests cover the overseas cap including Impact Player, regular-XI wicketkeeper, franchise constraints, duplicate picks, batting order, turn and undo behavior. No migration or import has been applied to production.

Player images remain separate. `data/IMAGE_ASSET_PLAN.md` approves no photo or franchise-logo URLs; initials avatars and original shield fallbacks remain the plan until asset-level rights and attribution are recorded.
