# Customer 360 and Next Best Action

Give relationship and marketing teams one view of every customer and household across deposits, cards, loans and digital activity, with churn and propensity scores and a ranked next best offer for each.

**[Read the guide](https://sfc-gh-ooral.github.io/sfguide-customer-360-next-best-action/)** · **[Try it in your browser](https://sfc-gh-ooral.github.io/sfguide-customer-360-next-best-action/try/)** (no account needed)

![Portfolio: households, deposits, attrition and four planted stories to act on](docs/images/01-portfolio.png)

> Illustrative example on synthetic data. Scores are illustrative model outputs, not credit, marketing or regulatory advice. Offer eligibility and fair-lending review are the bank's responsibility. Not an official Snowflake product and not supported by Snowflake Support.

## What's inside

| Screen | What it does | Snowflake capability |
|---|---|---|
| Portfolio | Households, customers, deposits trend, product penetration, attrition and at-risk households by segment, four spotlights | Dynamic Tables, Model Registry scores |
| Households and Household view | Every relationship and account with 12-month profit, balance history, recent events, churn and propensity scores with SHAP drivers, live re-score, AI relationship summary, offer eligibility checks | Dynamic Data Masking, Dynamic Tables, Cortex AI_CLASSIFY, Snowflake ML (Feature Store, Model Registry, explain), Cortex AI_COMPLETE |
| Next best action | Households ranked by the expected value of their best eligible offer, with channel and reason; assign, suppress, export | Model Registry scores, eligibility and fatigue rules in SQL views, writes to `APP.NBA_ACTIONS` |
| Campaigns | Response and fatigue by segment and offer, the untargeted life-event gap, and an agent for questions like "Which households with falling balances should get a CD offer?" | Semantic View, Cortex Agents (Cortex Analyst) |

A **View as** switch runs every screen as a relationship banker (`C360_BANKER_ROLE`, sees customer PII) or a marketing analyst (`C360_MARKETING_ROLE`, PII masked). A **Sample / Live** switch shows which data source is on.

## Prerequisites

- **Sample mode:** Node.js 20 or later. Nothing else: no Snowflake account or credentials.
- **Live mode:**
  - A Snowflake account on **Enterprise Edition or higher** (Dynamic Data Masking). Tested in AWS US East 1 in November 2026.
  - ACCOUNTADMIN, or a role that can create roles, a warehouse and a database (USERADMIN + SECURITYADMIN + SYSADMIN).
  - Cortex AI functions (`AI_CLASSIFY`, `AI_COMPLETE` with `claude-sonnet-4-5`), Cortex Analyst and Cortex Agents in your region, or cross-region inference enabled. Set `SNOWFLAKE_COMPLETE_MODEL` to use another model.
  - Snowflake ML in a warehouse (Python stored procedures with `snowflake-ml-python` and `xgboost` from the Snowflake Anaconda channel). Model explainability (`explain`) is a **Preview** feature.
  - Key-pair authentication for the user that runs the app.
- Tested with Next.js 16.3, React 19.2, snowflake-sdk 3.4 and Node.js 22.

## Quick start (Sample mode)

```bash
git clone https://github.com/sfc-gh-ooral/sfguide-customer-360-next-best-action.git
cd sfguide-customer-360-next-best-action
npm ci
npm run dev
```

Open http://localhost:3000. With no `.env.local`, the app runs on the bundled sample in `public/sample/`, captured from a Live run. AI answers are labeled **Sample AI response** and replay after a 4 to 8 second wait with the steps the live path runs.

## Live mode

1. **Create the objects and data.** Open `sql/setup.sql` in a Snowsight SQL worksheet and run all of it as ACCOUNTADMIN. No edits needed. It generates the synthetic data, runs AI_CLASSIFY, builds the Dynamic Tables, trains and registers both models, scores every household, and creates the semantic view and agent.
2. **Create a key pair** outside the repository and register it on your user:
   ```bash
   mkdir -p ~/.snowflake/keys
   openssl genrsa 2048 | openssl pkcs8 -topk8 -inform PEM -out ~/.snowflake/keys/c360_key.p8 -nocrypt
   openssl rsa -in ~/.snowflake/keys/c360_key.p8 -pubout
   ```
   ```sql
   ALTER USER <YOUR_USER> SET RSA_PUBLIC_KEY_2 = '<public key body without the header lines>';
   ```
3. **Configure the app.** Copy `.env.example` to `.env.local` (git-ignored) and set `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USERNAME` and `SNOWFLAKE_PRIVATE_KEY_PATH`.
4. **Run it.** `npm run dev`, open http://localhost:3000; the header switches to **Live**. Every screen and AI action now runs in your account. If a live call fails, the app shows the error; it never falls back to sample data.
5. **Optional: refresh the Sample bundle** from your own run with `node scripts/capture-sample.mjs` while `npm run dev` is running, then `npm run build:example` to rebuild `docs/try/`.

## Objects created

`sql/cleanup.sql` drops everything below. Setup changes nothing that already exists.

| Object | Name | Purpose |
|---|---|---|
| Roles | `C360_ROLE`, `C360_BANKER_ROLE`, `C360_MARKETING_ROLE` | Pipeline owner; app role that sees PII; app role with PII masked. Granted to the user who runs setup |
| Warehouse | `C360_WH` | XSMALL, `AUTO_SUSPEND = 60` |
| Database | `CUSTOMER_360_NBA` | Schemas `RAW`, `FEATURES`, `ML`, `APP` |
| Tables (`RAW`) | `HOUSEHOLDS`, `CUSTOMERS`, `ACCOUNTS`, `BALANCES_MONTHLY`, `TRANSACTIONS`, `DIGITAL_SESSIONS`, `CAMPAIGN_TOUCHES`, `SERVICE_INTERACTIONS`, `OFFERS`, `MONTHS`, `SERVICE_NOTES_AI` | Synthetic data and AI_CLASSIFY output; functions `C360_X/Y/U` (seeded generator) |
| Masking policies (`RAW`) | `PII_TEXT_MASK`, `FIRST_NAME_MASK`, `DOB_MASK` | On `CUSTOMERS.EMAIL`, `PHONE`, `FIRST_NAME`, `DATE_OF_BIRTH` |
| Dynamic Tables (`FEATURES`) | `CUSTOMER_PROFIT_MONTHLY`, `HOUSEHOLD_MONTHLY`, and `HOUSEHOLD_SIGNALS$1` (created by the Feature Store) | Household-month rollup, profitability and model features (`TARGET_LAG` 1 day) |
| Feature Store (`FEATURES`) | Entity `HOUSEHOLD`, feature view `HOUSEHOLD_SIGNALS` version 1 | Point-in-time training features |
| Models (`ML`) | `CHURN_MODEL` V1, `PROPENSITY_MODEL` V1 | XGBoost, logged to the Model Registry |
| Procedures and tables (`ML`) | `TRAIN_MODELS`, `SCORE_HOUSEHOLDS`; `TRAINING_SPINE` (view), `MODEL_EVAL`, `HOUSEHOLD_SCORES` | Training, batch scoring with SHAP drivers |
| App layer (`APP`) | Views `V_HOUSEHOLD_CURRENT`, `V_OFFER_CANDIDATES`, `V_NBA_QUEUE`, `V_CAMPAIGN_TOUCHES`, `V_CUSTOMERS`, `V_ACCOUNTS`, `V_BALANCE_HISTORY`, `V_BALANCE_TREND`, `V_EVENTS`, `V_LATEST_SIGNALS`; table `NBA_ACTIONS` | Everything the app reads and writes |
| Semantic view and agent (`APP`) | `C360_SV`, `C360_AGENT` | Campaign questions |

## Expected cost and time

Measured in November 2026 on an XSMALL warehouse in AWS US East 1, from `WAREHOUSE_METERING_HISTORY`, `CORTEX_AISQL_USAGE_HISTORY` and `CORTEX_AGENT_USAGE_HISTORY`. Credit prices depend on your contract. Adding up the measured parts, a trial with one setup run, an hour of clicking around (at most 1 XSMALL credit), a few summaries and three agent questions comes to under 3 credits:

| Step | Time | Cost |
|---|---|---|
| `sql/setup.sql`, top to bottom (data generation, 2,713 AI_CLASSIFY calls, Dynamic Tables, Feature Store, training, scoring, explain) | 4.4 to 4.6 minutes (one run from a clean account, two re-runs) | About 0.1 warehouse credits, plus about 1.2 AI credits for AI_CLASSIFY (2,713 notes, about 726,000 tokens) |
| Live screens (Portfolio, lists, household view, queue, campaigns) | 1 to 4 seconds per screen | Warehouse time only |
| Re-score one household (both models and the churn model's `explain` from the Model Registry, plus AI_CLASSIFY on its three latest notes) | About 59 seconds (two runs; `explain` is the slowest step) | Warehouse time plus three AI_CLASSIFY calls (well under 0.01 AI credits) |
| AI relationship summary (`AI_COMPLETE`) | 7 to 12 seconds | About 0.004 AI credits per summary (`claude-sonnet-4-5`) |
| Agent question (`C360_AGENT`) | 16 to 22 seconds | About 0.11 credits per question (Cortex Agents usage, average of 8 questions) |
| `sql/cleanup.sql` | under 10 seconds | — |

The warehouse auto-suspends after 60 seconds. The Dynamic Tables have a 1-day target lag and the data doesn't change after setup, so scheduled refreshes find nothing to do. Run cleanup when you're done.

## Known limitations

- **Scores are illustrative.** The models train on synthetic behavior with planted signals, so their test metrics (churn AUC 0.93; propensity AUC 0.71 to 0.95 by product) say nothing about real data. Offer eligibility rules and fair-lending review are the bank's responsibility.
- **Expected value is simple:** two-month propensity times a fixed annual value per offer; for the retention review, churn score times an assumed 35% save rate times the household's 12-month profit. It ignores costs, capacity and cannibalization.
- **Profitability is illustrative unit economics** (fixed spreads by product, interchange, $12 per account per month to serve, $8 per branch visit).
- **Free-text service notes aren't masked.** Dynamic Data Masking covers the PII columns in `CUSTOMERS`; notes are passed to `AI_CLASSIFY` and shown to both roles. The synthetic notes contain no names. With real notes, redact them first (for example with `AI_REDACT`) or restrict them to the banker role.
- **Run-to-run variation from AI_CLASSIFY.** The generated data is identical on every run, and retraining on the same data reproduces the scores exactly. If AI_CLASSIFY labels a few notes differently on a new run, the note-based features change and scores can move slightly; the planted stories don't change. See [data/README.md](data/README.md#determinism).
- **The household list shows the top 80 households per filter** and the queue the top 150 by expected value. The Sample bundle has details for the 222 households those lists include, and AI summaries for 43 featured households.
- **Queue actions in Sample mode** stay in the browser and aren't saved. In Live mode they're inserted into `APP.NBA_ACTIONS`; suppressed households drop out of the queue.
- **The agent answers from the semantic view only.** It can't see service-note text or model drivers.

## Customize with Cortex Code

- "Explain this pack's household model and map it to my core banking and CRM tables. Show me which columns feed the churn features, and don't change any objects."
- "Retrain the propensity model on my product list and compare lift by product against the current version in the Model Registry."
- "Add my offer eligibility rules to `RAW.OFFERS` and `APP.V_OFFER_CANDIDATES`, rebuild the queue, and show which households change their next best action."

For the full walkthrough, see [BUILD-GUIDE.md](BUILD-GUIDE.md).

## How it works

- `sql/setup.sql` generates seeded synthetic data and classifies every service note with `AI_CLASSIFY`.
- Dynamic Tables roll balances, spend, digital sessions and AI-classified intents up to the household and month; a Feature Store feature view adds windowed signals.
- Two XGBoost models (churn and next product) train on point-in-time features, go into the Model Registry, and score every active household with SHAP drivers.
- SQL views apply offer eligibility and fatigue rules and rank each household's best offer by expected value. A semantic view and a Cortex Agent answer campaign questions; Dynamic Data Masking decides what each app role sees.

Architecture, KPI formulas and the build walkthrough are in [BUILD-GUIDE.md](BUILD-GUIDE.md). Synthetic data and planted stories are in [data/README.md](data/README.md). Design choices are in [docs/DESIGN.md](docs/DESIGN.md).

## License and disclaimer

Apache 2.0; see [LICENSE](LICENSE). This is an illustrative example provided as-is. It isn't an official Snowflake product, isn't supported by Snowflake Support, and contains no customer data. Review and test before any production use.

Owner: Oz Oral · Last reviewed: November 2026
