# Build guide: Customer 360 and Next Best Action

How the pack is put together, how its numbers are defined, and how to adapt it to your bank with Cortex Code (CoCo). Commands, objects, cost and limitations are in the [README](README.md); the synthetic data and planted stories are in [data/README.md](data/README.md).

## 1. Outcome and users

Retail and wealth banks hold a customer's checking, card, mortgage and digital activity in separate systems, so nobody sees that a household is quietly leaving, or that a "low-value" customer belongs to the bank's best household. This pack builds one household view, scores churn and product propensity, and turns them into a ranked list of who to contact, with what, and why.

| User | Uses | Decision |
|---|---|---|
| Relationship banker | Household view, Next best action | Which households to call this week, what to offer, how to open the conversation |
| Marketing analyst | Campaigns, Next best action | Which segments to target or rest, which life events no campaign covers, which list to export |
| Retail or wealth leader | Portfolio | Where deposits and attrition are moving, and which segments need attention |

## 2. Architecture

```mermaid
flowchart LR
  subgraph RAW["RAW (synthetic source tables)"]
    H[HOUSEHOLDS / CUSTOMERS] --- A[ACCOUNTS / BALANCES_MONTHLY]
    T[TRANSACTIONS] --- D[DIGITAL_SESSIONS]
    K[CAMPAIGN_TOUCHES] --- O[OFFERS]
    S[SERVICE_INTERACTIONS] -->|AI_CLASSIFY| SA[SERVICE_NOTES_AI]
  end
  A & T & D & SA --> HM[[Dynamic Table HOUSEHOLD_MONTHLY]]
  A & T --> CP[[Dynamic Table CUSTOMER_PROFIT_MONTHLY]]
  CP --> HM
  HM --> FV[[Feature view HOUSEHOLD_SIGNALS]]
  FV -->|TRAIN_MODELS| M[(Model Registry: CHURN_MODEL, PROPENSITY_MODEL)]
  M -->|SCORE_HOUSEHOLDS + explain| SC[HOUSEHOLD_SCORES]
  SC & FV & O & K --> V[APP views: V_HOUSEHOLD_CURRENT, V_OFFER_CANDIDATES, V_NBA_QUEUE]
  V --> SV[Semantic view C360_SV] --> AG[Cortex Agent C360_AGENT]
  V --> APP[Next.js app: Portfolio, Households, Queue, Campaigns]
  AG --> APP
  M -->|PREDICT_PROBA + EXPLAIN, live re-score| APP
  APP -->|AI_COMPLETE| APP
  APP -->|assign / suppress / export| NA[NBA_ACTIONS]
```

| Capability | Where it's used |
|---|---|
| Dynamic Tables | `FEATURES.HOUSEHOLD_MONTHLY` (household-month balances, holdings, categorized spend, digital intent, AI-classified notes, profit) and `FEATURES.CUSTOMER_PROFIT_MONTHLY` |
| Cortex `AI_CLASSIFY` | Intent of every service note at setup (`RAW.SERVICE_NOTES_AI`); the counts feed churn and propensity features and the Household view's event list. Re-score now classifies the household's three latest notes again, live, and shows whether each label matches setup |
| Snowflake ML Feature Store | Entity `HOUSEHOLD` and feature view `HOUSEHOLD_SIGNALS` (3-month windows, deposit trend); point-in-time training set from `ML.TRAINING_SPINE` |
| Snowflake ML Model Registry | `CHURN_MODEL` (binary XGBoost) and `PROPENSITY_MODEL` (6-class XGBoost); batch scoring in `ML.SCORE_HOUSEHOLDS`, live re-scoring from the app with `MODEL!PREDICT_PROBA` |
| Model explainability (`explain`, Preview) | Top three SHAP churn drivers per household, shown in the Household view; Re-score now recomputes them live with `CHURN_MODEL!EXPLAIN` |
| Cortex `AI_COMPLETE` | Relationship summary in the Household view, written from the data the current role can see |
| Dynamic Data Masking | `CUSTOMERS.EMAIL`, `PHONE`, `FIRST_NAME`, `DATE_OF_BIRTH`: full for `C360_BANKER_ROLE`, masked for `C360_MARKETING_ROLE` |
| Semantic View and Cortex Agents | `APP.C360_SV` over households, campaign touches and offer candidates; `APP.C360_AGENT` answers campaign questions with Cortex Analyst |

**How governance is enforced.** The app connects as one of two roles with secondary roles off. Both roles read only `APP` views (owner's rights), and the masking policies sit on the `CUSTOMERS` table, so they apply to every view, to the agent's SQL and to the AI summary prompt. The roles can't read `RAW` or `FEATURES` directly; live re-scoring reads `APP.V_LATEST_SIGNALS`.

**How the next best action is chosen.** `V_OFFER_CANDIDATES` pairs every active household with every offer and evaluates four rules from `RAW.OFFERS`: eligible segment, minimum deposits, product not already held, and fatigue (no more than three unanswered touches of that offer in six months). `V_NBA_QUEUE` keeps the eligible offer with the highest expected value per household and drops households a user suppressed.

**Training.** Each active household is observed at seven month-ends (February to August 2026). Labels: deposit accounts closed within three months (churn), and first product opened within two months (propensity). Training uses observations to June 2026; July and August are held out for the metrics in `ML.MODEL_EVAL`. Rows are sorted before training, so retraining on the same data gives identical scores.

## 3. KPIs

| KPI | Definition | Formula | Source | Screen | On the synthetic data |
|---|---|---|---|---|---|
| Active households | Households with no closed deposit account | `COUNT_IF(STATUS = 'Active')` | `APP.V_HOUSEHOLD_CURRENT` | Portfolio | 3,683 of 4,000 |
| Deposits | Checking + savings + CD balances at month-end | `SUM(BALANCE)` for those products | `APP.V_BALANCE_TREND` | Portfolio | $147.2M, down 3.3% since December 2025 |
| Attrition, 12 months | Share of households that closed their deposit accounts | `COUNT_IF(STATUS = 'Attrited') / COUNT(*)` | `APP.V_HOUSEHOLD_CURRENT` | Portfolio | 7.9% (317); 10.4% for small business owners, 4.6% for affluent |
| At risk now | Active households with a high churn score | `COUNT_IF(CHURN_SCORE >= 0.5)` | `ML.HOUSEHOLD_SCORES` | Portfolio | 200 households, $3.7M deposits |
| Product penetration | Share of active households holding a product | `AVG(HAS_<product>)` | `APP.V_HOUSEHOLD_CURRENT` | Portfolio | Savings 64%, card 53%, mortgage 27%, CD 21%, auto 18% |
| Deposit change, 3 months | Deposits now versus three months earlier | `DEPOSITS / LAG(DEPOSITS, 3) - 1` | `FEATURES.HOUSEHOLD_SIGNALS$1` | Households, Household view | Whitfield household −50% (story 1) |
| Falling balances | Deposits fell more than 5% in each of the last three months | `DEPOSIT_DECLINES_3M = 3` | `APP.V_HOUSEHOLD_CURRENT` | Households, agent | 21 mass-affluent households also show outside-brokerage spend (story 1) |
| Profit, 12 months | Illustrative unit economics per customer and household | Balance × product spread / 12 + 1.6% card interchange − $12 per account per month − $8 per branch visit, summed over 12 months | `FEATURES.CUSTOMER_PROFIT_MONTHLY` | Household view | Raman household $5,859 (decile 10) with one member at −$133 (story 2); 47 such households |
| Churn score | Probability that deposit accounts close within 3 months | `CHURN_MODEL` predict_proba | `ML.HOUSEHOLD_SCORES` | Household view, Queue | Whitfield 0.99; test AUC 0.93, top-decile lift 8.4× |
| Propensity | Probability that a product is the next one opened within 2 months | `PROPENSITY_MODEL` predict_proba, one class per product | `ML.HOUSEHOLD_SCORES` | Household view, Queue | Okafor mortgage 67% (story 4); test AUC 0.71 (auto) to 0.95 (savings) |
| Expected value | Value of the best eligible offer | Propensity × `OFFERS.ANNUAL_VALUE`; retention: churn × 0.35 × max(profit 12 months, 0) | `APP.V_OFFER_CANDIDATES` | Queue, Household view | Queue total $84.6k across 3,643 households; Whitfield retention review $595 |
| Response rate | Share of touches clicked or accepted | `AVG(RESPONDED)` | `APP.V_CAMPAIGN_TOUCHES` | Campaigns, agent | 0% for "Mass market · under 35" on the premium card email versus 13.0% for "Mass affluent · 35 to 54" (story 3) |
| Fatigued cell | Segment and offer with three or more touches per household | `touches / households >= 3` | `APP.V_CAMPAIGN_TOUCHES` | Campaigns | 1,120 touches to 192 households (5.8 each), 0 accepted; 164 now suppressed (story 3) |
| Untargeted life event | Active households without a mortgage that show a new payroll source and home-purchase spend in 3 months | `NEW_PAYROLL_3M > 0 AND HOME_PURCHASE_3M > 0 AND HAS_MORTGAGE = 0` | `APP.V_HOUSEHOLD_CURRENT` | Portfolio, Campaigns, agent | 9 households, 0 mortgage touches, 6 queued for a mortgage pre-approval (story 4) |

## 4. Build it with CoCo

| Phase | Prompt | Done when |
|---|---|---|
| 1. Understand the pack | "Read `sql/setup.sql` and `lib/live-queries.ts` and explain how a household's next best action is chosen, from raw tables to `V_NBA_QUEUE`." | You can trace the Whitfield household from `TRANSACTIONS` to its relationship-review offer |
| 2. Deploy as-is | "Run `sql/setup.sql` in my account with my connection, then start the app in Live mode and check every screen." | All four screens load in Live mode and the agent answers the three sample questions |
| 3. Map your data | "Map my core banking, card and CRM tables to `RAW.HOUSEHOLDS`, `CUSTOMERS`, `ACCOUNTS`, `BALANCES_MONTHLY` and `TRANSACTIONS` using the worksheet in BUILD-GUIDE.md. Create views in a new schema; don't change any existing objects." | `FEATURES.HOUSEHOLD_MONTHLY` refreshes on your data and household counts reconcile with your system of record |
| 4. Adapt signals and models | "Replace the transaction categories in `HOUSEHOLD_MONTHLY` with my category codes, retrain both models on my product list, and compare lift by product against the current version in the Model Registry." | A new model version is logged with metrics in `ML.MODEL_EVAL`, and you've chosen which version is the default |
| 5. Adapt offers and rules | "Add my offers and eligibility rules to `RAW.OFFERS` and `APP.V_OFFER_CANDIDATES`, including a do-not-contact flag, then rebuild the queue and list households whose next best action changed." | Every rule your compliance team requires is a column check in `V_OFFER_CANDIDATES` |
| 6. Tighten governance | "Extend the masking policies to every PII column I've mapped, redact free-text notes with AI_REDACT before AI_CLASSIFY, and show what the marketing role sees." | The marketing role sees no direct identifiers in any view, the agent's answers or the AI summary |
| 7. Validate | "Run the validation checks in BUILD-GUIDE.md section 6 and write the results to a table." | Every check passes or has a documented exception |

## 5. Map your data

| Pack table.column | What it means | Your source | Notes |
|---|---|---|---|
| `HOUSEHOLDS.HOUSEHOLD_ID` | Household key | | From your householding rules (address, relationship links) |
| `HOUSEHOLDS.SEGMENT` | Value segment | | Used by offer eligibility and the `SEGMENT_CODE` feature |
| `CUSTOMERS.CUSTOMER_ID`, `HOUSEHOLD_ID`, `IS_PRIMARY` | Customer and household link | | One row per customer per household |
| `CUSTOMERS.EMAIL`, `PHONE`, `FIRST_NAME`, `DATE_OF_BIRTH` | PII under masking policies | | Add policies for any other PII you map |
| `ACCOUNTS.PRODUCT`, `OPEN_DATE`, `CLOSE_DATE` | Product holdings and churn label | | Churn = deposit accounts closed; adapt to your definition |
| `BALANCES_MONTHLY.BALANCE`, `MONTH_END` | Month-end balance per account | | Drives deposits, falling-balance flags and profit |
| `TRANSACTIONS.CATEGORY`, `MERCHANT`, `AMOUNT` | Categorized transactions | | Signals use `Payroll deposit`, `Investments · outside brokerage`, `Home purchase`, `Auto`, `Travel` |
| `DIGITAL_SESSIONS.PAGE` | Page visited | | Signals use `CD rates`, `Mortgage rates`, `Auto loans` |
| `CAMPAIGN_TOUCHES.OFFER_ID`, `SENT_DATE`, `RESPONSE` | Campaign history | | Fatigue rule and response rates; `Accepted` should mean the product was opened |
| `SERVICE_INTERACTIONS.NOTE` | Banker and contact-center notes | | Redact before classifying; AI_CLASSIFY labels are in `SERVICE_NOTES_AI` |
| `OFFERS.*` | Offer catalog and eligibility rules | | `ANNUAL_VALUE` drives expected value |

## 6. Validate

- **Reconcile the portfolio.** Compare active households, customers and deposits in `V_HOUSEHOLD_CURRENT` and `V_BALANCE_TREND` with your general ledger or MIS for the same month-end. Differences usually come from householding rules or closed-account handling.
- **Check the labels.** Before trusting the churn model, confirm that `ML.TRAINING_SPINE.CHURNED_3M` matches your attrition definition for a sample of households.
- **Model checks.** Read `ML.MODEL_EVAL` (held-out AUC, top-decile lift, feature importance). Retrain twice and compare `HASH_AGG` of `ML.HOUSEHOLD_SCORES` to confirm reproducibility. Check score distributions by segment and by any protected-class proxies your fair-lending team requires.
- **Rules before scores.** For a sample of queue rows, check each eligibility rule in `V_OFFER_CANDIDATES` by hand, and test that a suppressed household leaves `V_NBA_QUEUE`.
- **Masking.** Query `V_CUSTOMERS` as `C360_MARKETING_ROLE` and confirm no direct identifiers appear; repeat through the agent and the AI summary.
- **AI checks.** Compare `AI_CLASSIFY` labels with a hand-labeled sample of your notes before using them as features (on the synthetic notes, 99.4% matched the generator's template). Read AI summaries against the household data before sharing them.
