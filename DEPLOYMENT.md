# Deployment preparation

This document describes a future controlled launch. No hosting project was created, no site was published, and no production Supabase setting or migration was changed during this work.

## Current production gate

The connected Supabase project still records migrations `20261228053056` and `20261228053109`. Local migrations `20261228053200_room_scoped_draft_and_batting_order.sql` and `20261228053201_verified_player_eligibility_rules.sql` are not recorded as applied.

The current frontend uses the room-scoped RPCs added by migration 53200. It cannot be considered compatible with the deployed backend until that migration and a matching frontend release are coordinated. Migration 53201 also adds a fail-closed eligibility trigger. Since explicit IPL overseas classification is still pending for all 389 players, applying that migration before the verified import would prevent player selections. Hold both migrations and the public frontend release until the data and deployment sequence are reviewed together.

## Hosting options

- **Cloudflare Pages Free** is a possible static host. Its current published limits include 500 builds per month, one concurrent build, and 20,000 files per site. This app builds to a small static Vite site and needs no server-side function for the current design. These limits and terms can change; review them in the account before creating a project. [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/)
- **Vercel Hobby** already has a `vercel.json` SPA fallback in this repository, but the Hobby plan is restricted to personal or non-commercial use. Do not use it for a commercial launch. [Vercel Terms](https://vercel.com/legal/terms), [Vercel Hobby plan](https://vercel.com/docs/plans/hobby)

No provider account, project, domain, or automatic Git deployment connection has been inspected or changed here. A Git push to `main` could start an external hosting deployment if an account is linked, so this work was kept local.

## Build configuration and secrets

Set only these public browser variables in the selected host:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

The publishable/anon key is designed for browser use and must be constrained by RLS and RPC permissions. Never set a service-role key in a `VITE_` variable or include it in a browser bundle. `.env.local` is ignored by Git and must stay untracked. `.env.example` contains placeholders.

The app uses anonymous Supabase Auth, then room-member RPC checks and RLS. Before launch, verify anonymous sign-in is enabled, the database migrations and grants match the app, room sharing works for a second user, and rate limits/abuse controls are acceptable. Do not use the production project for browser testing.

`vercel.json` routes requests through `index.html`; room invitations currently carry the room code in a query string, so refresh uses the same root route. If another host is selected, verify its SPA fallback and query-string handling before publishing.

## Migration and data sequence for a future approved release

1. Back up the database and capture the exact live schema, RPC definitions, grants, and current migration history.
2. Review the PostgreSQL 17 GitHub Actions run and compare its baseline with the then-current live schema.
3. Finish and validate player eligibility evidence. Do not infer overseas status from nationality. Generate import SQL only after every required row has evidence and the roster-bound validator passes.
4. In an approved maintenance window, apply migration 53200 to add room-scoped draft and batting-order RPCs. Deploy the matching frontend only when those RPCs are present.
5. Apply migration 53201 only when the complete verified eligibility import is ready to follow. Its trigger intentionally rejects selections with missing eligibility data. Confirm all 389 rows are populated and re-run the game-rule tests before reopening drafts.
6. Run the production smoke checklist below using two separate test accounts and a controlled test room. Do not use real player data as a substitute for the isolated test suite.

No production migration or import SQL is currently prepared for execution. There is no safe reason to bypass the missing overseas evidence.

## Rollback and recovery

No production migration has been applied from this repository, so there is no new production change to roll back. For a future approved rollout, preserve a database backup plus exact pre-deployment RPC definitions and grants. Treat the migrations as forward-only until a reviewed rollback plan is written against the actual deployment state; do not drop columns or constraints blindly. If the migration fails, stop before deploying the matching frontend. If the app release fails after schema changes, restore the prior frontend and use a reviewed corrective migration or restore plan.

## Production smoke checklist

- Confirm the public app is served over HTTPS and shared room URLs reload correctly.
- Open one room from two independent accounts and verify membership isolation.
- Verify room creation/join, mode-specific franchise selection, toss, every alternating pick, batting order, undo, Impact Player, completion, and realtime refresh.
- Try the same player twice and test every enforced eligibility rule.
- Verify an unrelated signed-in user and an anonymous request cannot read private room state or invoke protected operations.
- Disconnect and reconnect both clients and confirm the saved room state is restored.
- Check mobile and desktop layouts, accessible labels, loading states, and fallback images.
- Check logs for errors and verify that no service-role credential appears in a request or bundle.
