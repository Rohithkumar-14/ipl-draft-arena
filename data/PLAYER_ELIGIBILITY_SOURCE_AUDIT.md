# Player eligibility evidence audit

## Scope and result

The evidence file contains one row for each existing player in player-roster.expected.json. It retains the existing UUID, display name, Cricsheet ID, and Cricsheet appearance count. It does not alter roster or franchise data.

| Field | Verified | Pending |
| --- | ---: | ---: |
| IPL appearances | 389 | 0 |
| Cricket nationality | 389 | 0 |
| Wicketkeeper role | 389 | 0 |
| Explicit IPL overseas classification | 0 | 389 |

Per-player sources, evidence notes, confidence labels, and identity crosswalks are in player-eligibility-evidence.json. Pending values are null, never false. The evidence file is not an import file and is not accepted by the existing SQL generator.

## Evidence method

- **Appearance count:** counted from 1,243 Cricsheet IPL JSON match files by exact Cricsheet person ID. Cricsheet lists participants by match, which supports an appearance count but does not decide nationality or role. The data is ODC-BY; see [Cricsheet licensing](https://cricsheet.org/licensing/).
- **Nationality:** use the country value from an ESPNcricinfo-derived player metadata snapshot whose records carry Cricsheet and ESPN IDs. The cricketdata documentation describes ESPNcricinfo as a primary source and its player data as including country and playing-style information. Identity is matched by the stable Cricsheet ID, not by a name-only search. These values have medium confidence because the metadata dump is a third-party copy and its specific data licence is not stated. Its source and limitation are recorded per field; it should be checked against an individual profile before any database import.
- **Roles:** use the ESPNcricinfo-derived playing_role value, then cross-check overlapping records against the CC BY 4.0 iplt20players.com dataset. Where those sources disagree, use direct official or franchise evidence when available. Wicketkeeper true means an explicit wicketkeeper or wicketkeeper-batter role; false means the reviewed profile or official role is another named role. This follows the requested role definition and does not require a recorded stumping.
- **Roster cross-check:** the iplt20players.com version 1 player dataset includes Cricsheet IDs and ESPN IDs, but covers 621 players from its documented 2018–2027 auction and contract data and does not independently cover every historical roster record. It is licensed CC BY 4.0 and must be credited to iplt20players.com. The checked-in snapshot is research-snapshots/iplt20players-players-v1.csv.
- **Overseas:** no roster-complete set of explicit historical IPL overseas labels was located. Nationality was not used as a proxy. The official auction index and available squad records are edition-specific, so every row stays pending until a player-specific IPL classification record is linked.

For an all-time XI, a defensible policy is to store each player's overseas classification from the latest IPL season in which they appeared, along with that season and an official auction/squad source. This makes the game rule season-aware and explainable. It can differ from a player's status in an earlier IPL season, so the product should disclose this rule; any player whose latest-season classification cannot be sourced must remain unavailable until reviewed. The current boolean-only migration does not store the reference season, so that schema detail needs review before this policy is adopted.

The cricketdata package is GPL-3, but that license applies to the package code; its README says to respect ESPNcricinfo and Cricsheet terms. The ESPN metadata CSV used for research is not copied into this repository because its data-specific reuse licence was not established.

## Cross-source conflicts

1. **RV Uthappa — wicketkeeper role (resolved):** the ESPN-derived role says Batter and the open IPL dataset says Wicketkeeper. An official IPL article describes him as a wicketkeeper-batsman, so the evidence value is true.
2. **KL Rahul — wicketkeeper role (resolved):** the ESPN-derived role says Opening Batter while the open IPL dataset and official 2025 IPL auction list identify Wicketkeeper. The evidence value is true.
3. **D Ferreira — wicketkeeper role (resolved):** the ESPN-derived role says Allrounder while the open IPL dataset and Delhi Capitals profile identify Wicketkeeper. The evidence value is true.
4. **D Wiese — nationality (resolved by convention):** sources reflect both South Africa (earlier international career) and Namibia (later career). This manifest defines nationality as the most recent senior international team represented. Cricbuzz reports Wiese retired after his final Namibia match in June 2024, and ICC career history describes both periods. The value is Namibia with high confidence under that stated convention. IPL overseas status remains a separate, unresolved fact and is not inferred from nationality.

## Licensing and provenance

- The iplt20players-players-v1.csv snapshot is credited to [iplt20players.com](https://iplt20players.com/data), version 1, CC BY 4.0. Its publisher describes Cricbuzz profiles and official IPL retention, trade, and auction lists among its inputs, and states it is independent and not affiliated with IPL/BCCI.
- Cricsheet counts retain ODC-BY attribution.
- ESPN-derived metadata is only cited for research, not bundled as a full source dump. Its dataset-specific licence remains unverified, and its medium-confidence fields should be reviewed against direct ESPNcricinfo profiles before import.

## Remaining work before an import

1. Establish a season-aware, player-specific source for all 389 IPL overseas classifications.
2. Review medium-confidence ESPN-derived nationality and role values against individual ESPNcricinfo, Cricbuzz, or official pages before importing them.
3. Generate SQL only after all required fields pass the existing roster-bound importer validation. No SQL has been generated or executed for this evidence set.
