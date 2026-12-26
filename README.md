# DFS Experience

An NFL daily fantasy lineup optimizer for **DraftKings** and **FanDuel**, with separate **Cash** and **GPP** builds.
It runs entirely in the browser. There is no server and no account, and your data stays on your device.

## Run it

```
npm install
npm run dev      # development server
npm test         # engine tests
npm run build    # writes dist/index.html, one self-contained file you can open or host anywhere
```

## Use it

1. Download the player list from a contest page on DraftKings (`DKSalaries.csv`) or FanDuel, and press **Import salary CSV**. The site and slate type are detected.
2. Press **Import projections** and add a CSV with `Name` and `Proj` columns (`Floor`, `Ceiling`, `Own` and `Team` are optional). Until you do, projections are only the season averages from the salary file.
3. Pick **Cash** or **GPP** and a preset, adjust the rules, and build.
4. Run the **Contest sim**, keep the best lineups, and download the upload file.

The slate shown before you import anything is invented.

| | Cash | GPP |
|---|---|---|
| Goal | Projection blended with floor | Projection blended with ceiling, less an ownership penalty |
| Lineups | 1 to 3 by default | 1, 20 or 150 presets |
| Stacks | Optional | QB stack, bring-back, optional second game |
| Variety | Off | Correlated randomness, exposure limits, unique players |
| Simulator | Double-up, 50/50, head-to-head | Single entry, 20-max, large field |

## How it works

- `src/engine/rules.js`: salary caps, roster slots, presets. Change this when a site changes its rules.
- `src/engine/optimizer.js`: each lineup is an integer program solved by [HiGHS](https://highs.dev) (WebAssembly). It is exact with randomness off, and within 0.3% of the best score with randomness on. If rules conflict, it reports which one to loosen.
- `src/engine/stats.js`: player ranges, ownership estimates and correlated outcomes.
- `src/engine/contest.js`: field generator, payouts and contest simulator.
- `src/engine/csv.js`: imports and upload files.

## Known limits

- NFL only: main slates and showdown / single game.
- No projections are included and none are fetched. Estimated ownership (gray numbers) is a formula based on salary and projection.
- Correlations and scoring spreads are hand-set typical values, not fitted to past results. Prize structures are typical shapes, not a specific contest's.
- Upload and import formats were built from published descriptions, not tested against a live contest. Check your first upload. The FanDuel single-game column names are the least certain.

---

# Original project plan

Personal Project for a Daily Fantasy Football Web App.

#Introduction:

This DFS app long term will be a full featured Fantasy Football web application. It has been created for a group of friends that I have enjoyed standard fantasy football with, and have decided that I want to expand into a different type of Fantasy Football League. 

#Features:

1) Webscraping: To get weekly point totals for each player selected
  * Challenges: interacting with APIs in order to get data & images then creating a database to store both current, and historical data. 

2) Weekly Scoring: Having a website score things is not new, this application will automatically take the user choices and translate those selections into a point total. This will be the prelude to a historical score board, a 'rating' of those choices and other various tools that are currently in other applications.
  * Challenges: Weekly Scoring will involve creating user specific dashboard with customized data, as well as a general leaderboard with the ability to sort scoring by user, by player, by year, etc.

3) *Potential Feature* Intigrated chat client.
  * Challenges: Creating & maintaining a chat client that ties into user credentials and is real-time. 

#Tech Stack:

Front End: React/Redux/MaterialUI
Back End: Python/Flask/Postgres - May change to Node.js/Express/Postgres


#Timeframe:

The Current Time Frame for Phase one of this project is Q1/Q2 2021.

#Changelog:
9/15/2020 - Version One mockups have been added to project

#Roadmap:
Release Cycle will be at 3 Month cadance after initial 2 releases. 

Initial Release 
- Basic functionality
- Auth0 Signup/Login - Facebook, Twitter, Google

1 Month Release
- Bug Fix
- Implimentation of Player Card
- Light/Dark Mode Toggle (Dark Mode Default)

3 Month Release
- Implimentation of Desktop Chat
- Bug Fix

6 Month Release
- Implimentation of Budget System
- Implimentation of Mobile Chat
- Bug Fix

12 Month Release
- Bug fix
- UI Tweaks
- Implimentation of CMS for League Managers

15 Month Release
- Implimentation of Multiple Leagues
- Implimentation of Paywall & Subscription (Annual League) - Stripe
- Bug Fix

18 Month Release
- Implimentation of Desktop Application via Electron
- Implimentation of React Native App for mobile
- Bug Fix
