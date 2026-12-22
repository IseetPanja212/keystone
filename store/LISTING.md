# Keystone: answers for the Microsoft Store form

Copy each answer into the matching box in Partner Center.

## Name
First choice: **Keystone**. If it's taken: Keystone Schedule, Keystone Checks. The Store rejects names with extra keywords in them, so keep it short.

## Pricing and availability
All markets, public, **Free**.

## Properties
- **Category:** Business
- **Does it access, collect or transmit personal information?** Yes (it opens files that can contain it, even though it never sends them to you)
- **Privacy policy:** https://iseetpanja212.github.io/keystone/privacy.html
- **Website:** https://iseetpanja212.github.io/keystone/
- **Support contact:** iseetpanja.work@gmail.com
- **Uses live generative AI?** No

## Age ratings
Choose the utility or productivity type. No violence, no sexual content, no gambling, no purchases, no chat between users, no sharing of location. It has no AI in it.

## Packages
Upload `Keystone.msix`. Desktop only.

**Why it needs runFullTrust:**

> This is a standard desktop app (Win32, written in Python) packaged as MSIX, so it needs runFullTrust to start. It opens schedule files people choose anywhere on their computer and saves Excel reports beside them. It installs no drivers or services and never asks for administrator rights.

## Store listing (English, United States)
**Short description**

> Check a project schedule against the DCMA 14 points and see exactly what to fix.

**Description**

```
Keystone reads a schedule exported from Primavera P6 (a .xer file) and runs the DCMA 14-point assessment on it. Every check that fails lists the activities behind it, explains why it matters and says how to fix it.

You don't need Primavera on the same computer, only the exported file. No file handy? Press "Try the sample" to see a full result.

What you get:
A clear score, with each check marked high, medium, low or pass.
The driving path: the chain of activities that sets your finish date, in order.
What changed since last month: what got fixed, what's new and how far the finish moved.
A trend across every update you've opened.
Fix lists grouped by work area, ready to send to each lead.
A plain-English paragraph for your monthly report, and a full Excel report.

Files from P6 don't include baselines. Add your baseline as its own .xer file once and Keystone measures against it from then on. Without one, it tells you it's using planned dates.

The thresholds are the commonly published ones. Treat them as a starting point for questions, not a final verdict on a schedule.

Your files stay on your computer. Keystone has no account, no server and no tracking.

Keystone is an independent project. It isn't made or endorsed by Oracle or the US Department of Defense.
```

**Product features** (one per box)

- DCMA 14-point checks on .xer schedule files
- The exact activities behind every failed check, with how to fix them
- Driving path to the finish date
- Compare this update with the last one
- Trend across all your updates
- Fix lists by work area, and Excel reports
- Dark, light and sky looks
- Works offline

**Search terms** (one per box)

- project schedule
- schedule check
- DCMA 14 point
- project controls
- critical path
- xer
- CPM

**Screenshots**, from `store/listing`, with captions

1. `1-checks.png`: Every check, what failed and how to fix it
2. `2-driving-path.png`: The activities that set your finish date
3. `3-since-last-update.png`: What changed since last month
4. `4-trend.png`: How each check moves over time
5. `5-fix-lists.png`: One list for each work area

**Store logos:** `box-art-1080x1080.png`, `poster-720x1080.png`, `logo-300x300.png`

**Copyright:** Copyright 2026 Iseet Panja

## Notes for certification

> No sign-in needed. Open the app and press "Try the sample". A full result appears in about a second. Click any check, then the tabs along the top. "Save Excel report" writes to Documents\Keystone. The app works offline.
