# JarEasy 🫙

A super-easy budget app for college students, built for Abbie.
**It's not a ledger, it's a jar-glancing app.** Glance at the big jars,
see % full and $ to go, get one answer to "am I okay?" — done. Tell it what
you made and it splits the money into jars. Rent fills heavy until it's
covered, then rent drops out and food/gas/self automatically get bigger shares.
No dates to fill out, no register, no category homework.

No account. No bank link. No tracking. Data lives in `localStorage` on her phone.

## Try it / put it on her phone

The app is plain static files (`index.html`, `styles.css`, `app.js`, `logic.js`,
`manifest.webmanifest`, `sw.js`, icons). Any static host works:

- **GitHub Pages (recommended):** create a repo, drop these files in, enable
  Pages, send Abbie the URL. She opens it, then:
  - iPhone Safari: Share ⎙ → **Add to Home Screen**
  - Android Chrome: ⋮ → **Install app** (or the in-app "Add to home screen" button)
- **Cloudflare Pages / Netlify Drop:** drag the folder in, same result.
- Opening `index.html` directly from disk also works for a look, but install +
  offline (service worker) need HTTPS hosting.

Once installed it works fully offline. **Backup:** ⚙️ Plan → Export backup
(JSON) before switching phones; Import restores it. Clearing browser data
erases the jars, so the export matters.

## Onboarding: two taps (three with location)

Too much to fill out kills college apps, so setup is:

1. **Where are you?** First an explicit consent ask — *"📍 Can JarEasy
   use your location to guess your college town and rent?"* with
   **Yes, use my location / No thanks** and a plain privacy line (used
   once, not stored or tracked, only the city guess kept). Location is
   **never requested on load**; only the Yes tap may ask the browser.
   No thanks (or a denied browser prompt) changes nothing — the choices
   below still work with plain defaults. A Yes guesses the college town (nearest of ~90 known college towns, Texas
   included: Lubbock/Texas Tech, College Station, Austin, San Marcos…)
   and a cost tier (low / medium / high / very high), so rent, groceries,
   eating out, and gas start at local-ish guesses (Lubbock: rent $550;
   Austin: $1,050; NYC: $1,350). A free no-key reverse geocode
   (BigDataCloud client API) names the actual city when online; offline or
   denied, the nearest-town guess or plain mid-cost defaults apply.
   **It never blocks:** skip it and just pick. Coordinates are used in the
   moment only — the app stores just the city/state/tier guess, never the
   exact location, and shows it in ⚙️ Make it yours.
   Then one tap: **🛏️ Dorm / 🏠 Apartment / 🏡 At home**.
2. **Money in your account?** Optional amount, then one tap:
   **🫙 Split it into jars / 🛟 Keep it as a buffer / ⏭️ Start from zero.**

Done — usable. Family help, income type, percentages, cycle settings all
moved to **⚙️ Make it yours** (Plan) as optional later edits; nothing was
removed, it's just not homework up front. Greek-life and 4-jar presets
also live there.

## The glance (home screen)

One headline answers **"am I okay?"** — ✅ You're okay (rent covered, or
jars ≥70% full), 🫙 Getting there, 🌱 Just getting started, or
⚠️ Careful — one jar is over. Under it: **$ in jars · % full · $ to go**,
then big jars with % full and "$X to go · $Y in" on each. Family/loan-covered
money never counts against the student. Recent pay/spend lists are
collapsed behind an optional "Recent" toggle (undo only) with **no dates
shown** — it's not a ledger. The rent pace banner only appears when rent
is actually at risk; good news lives in the glance headline.

## How the split works (the waterfall)

Each jar has a **monthly target** (rent $650) and a **weight** (rent 45%).
On every payment:

1. Jars already at target sit out.
2. Remaining weights **re-normalize to 100%** — Brandon's original
   60/20/20/10 (=110%) becomes 54.5/18.2/18.2/9.1 until rent fills, then
   40/40/20 after. Weights are priorities, not literal percents.
3. No jar gets more than its remaining target. If a big check finishes
   rent mid-split, the overflow is **re-split** among the still-open jars
   at their new shares, in the same payment.
4. An open-ended jar (Fun/Self, no cap) catches whatever is left, so
   money never vanishes. If none exists, one is created.
5. All math is integer cents with largest-remainder rounding — splits always
   sum exactly to the amount entered.

**Priority mode** (⚙️ Plan) is the alternative: jars fill one at a time in
list order — rent completely first, then the next. Percentage mode is the
default because food/gas still need money while rent is filling.

**Undo** reverses the last payment exactly (allocations are stored).

## 🧾 I spent money

A big **🧾 I spent money** button sits right below **💸 I got paid**.
Flow: **amount → which jar? → Take it out**. The jar chips are always
visible — jars aren't optional: every spend comes out of a jar
(last-used/suggested is pre-picked, fully family/loan-covered jars are
excluded), and the confirm button stays disabled until an amount and a
jar are chosen. No jar fits? **+ New jar** makes one inline (name +
emoji quick-pick, monthly target optional) and chooses it immediately.
Optional note, jar drains with an animation, shows what's left.

**📍 I'm at…** (optional, in the spend sheet) guesses the jar from where
she is: tap it and JarEasy asks first — *"Can JarEasy use your
location to guess where you are?"* **Yes / No thanks**, plain privacy
line, never auto-requested. A Yes does a one-time geolocation + no-key
OpenStreetMap nearby-places lookup (Overpass, ~180m) and infers the
place type: restaurant → Eating Out, gas station → Gas, grocery →
Groceries, coffee → Coffee/Eating Out, store → Fun/Self; the place name
pre-fills the note. Can't identify it (or No thanks, or denied)? Tap a
type chip instead — **Restaurant / Gas / Grocery / Coffee / Store /
Other** — same jar suggestion, no location needed. Coordinates are used
in the moment and never stored or tracked.
**No dates** anywhere in the flow. Every screen/sheet/step also starts
scrolled to the top — no mid-scroll landing.

**Overspend is simple, not punished:** spend more than a jar has and it
goes negative in red — "⚠️ Over by $15 — next pay fills this first." The
next income refills red jars to $0 (in list order) before splitting
the rest, in both percentage and priority modes. Debt carries across
cycle rollover; it is never swept away or silently forgiven. **Undo last
spend** restores the jar exactly, even out of negative. A small
"Recent spends" list shows only the last few (for fixing typos) — still
not a ledger. The per-jar "Spent from this jar?" shortcut uses the
same flow and records the same way.

### 📸 Photo of receipt

In the spend flow, **📸 Photo of receipt** opens the camera/file picker.
Reading happens **on the phone**: native `TextDetector` where the browser
has it, otherwise Tesseract.js (loaded from CDN once; recognition itself
runs locally in the browser). The photo is **never uploaded**, is shown
only in the sheet so she can check against it, and is discarded when the
sheet closes — it is not stored.

The parser pulls merchant, subtotal, tax, tip, and total internally
(date too, but it's never shown or asked for — Brandon: no dates), including
best-effort handwritten **Tip/Gratuity + Total** lines: tip written with a
new total is matched, tip written alone is added on top of the printed
total, and a second larger total is treated as a handwritten total with
the difference as tip. Printed *suggested*-tip guides (15%/18%/20%) are
ignored. It suggests a jar (restaurant → Eating Out, grocery store →
Groceries, gas station → Gas / Transport).

**Nothing auto-saves.** The confirm is just the amount (editable) plus
optional tip (handwritten tips are the easy misread) and where; editing
the tip recomputes the amount. Only tapping **"Take it out of …"** (with a jar chosen) records the spend. No date field, no subtotal/tax form.
If OCR fails or she's offline the first time, it falls back to manual
entry with the jar pre-picked — amount typing always works.

## 💰 Starting balance: split it, buffer it, or skip it

Onboarding screen 2 asks **"Money in your account?"** (optional amount)
with three one-tap choices:

1. **🫙 Split it into jars** — split with the same waterfall/percentages,
   so jars start realistic instead of at zero.
2. **🛟 Keep it as a buffer** — jars start at $0; the amount is remembered
   as a **safety cushion** on the home screen, not allocated.
   **Apply buffer to jars** splits it in later (red jars refill first);
   **Remove buffer** just stops remembering it.
3. **⏭️ Start from zero** — ignore it.

## 🏦 Sync to my account balance

Jars drift from real life. **🏦 Sync to my account balance** (home
screen or ⚙️ Plan): type the actual balance, see the difference vs the
jars total, and choose:

- **Adjust Fun/Self only** — difference added to / removed from the
  open-ended jar (may go red; next pay refills it). Everything else
  stays put.
- **Re-split everything** — ignore current fills and re-split the balance
  from zero with her percentages; overspend red clears.

A remembered buffer is respected: jars are synced to
*actual − buffer*, so the cushion stays unallocated. Last sync is shown
and **Undo last sync** restores prior fills. Still no bank login — just
the number she types.

## College presets & recommended percentages

Onboarding is just living situation (Dorm / Apartment / At home) plus the
optional location tier guess for rent/food/gas targets. The presets below
are the starting point; Greek-life and 4-jar presets, percentages,
targets, and family help are all editable later in ⚙️ Make it yours.

### 🏠 Off-campus apartment (rent + roommates) — default
| Jar | Target | Weight | Why |
|---|---|---|---|
| Rent | $650 | 45% | The boss level. Heavy until covered, due day 1, pace warnings. |
| Groceries | $220 | 15% | Real food, separate from fun food so neither lies. |
| Eating Out | $120 | 8% | College social life is eating out; budget it, don't ban it. |
| Gas / Transport | $140 | 9% | Lubbock = driving. Parking permits spike here. |
| Utilities + Wi-Fi | $90 | 7% | Roommate-split bills people forget until shutoff notices. |
| Phone | $55 | 4% | Small, fixed, due-dated. |
| School / Books | $80 | 4% | Rolls over to absorb textbook/access-code spikes. |
| Savings | $75 | 5% | Small enough to survive, builds the emergency cushion. |
| Fun / Self | no cap | 3% | Open-ended overflow catcher; grows once rent is done. |

Plan total ≈ $1,430/mo. At ~$900/mo income the targets scale down and the
weights still work — rent just takes more shifts to cover, which the pace
banner calls out honestly.

### 🛏️ Dorm + meal plan
Snacks/Extras 20% ($120) · Eating Out 15% ($100) · School/Books 15% ($100) ·
Transport/Parking 10% ($80) · Phone 10% ($55) · Laundry/Toiletries 8% ($50) ·
Savings 10% ($75) · Fun/Self 12% (open). Housing/food are prepaid, so the
danger is death-by-snacks and start-of-semester spikes — hence School rolls over.

### 🏡 Living at home
Savings 30% ($200) · Gas 18% ($140) · School 14% ($100) · Food/Eating Out 14%
($120) · Phone 8% ($55) · Fun 16% (open). No rent = the one time in life
30% savings is easy. Take it.

### 🏛️ Greek life / org dues
Dues 32% ($250, due day 1) · Groceries 16% ($180) · Eating Out/Social 13%
($140) · Gas 10% ($120) · School 8% ($80) · Savings 7% ($60) · Phone 6% ($55) ·
Fun 8% (open). Dues behave like rent: fixed, dated, non-negotiable.

### 🫙 Keep it simple (Brandon's original)
Rent 55% ($650) · Food 18% ($250) · Gas 12% ($140) · Self 15% (open).

**Add-jar suggestions** built in: Travel Home ✈️, Subscriptions 🎧,
Giving 💛, Textbooks 📖, Car/Repairs 🚗, Emergency 🛟, Coffee ☕.

## College-specific features

- **Income types (optional):** amount + Split is the whole flow; "What kind?"
  expands Pay / Shift / Paycheck / Tips / Gig / Allowance / Family help /
  Aid refund / Other only if she cares.
- **Financial-aid refund spread:** choosing "Aid refund" asks how many months
  to spread it over (default 4). Targets scale ×months for that split, so a
  $2,500 refund reserves future rent instead of dumping $1,070 into Fun
  (verified in tests). Jars show "Reserved ahead ✓" above 100%.
- **Semester mode:** 16-week cycle instead of monthly,
  for students who think in semesters. Monthly mode has a custom reset day
  (e.g. rent due date).
- **Rollover per jar:** School/Savings/Rent leftovers carry forward
  (including reserves above target); Groceries/Eating Out leftovers sweep
  into the open jar at cycle end. New cycle auto-starts with a toast.
- **Rent pace banner:** "$130 to go on Rent, due in 5 days — on pace," or a
  warning with the $/day needed. When rent completes: confetti + "the rest
  just got a bigger share."
- **Customization:** add/edit/delete/reorder jars; name, emoji, color,
  target (blank = no cap), weight, due day, rollover, on/off. Edit screen
  shows the jar's effective share of the next payment live.
- **Accessibility/mobile:** 48px+ tap targets, big type, labels/roles,
  focus outlines, `prefers-reduced-motion` respected, safe-area padding.

## 💛 Help from family (parents, grandparents, loans, scholarships)

Real college budgets are rarely 100% student-paid, so every jar asks
**"Who covers this?"** (tap a jar → 💛 Who covers this?):

- **Me** — default, student pays it all.
- **Family covers all** — e.g. Grandma pays the phone bill. Student part $0,
  jar sits out of every split, jar shows striped 💛 "Covered ✓".
- **Family covers part** — $ amount or % (e.g. Rent $650, Mom covers $400,
  your part $250). The covered portion comes off the student's target
  automatically; the jar fills in two layers — striped covered portion at
  the bottom, student's own fill above it — and the card reads
  "Rent $650 — Mom covers $400, your part $250".
- **Student loans** — all or part. Fully loan-covered jars show
  "🎓 Covered by loans — no cash needed" and sit out of splits. Optional
  gentle borrowed-awareness tracking: "Loans cover $200/mo (about $800 this
  semester) — just so you know, no shame in it."
- **Scholarship** — all or part, named (e.g. "Merit scholarship").
- **Split** — a custom covered total from more than one source
  ("Mom + loans", with the loan portion tracked separately if wanted).

How it behaves:

- The jar target is always the **total cost**; help only shrinks the
  student's part. If help stops or changes, edit the jar and the target,
  waterfall, and rent pace warning recalculate instantly — money already
  filled still counts.
- **Not in onboarding anymore** (too much to fill out): set help up later
  by tapping a jar → "Who covers this?", or via ⚙️ Make it yours →
  💛 Help from family. Same logic, zero upfront homework.
- **💛 Family help income:** when family sends money, choose "Family help"
  in *I got paid* and send it straight to a named jar (fills the
  student's part first, overflow splits normally) or split it like pay.
- A home banner summarizes help: "💛 Mom + Grandma cover $455/mo — your
  jars only ask you for your part." The hero "monthly plan" total is
  the student's part only.
- **Privacy:** no parent account or login in v1 — helpers see nothing.
  ⚙️ Plan → "💌 Copy thank-you snapshot" makes a shareable text update
  ("Rent: you cover $400, my part is $250… Thank you!") she can paste
  into a message when she chooses.

## Example walkthrough

Off-campus preset, $184 shift:
Rent +$83 (45%) · Groceries +$28 · Gas +$17 · Eating Out +$15 · Utilities +$13 ·
Savings +$9 · Phone +$7 · School +$7 · Fun +$5 (rounding to the cent in-app).
Once Rent hits $650 it exits; the next $184 splits Groceries ~27%, Gas ~16%,
Eating Out ~15%… — same weights, bigger shares, zero settings changed.

## Tests

`node test-logic.mjs` — 147 cases, all passing: weight normalization
(60/20/20/10), rent filling mid-split with overflow re-split, post-rent
re-normalization (40/40/20), cent rounding sums, overflow-to-Extra,
priority waterfall order, undo restoration, rollover carry + sweep,
zero income, a $2,500 refund respecting every cap, and help-from-family:
partial cover ($ and %) reducing the student target, full cover and
loan-covered jars excluded from the waterfall, scholarship/split
sources, borrowed-amount tracking, family-help income directed to a
jar with overflow re-split, help removal restoring the full target,
rollover sweeping past fully covered jars, spending (decrement,
overspend negative, undo out of negative, next income refilling red
first in both modes, debt carrying across rollover), starting-balance
split (sums, caps, covered excluded, negative to open jar), buffer
apply, reconcile (adjust-open up/down, re-split clearing red, buffer
respected), and receipt parsing (printed total, handwritten tip + total,
tip-only added on top, suggested-tip guides ignored, second-total tip
inference, grocery/gas/restaurant jar suggestions, OCR-garbage
fallback to manual), location guessing (Lubbock/Texas Tech low tier,
Austin high, NYC very high, far-away no city claim, reverse-geocode
parsing incl. unknown-city state tier), spend-requires-a-jar gate (no jar/no amount/covered/inactive
rejected, inline new-jar creation normalized + spendable), place
guess (OSM tag/name inference, jar suggestion incl. coffee-jar
preference, nearby-places parsing), and the glance headline
(rent covered = okay, over jar = careful, family-covered rent counts
only the student's part).
`logic.js` is shared verbatim between the app and the tests.

## Privacy & limits (honest)

- Amounts only, on-device. Nothing leaves the phone; there is no server.
  The one exception she explicitly opts into (Yes on the consent ask;
  never requested on load): location sends coordinates
  once to a free reverse-geocode lookup to name her city, and in the
  spend sheet's 📍 I'm at… (same explicit Yes) once to OpenStreetMap
  to guess the restaurant/gas station/grocery/coffee shop. Nearest-town
  guessing itself is on-device and works offline. Only the city/tier
  guess is stored — never exact coordinates — and skipping location
  changes nothing else.
- It does not move real money or know her bank balance — it's an allocation
  habit/visual, like cash-stuffing envelopes. She still pays rent from her bank.
- One device in v1 (export/import to move). Parent read-only view, sync, and
  streaks are possible later; validate with Abbie + friends first. Help
  tracking is the student's own note of who covers what — it doesn't verify
  payments or notify helpers.
- Research context: `../paycheck-jars-app-research.md` — the concept
  exists (RexFlow, North, Ledgium), but target-driven reallocation +
  shift-first input + no ledger is the gap this fills.
