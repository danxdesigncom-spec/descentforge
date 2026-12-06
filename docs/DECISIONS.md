# Decisions and judgment calls (V1 rebuild, Dec 1 2026)

| Topic | What the app does | Why |
|---|---|---|
| Look | DescentForge design system: dark charcoal + ember, status by border weight/style plus a symbol or label, ♂/♀/? badge, no sex colours | Brand README (Nov 29) supersedes the mockup's light tokens |
| Root (auto) | Oldest man in the Owner's biological father line + the **mother of the next person down** (falls back to his first partner). Where no father is recorded the line continues through the mother (Dec 5). Owner alone when he is the top of his line | Keeps the seed rule (David alone) and avoids rooting on a second wife; adding only a mother still grows the tree |
| Step children | Status comes from biological/adoptive links only, so a step child takes their biological parents' line (Married-in parent → In-law) | Brief §7.5 |
| Year-only births | Count as the younger possible age (born Dec 31) | An uncertain 17/18 stays protected |
| Minors for code viewers | Card name only (no middle initial or birth year, even on a name collision), no last name in search | Brief §5 plus collision edge case |
| Link types for code viewers | Hidden adoptions show as biological; a minor's foster/guardian links show as step | Link types can't reveal what the cards hide |
| Family Code storage | AES-256-GCM in the app server (`FAMILY_CODE_KEY`), stored as text; lookup is sha256 of the normalized code | The key never goes to Postgres |
| Code format | 10 symbols, no 0/O/1/I/L, shown as `XXXXX-XXXXX` | Easy to read aloud |
| Gate limits | 5 wrong codes per device **or** per IP in 15 minutes (configurable). Turnstile after 3 when keys are set | Brief §5; per-IP value is an open question |
| "Every visit" sessions | Browser-session cookie, server row expires after 12 hours | |
| Corrections that can't auto-apply | Relationship, Someone's missing, Something else: "Mark done" after the Owner edits the tree | Too structural to apply blindly |
| Undo | Every people/relationship change and approval is in the activity log with before/after; undo refuses if the field changed again since | |
| Sign-in | Invite-only (Supabase `shouldCreateUser: false`); the Owner is linked by SQL at setup | Avoids an in-app "claim owner" path |
| Server access | All reads/writes go through route handlers with the service role after an explicit member/guest check; RLS stays members-only as a second wall | Brief §5.1 |
| Family View: both sides (Dec 5) | Centred on a couple: the viewer if they have a partner, else the Owner. One partner's family (the Root's tree) on the left, the other partner's parents, brothers, sisters and their families on the right, the couple's children below. "Generations shown" counts up and down from the couple. Falls back to the Root's tree when there is no couple | David's pilot feedback: add his and Selena's parents and siblings and see the view grow. Bloodline keeps the Rodriguez-only tree |

## Not in this round

Profile photos, QR code cards, email alerts for corrections, spreadsheet import, access-log screen, "Add yourself" (guests can use "Someone's missing" meanwhile), light theme, Spanish.
