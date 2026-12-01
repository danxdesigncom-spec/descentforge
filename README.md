# DescentForge

A private, code-gated family tree that a family builds together. Relatives open a link, type a **Family Code** (no account), see the tree, tap anyone for details, and send corrections that the Owner approves.

Pilot: the Rodriguez Family, Dec 4–31, 2026. Brief: [`docs/build-brief.md`](docs/build-brief.md).

## Run it on your computer (preview mode)

Needs Node 20 or newer.

```bash
npm install
npm run preview        # http://localhost:3000
```

With no Supabase settings the app runs in **preview mode**: data lives in `.data/local-db.json`, seeded with

| Tree | Family code | What it's for |
|---|---|---|
| Rodriguez Family | `ROD-2026` | The real pilot seed (4 people, no birth dates yet, so code viewers see everyone as "Under 18") |
| Alvarez Demo Family | `DEMO-2026` | A fictional 34-person tree with remarriage, step and half siblings, adoption, cousins, minors and deceased people |

Sign in at `/signin` as a sample Owner or Editor (David, Selena or Daniel). Nothing is emailed or published. Delete `.data/` to start over.

## Tests

```bash
npm test                 # rules engine, projection, gate, corrections, layout (129 tests)
npm run build && npm run test:e2e   # browser acceptance checklist (Playwright)
```

## Going live

See [`docs/SETUP.md`](docs/SETUP.md): Supabase project, migrations, environment variables, Vercel, and linking the Owner.

## How it's built

| Path | What it does |
|---|---|
| `src/lib/family-rules.ts` | Pure rules engine: Root, family status, generations, living, minor, age, card names, relationship labels |
| `src/lib/projection.ts` | What the browser receives. Code viewers get a minor-masked projection, with a runtime leak guard |
| `src/lib/layout.ts` | Family/Bloodline (descendants) and Ancestors (pedigree) layouts |
| `src/server/service.ts` | Gate, sessions, lockout, corrections, review, people editor, undo, settings |
| `src/server/store/` | Data access: `local.ts` (preview JSON file) and `supabase.ts` (service role, server only) |
| `src/app/api/t/[slug]/…` | Route handlers; every one checks member or guest access first |
| `supabase/migrations/` | `0001_schema.sql` (from the brief) and `0002_app_adjustments.sql` |

Judgment calls and differences from the brief: [`docs/DECISIONS.md`](docs/DECISIONS.md).
