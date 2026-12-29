# Verified player eligibility import

`player-eligibility.import.example.json` is intentionally empty. `player-eligibility-evidence.json` is a research manifest, not an import file. It records evidence for 389 stable roster IDs, including 389 Cricsheet appearance counts, 389 nationality values, and 389 wicketkeeper-role values. Explicit IPL overseas classification is pending for all 389 players. Because required fields remain pending, no import SQL has been generated from this evidence.

The earlier `player-eligibility-review.json` is retained as the initial all-pending review manifest. The expanded source method, conflicts, confidence limits, and licensing notes are documented in `PLAYER_ELIGIBILITY_SOURCE_AUDIT.md`. Validate the research manifest with:

```text
npm run validate:player-eligibility-evidence
```

This checks exact roster IDs and names, stable Cricsheet IDs, appearance snapshot equality, evidence shape, URLs, confidence values, duplicate IDs, and pending-null behavior. It does not connect to Supabase or execute SQL.

Prepare a JSON array with one reviewed entry per existing player. Each entry must have this shape:

```json
{
  "id": "existing players.id UUID",
  "full_name": "exact existing player name",
  "nationality": "country supported by a cited source",
  "ipl_appearances": 15,
  "is_overseas": false,
  "is_wicketkeeper": false,
  "reviewed_at": "2026-12-20T00:00:00.000Z",
  "sources": {
    "nationality": "https://source.example/player-profile",
    "ipl_appearances": "https://source.example/ipl-appearances",
    "is_overseas": "https://source.example/player-profile",
    "is_wicketkeeper": "https://source.example/player-profile"
  }
}
```

The values above only explain the format; they are not an IPL player record. Source pages must be public HTTPS pages without credentials or query-string tokens. `ipl_appearances` may be below 15 in the import; the database will keep that player unavailable for drafting.

Validate an import locally with:

```text
npm run validate:player-eligibility -- path/to/reviewed-import.json path/to/expected-roster.json
```

The optional expected-roster JSON must contain the exact current `id` and `full_name` rows. With it, the validator rejects missing players, extra players, and mismatched names. The command reads files and prints normalized JSON; it never connects to Supabase or writes to a database.

After review, generate a roster-bound SQL import file with:

```text
npm run build:eligibility-import-sql -- path/to/reviewed-import.json data/player-roster.expected.json path/to/player-eligibility-import.sql
```

This produces SQL text only. It checks that every row still matches the expected player UUID, name, and Cricsheet ID, and aborts unless the exact number of rows updates. It does not connect to or execute SQL against Supabase.

The checked-in `player-roster.expected.json` is a read-only snapshot of the current 389 player IDs, exact names, and existing Cricsheet registry IDs. It contains no credentials. If the player catalog changes, create a new read-only roster snapshot before accepting an import.

For appearances, extract the official Cricsheet IPL JSON download and run:

```text
npm run count:cricsheet-appearances -- path/to/extracted-json data/player-roster.expected.json
```

The counter uses each match's official participant lists and Cricsheet registry IDs, so a player is counted even when they did not bat or bowl. It counts each player once per match, reports unmatched roster IDs as `null` rather than false zeroes, rejects duplicate match files, and does not update the database. Use its results when preparing the reviewed import; separately verify nationality, overseas status, and wicketkeeper status from authoritative player or franchise records.

Good starting points for research are [Cricsheet's IPL match data](https://cricsheet.org/matches/) for match-by-match appearance counts and official IPL/franchise player profiles for nationality and playing role. Review each fact against its cited page; this validator checks completeness and identity, not whether a source proves a value. Cricsheet licensing and file formats are described on its [formats page](https://cricsheet.org/format/).

Current Cricsheet JSON match data is covered by the Open Data Commons Attribution License. Keep the required attribution with derived data; see [Cricsheet licensing](https://cricsheet.org/licensing/).

The current count snapshot was generated on 2026-12-28 from the official Cricsheet IPL JSON download using the registry-ID pipeline. The source registry IDs matched all 389 expected roster entries exactly. No unmatched or ambiguous registry records were reported. The download includes 1,243 IPL match files. The minimum count is 15, so all 389 meet the appearance threshold in this snapshot.

Explicit IPL overseas classification remains unverified for all 389 players. Nationality and role facts still need the individual-profile/licensing review described in [PLAYER_ELIGIBILITY_SOURCE_AUDIT.md](./PLAYER_ELIGIBILITY_SOURCE_AUDIT.md). Keep uncertain facts pending; do not generate an executable import until every required field passes the source-aware review and roster-bound validator. See [IMAGE_ASSET_PLAN.md](./IMAGE_ASSET_PLAN.md) for the separate asset policy.

The current source coverage and evidence standard are documented in [PLAYER_ELIGIBILITY_SOURCE_AUDIT.md](./PLAYER_ELIGIBILITY_SOURCE_AUDIT.md). Each pending player entry carries a reason for each unresolved field; no values have been guessed from a profile label, name, or lack of a recorded stumping. David Wiese's nationality is Namibia under the explicit convention “most recent senior international team represented,” supported by reporting on his final Namibia international appearance and retirement. This does not establish his IPL overseas classification.

The database migration and draft RPC trigger require complete reviewed facts before a player can be picked. Until a real reviewed import is available and the migration is approved for production, players remain unavailable under the new rule set.
