# Azapak · Closed-Loop Instructions

![Azapak](assets/azapak-logo.png)

A web tool for **closed-loop instructions** at Azapak (paper products manufacturing).
An instruction is only finished when the person who gave it hears that it is done.

**Open the tool:** https://ulrichcupido-droid.github.io/azapak-performance/
Works in any browser on desktop, iPhone and Android. You can install it like an app: Android → ⋮ → *Add to Home screen*; iPhone → Share → *Add to Home Screen*.

## The loop

1. **Instruct:** the giver states what, who, by when and to what standard.
2. **Read back:** the executor repeats the instruction in their own words and the giver confirms it.
3. **Report back:** when done, the executor reports the result without being chased. If it can't be done, they escalate before the due time.
4. **Verify & rate:** the giver rates 1–5 (3 = meets the requirement, 4–5 for overachieving):
   - read-back
   - timeliness
   - report-back quality
   - outcome

   A rating of 2 or less needs a remedial action.

## Features

- **Giver dashboard:**
  - open, awaiting read-back, overdue, escalated, to verify, closed;
  - chase, give direction, verify and rate from the dashboard.
- **My instructions:** each executor's to-do list and their own closed-loop score.
- **Scores per individual:**
  - read-back %;
  - read-back accuracy;
  - on time %;
  - reported without chasing %;
  - average report time;
  - escalations;
  - the four rating dimensions and the closed-loop score.

  Givers are measured too: verified within 24 h and overdue open items. Scores export to CSV.
- **People:**
  - add people one by one;
  - import a CSV file (template in `samples/`);
  - receive the employee list from the Melitta Hub.

  Roles are Administrator, Supervisor and Employee. Each person signs in with a PIN.
- **WhatsApp feedback:**
  - each step prepares a message (issued, read-back, completed, escalated, reminder, rating and remedial action);
  - the message opens in the user's own WhatsApp (`wa.me` link), ready to send.
- **Melitta Hub link:** opened inside the Hub (Performance Management → 🔁 Closed-loop, or Peer Review → 🔁 Closed-loop), every change and every score is sent to the Hub straight away.
- **Cloud sync (Supabase project `azapak-performance`, connected by default):** every desktop, iPhone and Android device shares the same data. Only people on the member list who have set up once with their email and the administrator's PIN can see it. See `supabase/schema.sql`.
- **Offline shell:** the app still opens with no signal.

## Privacy (POPIA)

This repository is public so that the scripts can be viewed.
**No employee data is stored in it.** Names, WhatsApp numbers and ratings live:

- in each device's browser;
- in the Hub;
- in the private cloud database, if one is connected.

A workflow check blocks commits that add data files.

## Files

| File | Purpose |
|---|---|
| `index.html` | Landing page and app shell |
| `app.js` | All logic: instructions, ratings, scores, people, WhatsApp, Hub bridge, cloud sync |
| `styles.css` | Azapak look |
| `sw.js`, `manifest.webmanifest` | Install as an app; works offline |
| `samples/employees_template.csv` | Employee import template |
| `supabase/schema.sql` | Optional cloud table with row-level security |
| `.github/workflows/pages.yml` | Automation: syntax check, data-leak check, publish to GitHub Pages |
| `hub/README.md` | How the Melitta Hub talks to the tool |
