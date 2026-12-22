# Keystone: answers for the Microsoft Store form

Copy each answer into the matching box in Partner Center.

## Name
Reserved: **Keystone Schedule**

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

> Find what's wrong with your project schedule before your client does.

**Description**

```
Find what's wrong with your project schedule before your client does.

Open a Primavera P6 export (.xer) and Keystone Schedule runs all 14 DCMA checks on it. You get a clear score, the exact activities behind every problem, and what to do about each one.

First time here? A one-minute tour walks you through a sample project, so you can try everything before you open your own file.

Fix the right things first
See which checks failed, how badly, and which activities caused it. Every check explains itself in plain English.

Know what moved since last month
Open each new update and Keystone shows how far the finish date slipped, what got fixed and what's new.

Split up the work
Every lead gets a list with only their activities. Copy it into an email or save the lot to Excel.

Get a head start on the monthly report
Keystone drafts the summary. You edit it and send it.

Good to know: you need a .xer file exported from Primavera P6, but not P6 itself. P6 exports leave out baselines, so add yours once as its own .xer file for the most accurate result. The DCMA targets are a place to start asking questions, not a final verdict.

Your files stay on your computer. No account, no tracking, no internet needed.

Keystone is an independent project. It isn't made or endorsed by Oracle or the US Department of Defense.
```

**Product features** (one per box)

- Catch problems early: all 14 DCMA checks the moment you open a file
- Stop hunting through P6: every failure names the exact activities to fix
- No guessing: each check says why it matters and what to do next
- Know what drives your finish date, activity by activity
- See what slipped since last month, and what got fixed
- Give every lead their own fix list, ready to email
- Start the monthly report with a summary that's already drafted
- Walk into the meeting with a full Excel report
- New here? A one-minute tour gets you going
- Private by design: works offline, and your schedule stays on your computer

**Search terms** (one per box)

- project schedule
- schedule check
- DCMA 14 point
- project controls
- critical path
- xer
- CPM

**Screenshots**, from `store/listing`, with captions

1. `1-checks.png`: Your score, and what's dragging it down
2. `2-first-tour.png`: New here? Learn it in a minute
3. `3-driving-path.png`: The activities your finish date depends on
4. `4-since-last-update.png`: What slipped, what got fixed
5. `5-trend.png`: Are things getting better or worse?
6. `6-fix-lists.png`: A fix list for every lead

**Store logos:** `box-art-1080x1080.png`, `poster-720x1080.png`, `logo-300x300.png`

**Copyright:** Copyright 2026 Iseet Panja

## Notes for certification

> No sign-in needed. The first launch plays a five-second intro (press "Skip" to pass it), then offers a one-minute tour on a built-in sample: press "Show me" and follow the steps. To skip it, choose "Skip", then press "Try the sample". "Save Excel report" writes to Documents\Keystone. The tour shows once and can be replayed from the sidebar. The app works offline.

