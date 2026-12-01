# Synthetic data

Everything in this pack is synthetic. No customer data, real people or real companies. `sql/setup.sql`
generates it in Snowflake with a seeded hash function (`RAW.C360_U(id, k)`), so every run produces the same
households, balances, transactions and touches. The app's Sample mode reads `public/sample/`, captured
from the Live app by `scripts/capture-sample.mjs` after a full setup run.

As-of date: **2026-11-30**. Months 1 to 12 are December 2025 to November 2026.

## Tables (schema `CUSTOMER_360_NBA.RAW`)

| Table | Rows | What it holds |
|---|---|---|
| `HOUSEHOLDS` | 4,000 | Segment (Mass market, Mass affluent, Affluent, Small business owner), marketing segment (segment and age band), region, tenure |
| `CUSTOMERS` | 6,984 | One to three members per household. Names come from short first and last name lists. Emails (`client.<random>@example.com`) and phones (fictional 555-01xx range) are random on each run and not derived from the name or household ID, so the marketing role can't rebuild them from fields it can see |
| `ACCOUNTS` | 12,237 | Checking, savings, CD, card, mortgage and auto loan, with open and close dates |
| `BALANCES_MONTHLY` | 140,057 | Month-end balance per account |
| `TRANSACTIONS` | 319,631 | Categorized payroll, spend and signal transactions on each household's primary checking and card |
| `DIGITAL_SESSIONS` | 103,173 | App and web sessions with the page visited (CD rates, mortgage rates, auto loans and routine pages) |
| `CAMPAIGN_TOUCHES` | 5,784 | Five campaigns over the year, with channel and response |
| `SERVICE_INTERACTIONS` | 2,713 | Short banker and contact-center notes. `GENERATOR_INTENT` is the template used and is only for measuring AI_CLASSIFY agreement |
| `OFFERS` | 6 | Offer catalog with eligibility rules as columns |

## How behavior is generated

- **Attrition.** About 7% of households (more in mass market, fewer in affluent) close their deposit accounts between June and November 2026. In 70% of them, deposits fall 30% a month for three months first, and households with an outside-brokerage relationship show card spend at an outside brokerage. The other 30% leave with no warning. A further 4.5% of households are "at risk now": their deposits fall from September 2026 on. As noise, 7% of staying households dip 20% for two months and recover.
- **Product openings.** Households without a product may open it during the year. For 65% of openings, a signal shows up in the two months before: CD rate page views, a checking balance surge before savings, large debit travel spend before a card, a dealership deposit before an auto loan, or a life event before a mortgage (a second payroll source, then home inspection, title and moving spend). 35% of openings have no signal, and 40% of signals lead to no opening.
- **Campaigns.** A premium card email series, two CD specials, a savings email and an auto direct-mail piece. No campaign offers a mortgage. "Accepted" responses happen only when the household really opened the product.
- **Service notes.** People who are leaving ask about moving money; mortgage and CD intent shows up as questions about home purchases and rates; everyone else gets routine notes. `AI_CLASSIFY` labels every note at setup. In the verification run it agreed with the generator's template intent on 2,697 of 2,713 notes (99.4%) on this synthetic data.

## Planted stories

| # | Household | What to look for | Where it shows |
|---|---|---|---|
| 1 | `H00417` · the Whitfield household (Mass affluent) | Deposits fall in September, October and November 2026 (down 50% in three months) while card spend at an outside brokerage appears, and the primary customer asks about wiring money out. Churn score is 0.99 and the next best action is a relationship review with a banker | Portfolio spotlight, Household view, Next best action |
| 2 | `H01208` · the Raman household (Affluent) | One member holds only a low-balance checking account and costs more to serve than she earns the bank (negative 12-month profit, frequent branch visits), but the household (savings, CD, mortgage, card) is in the top profit decile | Portfolio spotlight, Household view ("Hidden value") |
| 3 | `Mass market · under 35` segment, e.g. `H02031` · the Delgado household | 1,120 premium card emails to 192 card-less households, up to six each, and none accepted. The fatigue rule (three unanswered touches in six months) now suppresses the offer for them | Campaigns (fatigue card and heatmap), Household view (offer marked "Fatigued") |
| 4 | `H03150` · the Okafor household (Mass affluent) | A new payroll source from October 2026, then home inspection, title and moving spend, and a chat about pre-approval. No campaign targets mortgages; the next best action is a mortgage pre-approval | Campaigns (life-event card), Household view, Next best action |

Stories 1 and 4 also exist as cohorts produced by the same rules: 21 mass-affluent households with three months of falling balances and outside-brokerage spend, and 9 households with the home-purchase life event. The Portfolio spotlights pick the largest example in each cohort, so the life-event spotlight may name another household than `H03150`.

## Determinism

Two setup runs from a clean account produced identical households, accounts, balances, transactions, touches and notes. Retraining on the same data gives identical scores (`HASH_AGG` of `ML.HOUSEHOLD_SCORES` matched). The one source of run-to-run variation is `AI_CLASSIFY`: if it labels a few notes differently, the AI-derived note features change and scores can move by a few hundredths of a percentage point. That can reorder the long tail of the queue. The planted stories don't change. Emails and phone numbers are drawn at random on each run (see the `CUSTOMERS` row above); nothing reads them except the masked contact fields.
