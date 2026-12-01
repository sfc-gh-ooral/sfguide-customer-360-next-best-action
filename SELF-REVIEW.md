# Self-review

Checked against the catalog's [CONTRIBUTING.md](https://github.com/sfc-gh-ooral/snow-packs/blob/main/CONTRIBUTING.md) and the build checklist on 2026-12-01, before the catalog pull request. All results are from this build session.

## Build checklist

| Item | Result | Evidence |
|---|---|---|
| Fresh clone runs in Sample mode | Pass | `git clone`, `npm ci`, `npm run dev` with no `.env.local`: `/api/mode` returns `sample`, all four screens render with no console errors |
| Setup, every screen in Live mode, cleanup | Pass | Setup ran once from a clean account after cleanup and twice more as re-runs over existing objects (4.4 to 4.6 minutes each). Every data op, live re-score, AI summary, agent question and queue action (assign, suppress, export) ran in Live mode; `scripts/capture-sample.mjs` captured the Sample bundle from that run. `sql/cleanup.sql` then left no database, warehouse or role (`SHOW` returned nothing) |
| Cost and time recorded | Pass | README "Expected cost and time", from metering and Cortex usage history |
| `/try/` signed out: JS and CSS 200, 390 px, desktop, dark mode | Pass | All 11 scripts and stylesheets return 200; no horizontal scroll at 390 px or 1440 px, light and dark, on the guide and every screen; no console errors |
| Leak scan of files and history | Pass | No account identifiers, user names, internal hostnames, keys or local paths in files or `git log -p`; the only owner string is the public GitHub account in repository URLs. AI text scanned for real company names: none. Marketing-role AI summaries contain no unmasked names (43 of 43) |
| Story beats visible in screenshots | Pass | Story 1: `01-portfolio`, `02-household-whitfield`. Story 2: `03-household-raman`. Story 3: `05-campaigns`, `01-portfolio`. Story 4: `05-campaigns`, `07-household-marketing-masked` |

## CONTRIBUTING Must items

| Section | Item | Result |
|---|---|---|
| 1 | Business problem first; one industry (Banking) and function (Sales) | Pass |
| 2 | Public `sfguide-` repository, Apache 2.0 `LICENSE`, Pages from `main:/docs` with `docs/.nojekyll` | Pass |
| 3 | Problem and outcome on the first screen; screenshots of the running app with captions naming the capability and alt text; capability named per step; visible disclaimer; links to the repository and Snowflake docs; no Snowflake logo files; no internal sales language | Pass |
| 4 | End-user app with navigation, drill-down and actions; no-account mode (`setup: local`) with a hosted example; simulated AI labeled "Sample AI response" with a 4 to 8 second wait and staged steps; Live mode; usable at 390 px | Pass |
| 4 | Design and polish: app shell with wordmark and Sample/Live indicator, purpose-built screens, its own look (docs/DESIGN.md), plain pack name as the title | Pass |
| 5 | Synthetic, deterministic data with planted stories in `data/README.md`; dedicated database and XSMALL warehouse; complete cleanup | Pass (scores can move slightly between runs because of AI_CLASSIFY; documented) |
| 6 | No credentials, account identifiers or internal hostnames in code, screenshots, sample output or history; user names redacted (`<YOUR_USER>`) | Pass |
| 7 | No customer names, data or identifiable logic; GA or labeled Preview features only (model explainability labeled Preview) | Pass |
| 8 | README: prerequisites, steps, objects, cost and time, limitations, Customize with Cortex Code, owner and review date, license and disclaimer | Pass |
| 8 | BUILD-GUIDE.md in the repository root with architecture diagram, capabilities, KPI table matching the code and data, Build with CoCo phases, data mapping, validation | Pass |
| 9 | Outcomes as possibilities; synthetic results qualified | Pass |

## CONTRIBUTING Should items

| Item | Result |
|---|---|
| Template repository, description and topics | Pass |
| Layout and outlines from TEMPLATE.md; one home per topic | Pass |
| Several screenshots, overview first | Pass (8) |
| Prerequisites, time and cost near the top of the guide | Pass |
| Phone width and dark mode | Pass |
| No trackers; fonts bundled, no CDN | Pass |
| Sample / Live switch with setup steps when not configured; no silent fallback | Pass |
| "Powered by" capability badges | Pass |
| Least-privilege roles instead of ACCOUNTADMIN for the app | Pass (setup needs ACCOUNTADMIN once; the app uses two least-privilege roles) |
| Edition requirements noted | Pass (Enterprise for masking). Standard Edition fallback: skipped; masking is one of the pack's capabilities |
| Setup runs top to bottom with no edits | Pass |
| Captioned video or GIF | Skipped: optional, screenshots cover the workflow |
| `Reviewed by` line | Skipped: added once someone other than the owner checks the domain logic |
