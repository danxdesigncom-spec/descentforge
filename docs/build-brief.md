# DescentForge (Free Tree Family pilot) — Build Brief for Claude Code

**Version:** 2026-11-29 rev. 2 (DescentForge brand applied) · **Owner:** David Rodriguez · **Status:** Finalized for the pilot build

**Product name: DescentForge** (one word, capital D and F). "Free Tree Family" was the working name; it survives only in the titles of the companion docs below. The app shows the DescentForge logo; each tree keeps its own name ("Rodriguez Family") from Tree settings.

This brief is everything needed to build the **Pilot Cut** and launch on **Friday, Dec 4, 2026**. The full requirements live in the *Free Tree Family — Requirements* doc (Claude Docs, 15 tabs). Where this brief and the doc disagree, the doc's "Decisions" and "Defaults taken for the build" tables win. Ask David about anything that isn't covered by either.

Companion files:
- `free-tree-family-schema.sql`: Postgres schema, RLS policies and the Rodriguez Family seed for Supabase. Treat it as authoritative.
- Design mockups: *Free Tree Family — Nine Views* canvas, page "MVP views" (Family, Ancestors, Bloodline, Generation, Person Card).
- Seed sheet: *Rodriguez Family — Starting Tree* (Claude Sheets).
- **Brand:** `brand/` at the project root. Use `brand/design-system/tokens.css` for every colour, font, spacing and radius; `brand/logos/` and `brand/app-icons/` for the logo, favicon and icons; `brand/design-system/brand-book.md` for the rules. Section 8 ("Brand and visual tokens") has the pilot-specific decisions.
- **The mockups predate the brand.** Follow them for layout and behaviour, not colour: where a mockup and section 8 disagree on how something looks, section 8 wins.

---

## 1. What we're building

This is a private, code-gated web app where a family builds a visual tree together. It shows who's who, and makes it obvious who is blood family and who married in. Relatives open a link, type a **Family Code** (no account), see the tree, tap anyone for details, and send corrections that the Owner approves.

**The pilot:** the Rodriguez Family runs from Dec 4 to Dec 31, 2026. David (Owner) and Selena (Editor) build it; the rest of the family views it with the code.

## 2. Timeline

| Date | Milestone |
|---|---|
| Mon Nov 30 | Supabase project, schema, auth, repo scaffold |
| Wed Dec 2 | Family View renders the real tree from the DB; David starts data entry |
| **Fri Dec 4** | **Pilot launch**: link and Family Code sent to the family |
| Fri Dec 11 | Week-1 check-in (viewers, corrections, bugs) |
| Fri Dec 18 | Ancestors, Bloodline, Generation views and "Add myself" live |
| Thu Dec 31 | Pilot ends |
| Fri Jan 8, 2027 | Pilot review |

## 3. Pilot Cut: what ships when

| Area | **By launch (Dec 4)** | During pilot (by Dec 18) | After pilot |
|---|---|---|---|
| Tree data | Owner + Editor sign-in; add/edit people and relationships; Root Couple (auto) | Spreadsheet import if needed | Duplicate merge; GEDCOM |
| Views | **Family View** with Person Card + Pop-up Card | Ancestors, Bloodline, Generation | Saved Views; Phase 2 views |
| Access | Gate screen, one Family Code, lockout, under-18 hiding | QR card; access log screen | — |
| "Who are you?" | Pick yourself from the tree | Add yourself + parents/siblings (Owner approves) | — |
| Corrections | Send a Correction; review list (Owner/Editor) | Email alerts | Activity-log screen with undo |
| Photos | — | Profile photos (private bucket, signed URLs) | Galleries, tagging, stories |
| Search | Basic name search | — | Filter panel |

**If launch slips, cut search first.** Never cut the Gate, under-18 hiding or Send a Correction.

## 4. Stack

- **Next.js** (App Router, TypeScript) on **Vercel**. Confirm with David if his usual stack differs.
- **Supabase:** Postgres, Auth (email magic link + Google), Storage (private bucket `person-photos`).
- Server logic in Next.js route handlers / server actions using the **service-role key on the server only**.
- Suggested libraries (evaluate, don't assume): `relatives-tree` or a custom generation-row layout for the tree; `react-zoom-pan-pinch` for pan/zoom; Zod for validation; Vitest for the rules engine; Playwright for the acceptance flows.
- Env: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `FAMILY_CODE_KEY` (symmetric key for `pgp_sym_encrypt`), `SESSION_SECRET`.

## 5. Access model (get this right first)

| Who | How they get in | Can do |
|---|---|---|
| **Owner** (David) | Supabase Auth; `tree_members.role = owner` | Everything: edit tree, invite Editors, view/rotate Family Code, review corrections, settings |
| **Editor** (Selena) | Supabase Auth via email invite (`editor_invites`) | Add/edit people and relationships, review corrections, view the Family Code |
| **Code viewer** | Family Code at the Gate; **no account** | Read-only view (under-18 masked), "Who are you?", Send a Correction |

Rules:
1. **No anon access to tables.** RLS allows members only (see SQL). Code viewers are served by server code that verifies their guest session and returns a **projected** view of the data.
2. **Gate:** `POST /api/t/[slug]/gate {code, deviceId}`.
   - Normalize the code (uppercase; strip spaces and dashes), sha256 it, and compare with `access_codes.code_lookup`.
   - On success, create a `guest_sessions` row and set an httpOnly, Secure, SameSite=Lax cookie (random token; store only its hash). Expiry = `session_days` (default 30).
   - **5 failures per device or IP in 15 minutes → 15-minute lockout.** Show a bot check (Cloudflare Turnstile or hCaptcha) after 3 failures. Log every attempt in `gate_attempts`.
3. **Every tree URL** (`/t/[slug]/**`), API route and photo URL checks for a member session or a valid guest session; otherwise it serves the Gate only and **returns no person data**.
4. **Rotating the code** revokes all guest sessions (`revoked_at = now()`).
5. Tree pages send `X-Robots-Tag: noindex` and `<meta name="robots" content="noindex">`. The tree slug is random.

### Under-18 projection (server-side, for code viewers only)
- **Minor** = living AND (birth date unknown OR age < 18). **No birth date → treated as a minor.** David and Selena need birth dates entered before launch, or they'll be masked too.
- For a minor, return only: `id`, card name (first + last initial + nickname), `sex`, `familyStatus`, `minor: true`, and relationship links (so the layout still works).
- Never return a minor's birth/death dates, age, location, middle name, full name, photo or bio.
- Signed-in members always get full data.

## 6. Data model

See `free-tree-family-schema.sql`. Core tables: `trees`, `people`, `parent_child` (typed: biological/adopted/step/foster/guardian), `partnerships` (typed; children attach to a partnership through their two parents), `tree_members`, `editor_invites`, `access_codes`, `guest_sessions`, `gate_attempts`, `change_requests`, `activity_log`.

**Calculated, never stored:** family status, relationship labels, generation numbers, living status, minor status, approximate age, display names. Put all of these in one pure TypeScript module (`lib/family-rules.ts`) with unit tests.

## 7. Rules engine (`lib/family-rules.ts`)

### Root Couple
- `root_mode = 'auto'`: the oldest known couple in the **Owner's direct father's line** (follow biological father links up from the Owner's linked person; take that person and their first partner). For the seed this is David alone. When David adds his parents, the root moves up automatically.
- `root_mode = 'manual'`: use `root_person_a/b`.

### Family status (one per person)
1. **Bloodline**: the root people, their direct biological ancestors, and everyone descended from the root through **biological** links only.
2. **Adopted**: anyone linked by an `adopted` link to a parent who is Bloodline or Adopted, plus their descendants (Adopted line). Show an "Adopted" label unless `hide_adopted_label`.
3. **Married-in**: a partner (any partnership type) of a Bloodline or Adopted person who is neither themselves.
4. **In-law**: everyone else in the tree (relatives of Married-in people).
5. **Step** children take the status of the parent they are biologically linked to.
6. **"My side" toggle** (with the Ancestors view, by Dec 18): recompute with the viewer as the reference. Bloodline = the viewer's biological ancestors plus all of those ancestors' biological descendants.
7. Recalculate on every relationship or root change, before the next render.

Seed result: David, Onyx and Orianna are Bloodline; Selena is Married-in. Once Selena adds the Dominguez side, they are In-law.

### Living, age, names
- **Living** = `is_living_override` ?? (no death date AND (no birth date OR birth year > current year − 100)).
- **Approximate age:** living → `About {currentYear − birthYear}`; deceased → `Died at about {deathYear − birthYear}`. Hide the age when the birth year is unknown.
- **Card name:** `First "Nickname" L.` (nickname in quotes only when set), e.g., `Miguel "Mike" A.`.
  - When two people in the tree would show the same card name (case-insensitive), both add the middle initial: `Maria L. A.`.
  - If it's still the same, add the birth year: `Maria A. (1962)`.
- **Pop-up name:** `First M. Last "Nickname"`, e.g., `Miguel R. Alvarez "Mike"`. For minors shown to code viewers, use the card name.

### Relationship labels (to the viewer, once "Who are you?" is set)
MVP set: You, father/mother/parent, son/daughter/child, brother/sister/sibling, half-brother/half-sister, husband/wife/partner, former spouse, grandfather/grandmother, grandson/granddaughter, great-grand-*, uncle/aunt, nephew/niece, first cousin, second cousin, "once removed", father-/mother-/son-/daughter-/brother-/sister-in-law, step-*, "uncle (by marriage)" and "aunt (by marriage)". Fallback: "Relative". Choose gendered terms from `sex`, and fall back to neutral terms when it's unknown. Unit-test every one of these.

## 8. Screens for launch

Code viewer (all phone-first, 360 px and up):
1. **Gate** `/t/[slug]`: DescentForge lockup (`df-lockup-on-dark.svg`), then tree name and cover only; "Enter family code" field (paste OK, case/space/dash-insensitive); "Sign in" link for Owner/Editor.
2. **Who are you?** (after the first entry, skippable): search/pick your person; remembered on the device (`guest_sessions.self_person_id`). Turns on the "You" badge and relationship labels.
3. **Family View** `/t/[slug]` (default): descendants of the Root with partners.
   - Generation rows, oldest at top. Partners side by side with a partnership line; dashed line for divorced/separated. Children hang from the partnership.
   - Pan/zoom/pinch, "Go to me", legend, depth control (2/3/4/All).
4. **Person Card** (160×64 px, every view): avatar with initials (neutral `surface-sunken` disc, initials in Space Grotesk) with a ♂/♀/? badge in `ink-muted`; card name; a bold **Living** or **Deceased** line; years in the data face (`b. 1962` / `1938–2015` / `Under 18`).
   - Border shows family status by **line weight and style, not hue**: Bloodline 2px solid `status-bloodline`; Married-in 1px solid `status-married-in` + ring icon; In-law 1px dashed `status-in-law`; Adopted 1px solid `line-strong` + "Adopted" badge.
   - Card background is `card-surface`; deceased cards use `card-deceased`. The viewer's own card gets a 2px `ember` border, the ember ring on its avatar and a "You" badge (`ember-soft` background, `ember-ink` text). That is the only ember card in the tree. The whole card is a `<button>`.
5. **Pop-up Card** (right-side panel on desktop, bottom sheet on phone; Esc/Close; focus returns to the card).
   - Shows: full name, sex, living status, year born, approximate age, last known location ("Approximate"), relationship to you, family status. Empty fields are hidden.
   - Buttons: **Send a correction**, Focus here, Close. Minors show the under-18 note instead of the fields.
6. **Send a Correction** form (inside the pop-up).
   - Fields: what needs fixing (Year born, Living or deceased, Last known location, Name, Sex, Relationship, Someone's missing, Something else); correct information; note/source (optional); your name (required); email (optional).
   - Submit → "Sent for review"; nothing in the tree changes yet. Rate limit: 10 per device per day.
7. **Search**: name, nickname, middle name, birth surname; accent-insensitive; jump-to centers and pulses the card.

Owner / Editor (desktop-first, responsive):
8. **Sign in** (magic link / Google).
9. **People editor**: add from any card (Add parent / partner / child / sibling, sibling asks which parents are shared). Quick Add fields: first, middle, last, nickname, sex, living/deceased, birth date with precision, last known location. Includes a full edit form, a soft delete with a 10-second undo toast, and a duplicate warning (same name, birth year ±2).
10. **Review list**: a badge with the pending count. Each item shows the person, current → proposed, note, sender and date.
    - Actions: **Approve** (applies the change in a transaction and writes `activity_log` crediting the sender), **Edit then approve**, **Decline** (optional note).
    - Corrections to the same field are grouped; approving one marks the rest `superseded`.
11. **Tree settings**: name and cover; Root mode; **Family Code** (show/copy, rotate, session length); invite an Editor by email; storage used against the 1 GB cap (warn at 80%).

### Brand and visual tokens

Source of truth: `brand/design-system/tokens.css` (generated from `tokens.json`). Import it once at the app root and use the CSS variables; **no hard-coded hex values in components**. These replace the colours in the original mockups.

**Theme:** **dark only for the pilot** (`tokens.css` defaults to dark). The light theme exists in the tokens but ships after the pilot, so it doesn't double the QA before Dec 4.

**Fonts** (Google Fonts): Space Grotesk 500/600 for headings and the wordmark, Inter 400/500/600 for text, JetBrains Mono 400/500 for dates and years. Load them with `next/font/google`.

| Element | Token | Dark value |
|---|---|---|
| Page background | `surface` | `#1C1A19` |
| Tree canvas | `surface-sunken` | `#141312` |
| Card, pop-up, sheet | `card-surface` (= `surface-raised`) | `#262321` |
| Deceased card | `card-deceased` (= `surface-sunken`) | `#141312` |
| Primary text | `ink` | `#EDEAE6` |
| Secondary text (years, locations, labels) | `ink-muted` | `#B5AFA9` |
| Hairlines | `line` | `#3A3634` |
| Control borders, tree lines | `line-strong` / `edge` | `#77706B` |
| Bloodline border (2px solid) | `status-bloodline` (= `ink`) | `#EDEAE6` |
| Married-in border (1px solid + ring icon) | `status-married-in` (= `line-strong`) | `#77706B` |
| In-law border (1px dashed) | `status-in-law` (= `line-strong`) | `#77706B` |
| "You" card border, primary button fill, focus ring | `ember` | `#E8572A` |
| Text on ember (button labels) | `on-ember` | `#1C1A19` |
| "You" badge | `ember-soft` / `ember-ink` | `#3A2219` / `#FF7A4D` |
| Errors (form validation, lockout) | `danger` / `danger-soft` | `#FFA3A3` / `#3D1A1F` |
| "Sent for review", saved | `success` / `success-soft` | `#56C08A` / `#16301F` |

Rules for the build:
- **One ember thing per screen**: the viewer's own card, or the primary button, never decoration. Never white text on ember (fails contrast); use `on-ember`.
- **Family status uses line weight and style plus a symbol or label, not colour.** Bloodline cards stand out by their bright 2px border; married-in, in-law and adopted stay quiet.
- **No sex colours.** The old blue/pink avatar tints are dropped. Sex is shown by the ♂/♀/? badge and announced to screen readers.
- Tree lines: parent–child and partnership lines are `edge`, 2px; divorced or separated partnerships are dashed.
- Logo: `df-lockup-on-dark.svg` in the top-left of every screen at 28–32px tall (mark only below 400px wide). Favicon and home-screen icon: `df-app-icon-ember.svg` (export 32px, 180px, 192px and 512px PNGs).
- Corners: buttons and inputs `radius-md` (10px), cards `radius-lg` (16px; 12px is fine at 160×64), avatars and badges round.
- Icons: Lucide, 1.75px stroke.
- Touch targets ≥ 44px. Never use colour alone: symbol + text always. All text pairs in `tokens.css` pass 4.5:1 in dark.
- Copy follows `brand/design-system/voice-and-copy.md`: sentence case, verb-first buttons, no exclamation marks, no emoji.

## 9. Seed data

`free-tree-family-schema.sql` seeds the **Rodriguez Family**:

| Person | Relationship | Role | Family status |
|---|---|---|---|
| David Rodriguez | Self | Owner (linked) | Bloodline (current Root) |
| Selena Dominguez | Wife | Editor (invite in app) | Married-in |
| Onyx Rodriguez | Son | Code viewer | Bloodline |
| Orianna Rodriguez | Daughter | Code viewer | Bloodline |

Birth dates, middle names, nicknames and locations are intentionally blank. David fills them in the app (or in the Starting Tree sheet) before launch.

## 10. Acceptance criteria (must pass before Dec 4)

**Gate & privacy**
- [ ] A visitor without a session who opens any tree URL sees only the Gate, and the API returns no person data or photo URLs.
- [ ] 5 wrong codes from one device in 15 minutes → locked for 15 minutes.
- [ ] Rotating the Family Code ends every guest session on its next request.
- [ ] A code viewer opening the pop-up of a person under 18 (or with no birth date) sees only name, sex and the under-18 note; a signed-in member sees everything. Verified at the API layer, not just the UI.

**Cards & pop-up**
- [ ] A deceased person's card shows "Deceased", birth–death years and the `card-deceased` background.
- [ ] Unknown sex shows "?", and the screen reader announces "sex unknown".
- [ ] The card name is first + last initial + nickname; colliding names add the middle initial.
- [ ] Clicking a card or pressing Enter opens the pop-up within 200 ms; Esc closes it and returns focus to the card.
- [ ] Born 1962 and living, viewed in 2026 → "About 64"; born 1938, died 2015 → "Died at about 77".
- [ ] A missing location hides the location row.

**Classification**
- [ ] In the seed tree: David, Onyx and Orianna are Bloodline; Selena is Married-in.
- [ ] After adding David's parents, the Root moves up automatically and David's siblings become Bloodline.
- [ ] An adopted child of a Bloodline parent is Adopted, not Bloodline.
- [ ] Selena's parents (once added) are In-law.

**Corrections**
- [ ] A code viewer submits a correction with a name → "Sent for review", and the tree is unchanged.
- [ ] Submitting without a name is blocked with the message "Add your name so the owner knows who sent this".
- [ ] Owner approves → the person updates, `activity_log` credits the sender, and the change can be undone.
- [ ] An 11th correction from one device in a day is refused with a "try tomorrow" message.

**Performance & access**
- [ ] The Family View is usable at 360 px wide.
- [ ] Pan and zoom stay smooth with 200 people.
- [ ] Every control is reachable by keyboard; text contrast is ≥ 4.5:1.

**Brand**
- [ ] Components use `tokens.css` variables only: a search for `#` hex values in component styles finds none outside the tokens file.
- [ ] The DescentForge logo shows on the Gate and in the app header; the favicon is the ember app icon.
- [ ] Only the viewer's own card uses ember; Bloodline, Married-in, In-law and Adopted cards are distinguishable in greyscale.

## 11. Out of scope for the pilot

DNA, records search, public trees, tree merging, native apps, chat, real-time co-editing, Spanish UI (Phase 2), Contributor role, multiple or scoped codes, galleries/tagging/stories, PDF/poster export, GEDCOM, billing.

## 12. Suggested first tasks for Claude Code

1. Scaffold Next.js + Supabase; run `free-tree-family-schema.sql`; create the private `person-photos` bucket. Import `brand/design-system/tokens.css`, load the three fonts, and add the logo and favicon from `brand/`.
2. Write `lib/family-rules.ts` + tests (status, root auto, living, minor, age, names, labels) against the seed plus a messy 60-person fixture (remarriage, half-siblings, adoption, cousin marriage).
3. Build the gate, sessions, lockout and the under-18 projection API with tests.
4. Build the Person Card and Pop-up Card components to the brand tokens in section 8. `brand/design-system/components/bundle.js` (PersonCard, Avatar, Badge, Button, TextField) is a styling reference, not a dependency; port the patterns into the app's own components.
5. Build the Family View layout + pan/zoom.
6. Build the Owner/Editor sign-in, People editor and Tree settings (Family Code, Editor invite).
7. Build Send a Correction + Review list.
8. Build Search.
9. Run the acceptance checklist end to end (Playwright); deploy to Vercel; David enters birth dates; send the code.

**Ask David before:** changing the stack, adding any public route, weakening the under-18 rule, or cutting anything other than Search from launch.
