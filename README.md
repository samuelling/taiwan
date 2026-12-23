# Taiwan 2027 trip dashboard

Live site: **https://linglab.org/taiwan/**

A family trip dashboard for Jun 25 – Jul 11, 2027 (Boston → Taiwan, 13 nights → Hong Kong, 1 night → Boston).

## Tabs

Trip (timeline, map, one day at a time) · Flights & docs (boarding passes with everyone's seats, plus the Critical Docs folder) · Stays · Places · To do (checklist, bookings, budget) · Tips.

## How it's built

- `data/trip.json` holds **everything**: flights, days, stays, transport, budget, weather, risks, checklist, sources.
- `index.html`, `style.css`, `app.js` only lay that data out. You should never need to touch them to update the plan.

## Updating the plan

**From the dashboard (easiest)**

1. Click **Edit** (top right). Change statuses (estimate / to book / booked), add hotel names, amounts paid, notes, and day plans. Checklist boxes can be ticked any time.
2. A dark bar appears at the bottom. Your changes live **only in your browser** until you save them.
3. Click **Copy data.json**, then **Open GitHub editor**. In the editor, select all, paste, and click **Commit changes**.
4. The live site updates in about a minute. Reloading the dashboard then clears your draft automatically.

If the other person saved changes while you had a draft open, the page warns you, so you don't overwrite their edits.

**Directly on GitHub**

Open `data/trip.json` on GitHub, click the pencil icon, edit, and commit. Keep it valid JSON (commas between items, double quotes). If the page shows "Couldn't load data/trip.json", the JSON has a typo.

## Photos, videos, map

- `places` in `data/trip.json` lists every spot with a photo (Wikimedia Commons, each linked to its credit page), map coordinates, and a `video_query` used for the ▶ Videos button (a YouTube search). Add `"video_url"` to a place to point the button at one specific video instead.
- Each day's `places` decides which photos and pins show for that day; `travel` lists the day's driving, trains and flights; `routes` draws the (approximate) lines on the map.

## Stays

Pick a stop to see its shortlist (`lodging_options`), sorted booked → favorite → option → fallback. In edit mode each card has a status menu. Price badges compare listed price ÷ nights with `summary.lodging_budget_per_night_usd` ($300 preferred, $450 max).

## Flights & Critical Docs

`critical_docs` holds each booking: flights, fees, price, and `seating` (who sits where, drawn as the little seat maps). **This site and repo are public, so never put a booking reference or confirmation code here.**

## Data rules

- Nothing is booked until its `status` is `"booked"`. Lodging prices are estimates from Nov 29, 2026 searches, not quotes.
- `null` means unknown and shows as "unknown". Don't fill it with guesses.
- Flight times are local to each airport.
- Optional fields the dashboard adds when you fill them in: `cost_usd` and `hotel` (on stays and ground transport).

## Editing access

To commit, you need write access to this repo: Settings → Collaborators → add the other person's GitHub account.
