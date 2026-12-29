# IPL Draft Arena completion audit

**Checked:** 2026-12-29. This audit distinguishes local/CI verification from behavior in the production Supabase project. No live database writes, migration execution, hosting setup, or public deployment occurred.

## Completed and verified locally

- Existing Vite/vanilla JavaScript app, Supabase client, screens, responsive styling, shared room query links, avatars and franchise shield fallbacks remain in place.
- Local SQL migrations implement room-scoped draft operations, two-seat rooms, Team vs Team different-franchise checks, toss, regular and Impact phases, duplicate prevention, batting-order shifts/swaps/reorder, phase-aware undo snapshots, membership guards, and restricted RPC permissions.
- A test-only PostgreSQL 17 GitHub Actions workflow runs a local baseline, both pending migrations, SQL scenarios, concurrent picks, JavaScript tests, and a build. The latest inspected run for commit `d04ad5a66ec8f98de7064d10bc7fda3f36792ff7` completed successfully. This proves the migration passed against the checked-in test baseline, not against production PostgreSQL.
- Local JavaScript suite: 30 passing after the current evidence-convention and evidence-validator changes.
- Cricsheet appearance snapshot has 389 exact roster ID matches over 1,243 match files; every player meets the 15-appearance threshold.
- The evidence validator keeps unsupported values as null, matches stable IDs and names, checks source shape and field counts, and blocks import readiness while required facts remain unresolved.
- `.env.local` is Git-ignored and not tracked. The browser code uses only public Supabase client configuration; no service-role key belongs in the frontend.

## Partially complete

- **Eligibility evidence:** appearances 389/389; nationality 389/389 under the stated “most recent senior international team represented” convention; wicketkeeper role 389/389. Explicit historical IPL overseas classification is 0/389. Nationality and role evidence drawn from the ESPNcricinfo-derived snapshot is marked medium confidence where its dataset-specific reuse licence or individual-profile cross-check is missing.
- **Overseas policy option:** for an all-time XI, use each player's documented classification in their latest IPL season played, store that season and official source, and keep unsupported rows unavailable. The existing migration stores only a boolean, so the policy requires schema review before adoption.
- **Images:** no player photo or franchise-logo URL has been approved for reuse. Existing initials and shield fallbacks are the safe complete path until individual asset permissions are documented.
- **Frontend:** current source has loading/error/empty views, turn and team states, batting-order controls, and realtime refresh handling. A two-account browser journey, screen-reader pass, and mobile device test have not been performed because there is no isolated Supabase Auth/Realtime test project; using `.env.local` for browser tests could call production and create anonymous users.
- **Deployment:** build and SPA routing are prepared. No hosting provider is configured or verified, and no public site exists as a result of this work.

## Production blockers

1. Live migration history contains only `20261228053056` and `20261228053109`; migrations 53200 and 53201 remain unapplied. The current frontend depends on the new room-scoped RPCs, so the production app/backend pair is not ready for launch.
2. All 389 explicit IPL overseas values remain pending. Do not use nationality as a substitute. Migration 53201 fails closed, so applying it before a full import would block every new selection.
3. Before using the pending migration pair, compare it against the live schema again and complete a production-specific deployment/rollback review. GitHub CI used an isolated baseline and cannot prove production schema compatibility.
4. No legally cleared player portraits or franchise marks are available.
5. Real two-player browser testing and host-specific production smoke testing remain outstanding.

## Launch status

**Not launch-ready.** The local build and isolated SQL tests are useful evidence, but the production backend is on older migrations, required eligibility evidence is incomplete, and no live browser or hosting verification has been performed. Keep the production deployment on hold until the data gate and migration plan are resolved and explicitly approved.
