# Over/Under Street

An NFL and NBA daily fantasy lineup optimizer for **DraftKings** and **FanDuel**, with separate **Cash** and **GPP** builds.
It runs entirely in the browser. There is no server and no account, and your data stays on your device. The hosted version also saves how many of your lineups use each player to its own private database, so the news checks can mention it.

## Run it

```
npm install
npm run dev      # development server
npm test         # engine tests
npm run build    # writes dist/index.html, one self-contained file you can open or host anywhere
```

## Use it

1. Download a projections CSV from [Daily Fantasy Fuel](https://www.dailyfantasyfuel.com/nfl/projections/) (DraftKings or FanDuel tab, full slate, no filters) and press **Import slate**. It brings projections, injuries and betting lines, plus ownership when Daily Fantasy Fuel has filled it in.
2. Download the player list from your contest page on DraftKings (`DKSalaries.csv`) or FanDuel and import it the same way. It adds the IDs that uploads need, and your projections carry over. Either order works. Players that a full projections file leaves out are set to 0. On an iPhone, where Daily Fantasy Fuel's CSV button does not work, use the bookmark described in the import window and paste the rows. Any other CSV with `Name` and `Proj` columns goes through **Import projections**.
3. Pick **Cash** or **GPP** and a preset, adjust the rules, and build.
4. Check **Optimal rate** for players who are in the best lineup more often than they are owned.
5. Run the **Contest sim**, keep the best lineups, and download the upload file. Its name starts with `new-` for new entries, or `edit-` when it replaces lineups you already entered.

In the hosted version, FanDuel slates can load by themselves. If the app's database has a `slates` collection, **Import** lists the slates in it and one tap loads players, salaries, upload IDs, projections, ownership, betting lines, injuries and start times. A FanDuel file is matched to its slate by the number at the start of every player ID, so a CSV Edit file gets projections without pasting anything. An open slate updates when its document does. Projections you typed, locks and limits are kept, and so are players whose games have started. Importing your own projections turns the updates off for that slate until you press **Use STAT-API**.

The documents are written by a scheduled check that has a STAT-API key (a paid plan). The key never reaches the app. `src/engine/feed.js` describes the format. Keep the collection readable by the owner only (`{ path: 'slates', read: 'owner', write: 'owner' }`), because the data is licensed for personal use and must not be published or committed here.

Ownership can also come from a STAT-API contest ownership CSV (a full single game, or the free top 10 of a main slate), imported the same way after the slate is loaded. The app uses the contest in the file closest to your build (150-max, 25-max, single entry or cash), so import it again after switching. Projections are not changed. Its data is for personal use, so keep it out of this repository.

When a slate loads by itself, each player shows his expected minutes and usage (NBA) or snap share and touches (NFL). A green or red number beside them is the change from his usual, shown only when it is big. **All stats** has the same numbers as columns you can sort.

Nothing is shown until you load a slate. The made-up players in `test/sample.js` are only for the tests.

| | Cash | GPP |
|---|---|---|
| Goal | Projection blended with floor | Projection blended with ceiling, less an ownership penalty |
| Lineups | 1 to 3 by default | 1, 20 or 150 presets |
| Stacks | Optional | QB stack, bring-back, optional second game |
| Variety | Off | Correlated randomness, exposure limits, unique players |
| Simulator | Double-up, 50/50, head-to-head | Single entry, 25-max, large field |

## NBA

Pick NBA in the menu at the top right. Importing an NBA file switches to it. Slates, lineups and settings are kept separately for each sport.
Players can fill any position they are eligible for, and the latest tip-offs go in the flexible slots. FanDuel's roster is the one it
introduced for 2026-27 (PG, SG, SF, PF, C, G/F, F/C, UTIL, UTIL). Check your first FanDuel upload: its column names come from
published descriptions, not a real template. There are no stacking rules for NBA.

### Sharp mode (GPP main slates)

A switch that adds tournament rules Alex Baker (Awesemo) has shared publicly. It is not made or endorsed by Baker.

- **NFL:** at least two receivers with the QB, within 10 points of the best possible projection, at least three players under 10% owned, total ownership below the field's most popular 5% of lineups, and about 20% of lineups at most per QB.
- **NBA:** projection in the top 20% of the field, less popular than 30% of it (only once real ownership is imported for at least 8 players), at least one player under 10% owned, and three players in later games for late swap. FanDuel files have no times, so they come from the news checks; if they are missing, tap the later games in Settings.
- **Both:** questionable players go in half the lineups at most. A rule that cannot be met is dropped and reported; projection is dropped last.

"The field" is the app's own simulated field, not real entries. The three-low-owned rule applies Baker's "one lower-owned player for every two popular plays" to nine spots, and 10% is the app's cutoff.
Sources: [Baker's playbook from High Stakes episode 1](https://www.stokastic.com/articles/dfs-strategy/how-to-win-draftkings-dfs), [NFL quick-start guide](https://www.stokastic.com/articles/nfl-dfs/nfl-dfs-primer), [Millionaire Maker win](https://www.stokastic.com/articles/nfl-dfs/how-i-won-1m-nfl-dfs), [NBA strategy](https://www.stokastic.com/articles/nba-dfs/nba-draftkings-dfs-strategy).

### Late swap (main slates)

On DraftKings, open Edit Entries for the slate, download `DKEntries.csv`, and import it. Your entered lineups load with their entry IDs.
On FanDuel, use the file from CSV Edit on the Upcoming page the same way. Update projections if you can.

When someone in your lineups is ruled out, one button replaces him, such as **Replace Kessler in 94 lineups**. Only those lineups change.
Players whose games have started stay in their exact spots. Teammates the news says will gain work have their projections raised first, unless you typed the number yourself
or pressed Undo on the News tab. The sizes come from 2026 box scores (`raises` in `src/engine/news.js`), and the raise goes away if the missing player is cleared. To look for other upgrades, choose **Improve every open spot** and press **Find swaps**;
a healthy player is only swapped for a gain of at least half a point.

The card above the lineups then compares them with the file you imported: how many entries changed in each contest, whether a locked player moved,
and when to upload by. A file that moves a locked player cannot be downloaded, because the site would reject it. **Back to my FanDuel lineups** returns to the
entries as imported, however many swaps you have made. After uploading, a later swap is checked against the file you last downloaded.
Lineups built from a player list work too, and show each change to enter by hand.

Before the first game starts, **Rebuild all entries** fills those same entries with a new build, and each contest gets it from the top. It is turned off once a game starts.

Single games have no late swap, because every player locks at once. **Rebuild all entries** works there too: import the entries file before kickoff,
and anyone now listed as out is left out of the new build.

FanDuel and Daily Fantasy Fuel files have no start times. The hosted version gets them from its news documents, as `games: [{ away, home, start }]` with `start` in UTC,
so games lock on their own. Without a known time, tap the games that have started. Importing a file again keeps the times and the games you marked.
FanDuel only allows late swap in contests marked for it. Football swaps follow your stack settings while the quarterback's game is still open.
The DraftKings file format comes from published descriptions, not a real contest file.

## How it works

- `src/engine/rules.js`: salary caps, roster slots, presets. Change this when a site changes its rules.
- `src/engine/optimizer.js`: each lineup is an integer program solved by [HiGHS](https://highs.dev) (WebAssembly). It is exact with randomness off, and within 0.3% of the best score with randomness on. If rules conflict, it reports which one to loosen.
- `src/engine/stats.js`: player ranges, ownership estimates and correlated outcomes.
- `src/engine/contest.js`: field generator, payouts and contest simulator.
- `src/engine/audit.js`: rechecks every lineup against the rules without using the solver.
- `src/engine/lateswap.js`: works out what has started, re-solves the open spots and checks the changes before upload.
- `src/engine/news.js`: applies player news and start times, and estimates who gains or loses work.
- `src/engine/baker.js`: Sharp mode rules and grades.
- `src/engine/csv.js`: imports and upload files.
- `src/engine/feed.js`: slates that load by themselves, and how updates are applied.

## Known limits

- NFL and NBA only: main slates and showdown / single game.
- No projections are included and none are fetched automatically. Estimated ownership (gray numbers) is a formula based on salary and projection.
- Correlations and scoring spreads are hand-set typical values, not fitted to past results. Prize structures are typical shapes, not a specific contest's.
- Upload and import formats were built from published descriptions, not tested against a live contest. Check your first upload. The FanDuel single-game column names are the least certain.

## Credits

The Daily Fantasy Fuel import, optimal rates, per-game limit and independent lineup check are based on ideas from
[nothans/dfs-optimizer](https://github.com/nothans/dfs-optimizer) by Hans Scharler (MATLAB, MIT license), rewritten here in JavaScript.
NFL kickoff times in the hosted version come from [nflverse](https://github.com/nflverse/nfldata), and NBA start times from the league's official injury report.
The two CSV files in `test/fixtures` are copied from it under that license (`test/fixtures/LICENSE-nothans`).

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

## Player news

The News tab shows a document, `news/latest` for NFL or `news/nba` for NBA, that a scheduled Claude task writes to the hosted page's database. It is not available
when the page runs from a file. `src/engine/news.js` excludes players who are out and estimates how their work shifts to the
players behind them. It also warns when a player who is back (`ACTIVE` with a `loses` list) takes work from someone in your lineups, and suggests raising an NBA team's remaining stars when another star is out. Those shares are rules of thumb, not fitted to results. NFL news from before Tuesday is about last week's game, so anyone out or doubtful then only shows as questionable until a newer check.
