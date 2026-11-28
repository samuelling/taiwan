# Taiwan 2027 trip dashboard

Live site: **https://linglab.org/taiwan/**

A family trip dashboard for Jun 25 – Jul 10, 2027 (Boston → Hong Kong → Taiwan, 13 nights, 5 home bases).

## How it's built

- `data/trip.json` holds **everything**: flights, days, stays, transport, budget, weather, risks, checklist, sources.
- `index.html`, `style.css`, `app.js` only lay that data out. You should never need to touch them to update the plan.

## Updating the plan

**From the dashboard (easiest)**

1. Click **Edit** (top right). Change statuses (estimate / to book / booked), add confirmation numbers, hotel names, amounts paid, notes, and day plans. Checklist boxes can be ticked any time.
2. A dark bar appears at the bottom. Your changes live **only in your browser** until you save them.
3. Click **Copy data.json**, then **Open GitHub editor**. In the editor, select all, paste, and click **Commit changes**.
4. The live site updates in about a minute. Reloading the dashboard then clears your draft automatically.

If the other person saved changes while you had a draft open, the page warns you, so you don't overwrite their edits.

**Directly on GitHub**

Open `data/trip.json` on GitHub, click the pencil icon, edit, and commit. Keep it valid JSON (commas between items, double quotes). If the page shows "Couldn't load data/trip.json", the JSON has a typo.

## Data rules

- Nothing is booked until its `status` is `"booked"`. Flight prices are Google Flights estimates from Nov 27, 2026, not quotes.
- `null` means unknown and shows as "unknown". Don't fill it with guesses.
- Flight times are local to each airport.
- Optional fields the dashboard adds when you fill them in: `confirmation`, `cost_usd`, `hotel` (on stays and ground transport), `confirmation` on each flight leg, and `summary.flight_paid_usd` for the actual flight total.

## Editing access

To commit, you need write access to this repo: Settings → Collaborators → add the other person's GitHub account.
