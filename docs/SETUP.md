# Going live: Supabase + Vercel

Preview mode needs none of this. Do these steps once, before sending the Family Code.

## 1. Supabase

1. Create a project in your own org (not `behavior-logger`). Region: US West.
2. SQL editor → run, in order:
   1. `supabase/migrations/0001_schema.sql`
   2. `supabase/migrations/0002_app_adjustments.sql`
   3. `supabase/seed.sql` (Rodriguez Family). Note the tree's slug: `select slug from trees;`
3. Authentication → Providers: Email on. Turn **off** "Allow new users to sign up" (sign-in is invite-only). Optional: Google.
4. Authentication → URL configuration: Site URL = your Vercel URL; add `https://<your-domain>/auth/callback` to Redirect URLs.
5. Storage: create a **private** bucket `person-photos` (photos come in a later round).

## 2. The Owner account

1. Authentication → Users → **Invite user** with David's email. Accept it from the email.
2. SQL editor:

```sql
insert into public.tree_members (tree_id, user_id, role, linked_person_id)
select 'a0000000-0000-4000-8000-000000000001', u.id, 'owner', 'b0000000-0000-4000-8000-000000000001'
from auth.users u where u.email = '<DAVID_SIGN_IN_EMAIL>';
```

3. Sign in at `/signin`, open **Manage → Family code → Make the first code**.
4. **Enter birth dates for David, Selena, Onyx and Orianna.** Anyone without one is shown to code viewers as "Under 18".
5. Manage → Editors → invite Selena (linked to her card). Supabase emails her.

## 3. Vercel

1. Import `danxdesigncom-spec/descentforge`. Framework: Next.js.
2. Environment variables (Production and Preview): everything in `.env.example`. Generate `FAMILY_CODE_KEY` and `SESSION_SECRET` with `openssl rand -base64 32`.
3. Deploy. Open `/t/<slug>`: you should see only the Gate.

## 4. Before sending the code

- [ ] Run the acceptance tests locally (`npm run build && npm run test:e2e`)
- [ ] Birth dates entered for all four
- [ ] Decide the per-IP limit (`GATE_IP_LIMIT`): 5 per the brief, 20 suggested so shared Wi-Fi at a gathering doesn't lock everyone out
- [ ] Backups: the Supabase free plan has none and pauses after a week idle. Weekly export or Pro before the pilot ends.
