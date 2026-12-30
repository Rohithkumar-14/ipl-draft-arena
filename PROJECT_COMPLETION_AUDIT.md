# IPL Draft Arena completion audit

**Checked:** 2026-12-29. This audit distinguishes local/CI verification from behavior in the production Supabase project. No live database writes, migration execution, hosting setup, or public deployment occurred.

## Completed and verified locally

- Existing Vite/vanilla JavaScript app, Supabase client, screens, responsive styling, shared room query links, avatars and franchise shield fallbacks remain in place.
- Local SQL migrations implement room-scoped draft operations, two-seat rooms, Team vs Team different-franchise checks, toss, regular and Impact phases, duplicate prevention, batting-order shifts/swaps/reorder, phase-aware undo snapshots, membership guards, restricted RPC permissions, and season-aware overseas classification requirements.
- A test-only PostgreSQL 17 GitHub Actions workflow applies all three pending migrations to a local baseline, then runs SQL scenarios, concurrent picks, JavaScript tests, and a build. The latest previously inspected remote run predated migration 53202 and does not verify this new migration.
- Local JavaScript suite: 51 passing after nationality-policy, confidence persistence, import, and optional latest-season changes.
- Cricsheet appearance snapshot has 389 exact roster ID matches over 1,243 match files; every player meets the 15-appearance threshold.
- The evidence validator matches stable IDs and names, checks source shape and field counts, enforces the nationality policy, keeps unsupported latest-season claims null, and treats latest-season research as optional metadata.
- `.env.local` is Git-ignored and not tracked. The browser code uses only public Supabase client configuration; no service-role key belongs in the frontend.

## Partially complete

- **Eligibility evidence:** appearances 389/389; nationality 389/389 under the documented latest senior international representation convention; wicketkeeper role 389/389; Arena nationality-based overseas classification 389/389 (226 Domestic, 163 Overseas). Latest IPL season actually played is independently supported for 16/389 and pending for 373. Nationality and role evidence from the ESPNcricinfo-derived snapshot carries medium confidence where its dataset-specific reuse licence or individual-profile cross-check is missing.
- **Overseas policy:** Arena rule is India => Domestic and every other recognized nationality => Overseas. The supplied 809-row dataset matched 287 roster records uniquely, left one ambiguous duplicate and 101 unmatched, and has unknown publisher, URL and license. The season-aware validator and migration retain latest played season as optional separate metadata. The local eligibility manifest is import-ready; no import has been applied to production.
- **Images:** player photographs are out of release scope. Existing initials avatars and original franchise shields are the intended fallbacks.
- **Frontend:** current source has loading/error/empty views, turn and team states, batting-order controls, and realtime refresh handling. A two-account browser journey, screen-reader pass, and mobile device test have not been performed because there is no isolated Supabase Auth/Realtime test project; using `.env.local` for browser tests could call production and create anonymous users.
- **Deployment:** build and SPA routing are prepared. No hosting provider is configured or verified, and no public site exists as a result of this work.

## Production blockers

1. Production migration history was not queried in this pass. Confirm whether migrations 53200, 53201 and 53202 are applied before releasing the frontend, which depends on the room-scoped RPCs.
2. Before applying the pending migration set, compare it against the live schema and complete a production-specific deployment/rollback review. GitHub CI uses an isolated baseline and cannot prove production schema compatibility.
3. Real two-player browser testing and host-specific production smoke testing remain outstanding.

## Launch status

**Local eligibility and build are ready; release is not launch-ready.** The production backend is on older migrations, local PostgreSQL integration could not run in this environment, and no two-account or host-specific smoke verification has been performed. Keep production deployment on hold until the schema and migration plan are reviewed against the live project and multiplayer smoke tests pass.
