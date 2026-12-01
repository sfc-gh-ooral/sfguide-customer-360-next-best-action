import { query } from './snowflake';
import type { RoleId } from './roles';
import type { Campaigns, Driver, HouseholdDetail, HouseholdRow, Portfolio, Product, Queue } from './types';

// Live screen data. Every query reads the APP views under the chosen role (Dynamic Data Masking applies),
// and every user-supplied value is a bind variable.
type Row = Record<string, unknown>;
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const nn = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const AS_OF = '2026-11-30';
const usdK = (v: number) => `$${Math.round(v / 1000)}k`;

// Columns shared by the household list and the household header.
const HH_COLS = `h.HOUSEHOLD_ID, h.HOUSEHOLD_NAME, h.SEGMENT, h.MARKETING_SEGMENT, h.REGION, h.STATUS, h.MEMBERS, h.TENURE_YEARS,
  h.DEPOSITS::FLOAT AS DEPOSITS, h.LOANS::FLOAT AS LOANS, h.PRODUCTS::INT AS PRODUCTS, h.DEPOSIT_CHANGE_3M::FLOAT AS DEPOSIT_CHANGE_3M,
  h.BALANCES_FALLING, h.PROFIT_12M::FLOAT AS PROFIT_12M, h.PROFIT_DECILE, h.CHURN_SCORE::FLOAT AS CHURN_SCORE,
  q.OFFER_NAME AS BEST_OFFER, q.EXPECTED_VALUE::FLOAT AS EXPECTED_VALUE,
  (COALESCE(h.NEW_PAYROLL_3M, 0) > 0 AND COALESCE(h.HOME_PURCHASE_3M, 0) > 0 AND COALESCE(h.HAS_MORTGAGE, 0) = 0) AS LIFE_EVENT,
  (h.PROFIT_DECILE = 10 AND EXISTS (SELECT 1 FROM V_CUSTOMERS c WHERE c.HOUSEHOLD_ID = h.HOUSEHOLD_ID AND c.PROFIT_12M < 0)) AS HIDDEN_VALUE`;

function toHousehold(r: Row): HouseholdRow {
  return {
    id: s(r.HOUSEHOLD_ID), name: s(r.HOUSEHOLD_NAME), segment: s(r.SEGMENT), marketingSegment: s(r.MARKETING_SEGMENT), region: s(r.REGION),
    status: s(r.STATUS), members: n(r.MEMBERS), deposits: n(r.DEPOSITS), loans: n(r.LOANS), products: n(r.PRODUCTS),
    depositChange3m: nn(r.DEPOSIT_CHANGE_3M), balancesFalling: !!r.BALANCES_FALLING, profit12m: n(r.PROFIT_12M), profitDecile: n(r.PROFIT_DECILE),
    churn: nn(r.CHURN_SCORE), bestOffer: r.BEST_OFFER ? s(r.BEST_OFFER) : null, expectedValue: nn(r.EXPECTED_VALUE),
    lifeEvent: !!r.LIFE_EVENT, hiddenValue: !!r.HIDDEN_VALUE,
  };
}

export async function livePortfolio(role: RoleId): Promise<Portfolio> {
  const [k] = await query<Row>(role, `
    SELECT COUNT_IF(STATUS = 'Active') AS HOUSEHOLDS, SUM(IFF(STATUS = 'Active', MEMBERS, 0)) AS CUSTOMERS,
      SUM(DEPOSITS)::FLOAT AS DEPOSITS, SUM(LOANS)::FLOAT AS LOANS, AVG(IFF(STATUS = 'Active', PRODUCTS, NULL))::FLOAT AS AVG_PRODUCTS,
      COUNT_IF(STATUS = 'Attrited') AS ATTRITED, COUNT(*) AS TOTAL,
      COUNT_IF(CHURN_SCORE >= 0.5) AS AT_RISK, SUM(IFF(CHURN_SCORE >= 0.5, DEPOSITS, 0))::FLOAT AS AT_RISK_DEPOSITS
    FROM V_HOUSEHOLD_CURRENT`);
  const trendRows = await query<Row>(role, `
    SELECT TO_CHAR(MONTH_END, 'YYYY-MM') AS MONTH, PRODUCT, BALANCE::FLOAT AS BALANCE FROM V_BALANCE_TREND ORDER BY MONTH_END`);
  const months = new Map<string, Portfolio['trend'][number]>();
  for (const r of trendRows) {
    const m = s(r.MONTH);
    const t = months.get(m) ?? { month: m, CHECKING: 0, SAVINGS: 0, CD: 0, loans: 0 };
    const p = s(r.PRODUCT);
    if (p === 'CHECKING' || p === 'SAVINGS' || p === 'CD') t[p] += n(r.BALANCE);
    else if (p === 'MORTGAGE' || p === 'AUTO') t.loans += n(r.BALANCE);
    months.set(m, t);
  }
  const trend = [...months.values()];
  const pen = await query<Row>(role, `
    SELECT p.PRODUCT, COUNT_IF(p.HELD = 1) AS HOUSEHOLDS, AVG(p.HELD)::FLOAT AS SHARE
    FROM (SELECT HOUSEHOLD_ID, 1::FLOAT AS CHECKING, HAS_SAVINGS::FLOAT AS SAVINGS, HAS_CD::FLOAT AS CD, HAS_CARD::FLOAT AS CARD, HAS_MORTGAGE::FLOAT AS MORTGAGE, HAS_AUTO::FLOAT AS AUTO
          FROM V_HOUSEHOLD_CURRENT WHERE STATUS = 'Active')
      UNPIVOT (HELD FOR PRODUCT IN (CHECKING, SAVINGS, CD, CARD, MORTGAGE, AUTO)) p
    GROUP BY p.PRODUCT ORDER BY SHARE DESC`);
  const seg = await query<Row>(role, `
    SELECT SEGMENT, COUNT(*) AS HOUSEHOLDS, COUNT_IF(STATUS = 'Attrited') AS ATTRITED, COUNT_IF(CHURN_SCORE >= 0.5) AS AT_RISK
    FROM V_HOUSEHOLD_CURRENT GROUP BY SEGMENT ORDER BY ATTRITED / COUNT(*) DESC`);
  const [spot] = await query<Row>(role, `
    WITH falling AS (SELECT HOUSEHOLD_ID, HOUSEHOLD_NAME, DEPOSIT_CHANGE_3M, DEPOSITS / (1 + DEPOSIT_CHANGE_3M) - DEPOSITS AS LOST FROM V_HOUSEHOLD_CURRENT
                     WHERE STATUS = 'Active' AND BALANCES_FALLING AND SEGMENT = 'Mass affluent' AND OUTSIDE_BROKERAGE_3M > 0),
         hidden AS (SELECT h.HOUSEHOLD_ID, h.HOUSEHOLD_NAME, c.FIRST_NAME, c.PROFIT_12M FROM V_HOUSEHOLD_CURRENT h
                    JOIN V_CUSTOMERS c ON c.HOUSEHOLD_ID = h.HOUSEHOLD_ID WHERE h.PROFIT_DECILE = 10 AND c.PROFIT_12M < 0 AND h.STATUS = 'Active'),
         life AS (SELECT HOUSEHOLD_ID, HOUSEHOLD_NAME, P_MORTGAGE FROM V_HOUSEHOLD_CURRENT
                  WHERE STATUS = 'Active' AND NEW_PAYROLL_3M > 0 AND HOME_PURCHASE_3M > 0 AND HAS_MORTGAGE = 0)
    SELECT (SELECT COUNT(*) FROM falling) AS F_N, (SELECT MAX_BY(HOUSEHOLD_ID, LOST) FROM falling) AS F_ID,
      (SELECT MAX_BY(HOUSEHOLD_NAME, LOST) FROM falling) AS F_NAME, (SELECT MAX_BY(DEPOSIT_CHANGE_3M, LOST)::FLOAT FROM falling) AS F_CHG, (SELECT MAX(LOST)::FLOAT FROM falling) AS F_LOST,
      (SELECT COUNT(DISTINCT HOUSEHOLD_ID) FROM hidden) AS H_N, (SELECT MIN_BY(HOUSEHOLD_ID, PROFIT_12M) FROM hidden) AS H_ID,
      (SELECT MIN_BY(HOUSEHOLD_NAME, PROFIT_12M) FROM hidden) AS H_NAME,
      (SELECT COUNT(*) FROM life) AS L_N, (SELECT MAX_BY(HOUSEHOLD_ID, P_MORTGAGE) FROM life) AS L_ID,
      (SELECT MAX_BY(HOUSEHOLD_NAME, P_MORTGAGE) FROM life) AS L_NAME, (SELECT MAX(P_MORTGAGE)::FLOAT FROM life) AS L_P`);
  const [fat] = await query<Row>(role, `
    SELECT COUNT(DISTINCT HOUSEHOLD_ID) AS HH, COUNT(*) AS TOUCHES, SUM(ACCEPTED) AS ACCEPTED FROM V_CAMPAIGN_TOUCHES
    WHERE MARKETING_SEGMENT = 'Mass market · under 35' AND OFFER_ID = 'O-CARD'`);
  return {
    asOf: AS_OF,
    kpis: { households: n(k.HOUSEHOLDS), customers: n(k.CUSTOMERS), deposits: n(k.DEPOSITS), depositsYearAgo: trend[0] ? trend[0].CHECKING + trend[0].SAVINGS + trend[0].CD : 0,
      loans: n(k.LOANS), avgProducts: n(k.AVG_PRODUCTS), attritionRate: n(k.ATTRITED) / Math.max(1, n(k.TOTAL)), attrited: n(k.ATTRITED),
      atRisk: n(k.AT_RISK), atRiskDeposits: n(k.AT_RISK_DEPOSITS) },
    trend,
    penetration: pen.map((r) => ({ product: s(r.PRODUCT) as Product, share: n(r.SHARE), households: n(r.HOUSEHOLDS) })),
    attritionBySegment: seg.map((r) => ({ segment: s(r.SEGMENT), households: n(r.HOUSEHOLDS), attrited: n(r.ATTRITED), rate: n(r.ATTRITED) / Math.max(1, n(r.HOUSEHOLDS)), atRisk: n(r.AT_RISK) })),
    spotlights: [
      { kind: 'falling', count: n(spot.F_N), householdId: s(spot.F_ID), title: `${n(spot.F_N)} mass-affluent households with falling balances and outside-brokerage spend`,
        detail: `${s(spot.F_NAME)}: deposits down ${Math.round(-100 * n(spot.F_CHG))}% (${usdK(n(spot.F_LOST))}) in three months.` },
      { kind: 'hidden', count: n(spot.H_N), householdId: s(spot.H_ID), title: `${n(spot.H_N)} top-decile households hide an unprofitable customer`,
        detail: `${s(spot.H_NAME)}: one member loses money at account level; the household is in the top profit decile.` },
      { kind: 'fatigue', count: n(fat.HH), title: `${n(fat.TOUCHES).toLocaleString('en-US')} premium card emails to "Mass market · under 35", ${n(fat.ACCEPTED)} accepted`,
        detail: `${n(fat.HH)} households got the same offer up to six times this year.` },
      { kind: 'lifeevent', count: n(spot.L_N), householdId: s(spot.L_ID), title: `${n(spot.L_N)} households show a home-purchase life event`,
        detail: `${s(spot.L_NAME)}: new payroll deposit and home-purchase spend, ${Math.round(100 * n(spot.L_P))}% mortgage propensity; no current campaign offers a mortgage.` },
    ],
  };
}

const LIST_FILTERS: Record<string, string> = {
  all: `h.STATUS = 'Active'`,
  atrisk: `h.STATUS = 'Active' AND h.CHURN_SCORE >= 0.5`,
  falling: `h.STATUS = 'Active' AND h.BALANCES_FALLING`,
  hidden: `h.STATUS = 'Active' AND h.PROFIT_DECILE = 10 AND EXISTS (SELECT 1 FROM V_CUSTOMERS c WHERE c.HOUSEHOLD_ID = h.HOUSEHOLD_ID AND c.PROFIT_12M < 0)`,
  lifeevent: `h.STATUS = 'Active' AND h.NEW_PAYROLL_3M > 0 AND h.HOME_PURCHASE_3M > 0 AND h.HAS_MORTGAGE = 0`,
};
export const HOUSEHOLD_FILTERS = Object.keys(LIST_FILTERS);

// Up to 80 households for a filter, most valuable first (the filter text is from a fixed list, never user input).
export async function liveHouseholds(role: RoleId, filter: string): Promise<{ rows: HouseholdRow[]; total: number }> {
  const where = LIST_FILTERS[filter] ?? LIST_FILTERS.all;
  const [c] = await query<Row>(role, `SELECT COUNT(*) AS N FROM V_HOUSEHOLD_CURRENT h WHERE ${where}`);
  const rows = await query<Row>(role, `SELECT ${HH_COLS} FROM V_HOUSEHOLD_CURRENT h LEFT JOIN V_NBA_QUEUE q ON q.HOUSEHOLD_ID = h.HOUSEHOLD_ID
    WHERE ${where} ORDER BY COALESCE(q.EXPECTED_VALUE, 0) DESC, h.DEPOSITS DESC LIMIT 80`);
  return { rows: rows.map(toHousehold), total: n(c.N) };
}

export async function liveHousehold(role: RoleId, id: string): Promise<HouseholdDetail | null> {
  const [h] = await query<Row>(role, `SELECT ${HH_COLS}, h.P_CD::FLOAT AS P_CD, h.P_SAVINGS::FLOAT AS P_SAVINGS, h.P_CARD::FLOAT AS P_CARD,
      h.P_AUTO::FLOAT AS P_AUTO, h.P_MORTGAGE::FLOAT AS P_MORTGAGE, h.CHURN_DRIVERS::STRING AS DRIVERS,
      h.OUTSIDE_BROKERAGE_3M::FLOAT AS OB, h.HOME_PURCHASE_3M::FLOAT AS HP, h.NEW_PAYROLL_3M::FLOAT AS NP, h.CD_RATE_VIEWS_2M::FLOAT AS CDV,
      h.MOVING_MONEY_NOTES_3M::FLOAT AS MM
    FROM V_HOUSEHOLD_CURRENT h LEFT JOIN V_NBA_QUEUE q ON q.HOUSEHOLD_ID = h.HOUSEHOLD_ID WHERE h.HOUSEHOLD_ID = ?`, [id]);
  if (!h) return null;
  const [customers, accounts, hist, events, offers] = await Promise.all([
    query<Row>(role, `SELECT CUSTOMER_ID, FIRST_NAME, LAST_NAME, AGE, TO_CHAR(DATE_OF_BIRTH, 'YYYY-MM-DD') AS DOB, EMAIL, PHONE, IS_PRIMARY,
      PROFIT_12M::FLOAT AS PROFIT_12M FROM V_CUSTOMERS WHERE HOUSEHOLD_ID = ? ORDER BY CUSTOMER_ID`, [id]),
    query<Row>(role, `SELECT ACCOUNT_ID, CUSTOMER_ID, PRODUCT, TO_CHAR(OPEN_DATE, 'YYYY-MM-DD') AS OPENED, TO_CHAR(CLOSE_DATE, 'YYYY-MM-DD') AS CLOSED,
      RATE::FLOAT AS RATE, BALANCE::FLOAT AS BALANCE FROM V_ACCOUNTS WHERE HOUSEHOLD_ID = ?
      ORDER BY DECODE(PRODUCT, 'CHECKING', 1, 'SAVINGS', 2, 'CD', 3, 'CARD', 4, 'MORTGAGE', 5, 6), ACCOUNT_ID`, [id]),
    query<Row>(role, `SELECT TO_CHAR(MONTH_END, 'YYYY-MM') AS MONTH, PRODUCT, BALANCE::FLOAT AS BALANCE FROM V_BALANCE_HISTORY
      WHERE HOUSEHOLD_ID = ? ORDER BY MONTH_END`, [id]),
    query<Row>(role, `SELECT TO_CHAR(EVENT_DATE, 'YYYY-MM-DD') AS D, KIND, TITLE, DETAIL, AMOUNT::FLOAT AS AMOUNT FROM V_EVENTS
      WHERE HOUSEHOLD_ID = ? ORDER BY EVENT_DATE DESC, KIND, TITLE, DETAIL LIMIT 25`, [id]),
    query<Row>(role, `SELECT OFFER_ID, OFFER_NAME, PRODUCT, CHANNEL, PROPENSITY::FLOAT AS PROPENSITY, EXPECTED_VALUE::FLOAT AS EV, ELIGIBLE,
      SEGMENT_OK, DEPOSITS_OK, NOT_HELD, NOT_FATIGUED, TOUCHES_6M, REASON FROM V_OFFER_CANDIDATES WHERE HOUSEHOLD_ID = ?
      ORDER BY ELIGIBLE DESC, EXPECTED_VALUE DESC`, [id]),
  ]);
  const byMonth = new Map<string, HouseholdDetail['history'][number]>();
  for (const r of hist) {
    const m = s(r.MONTH);
    const row = byMonth.get(m) ?? { month: m, CHECKING: 0, SAVINGS: 0, CD: 0, CARD: 0, MORTGAGE: 0, AUTO: 0 };
    row[s(r.PRODUCT) as Product] = n(r.BALANCE);
    byMonth.set(m, row);
  }
  const base = toHousehold(h);
  return {
    role,
    household: { ...base, tenureYears: n(h.TENURE_YEARS),
      propensity: { CD: nn(h.P_CD), SAVINGS: nn(h.P_SAVINGS), CARD: nn(h.P_CARD), AUTO: nn(h.P_AUTO), MORTGAGE: nn(h.P_MORTGAGE) },
      drivers: (h.DRIVERS ? JSON.parse(s(h.DRIVERS)) : []) as Driver[],
      outsideBrokerage3m: n(h.OB), homePurchase3m: n(h.HP), newPayroll3m: n(h.NP) > 0, cdRateViews2m: n(h.CDV), movingMoneyNotes3m: n(h.MM) },
    customers: customers.map((r) => ({ id: s(r.CUSTOMER_ID), firstName: s(r.FIRST_NAME), lastName: s(r.LAST_NAME), age: n(r.AGE), dob: s(r.DOB),
      email: s(r.EMAIL), phone: s(r.PHONE), primary: !!r.IS_PRIMARY, profit12m: n(r.PROFIT_12M) })),
    accounts: accounts.map((r) => ({ id: s(r.ACCOUNT_ID), customerId: s(r.CUSTOMER_ID), product: s(r.PRODUCT) as Product, opened: s(r.OPENED),
      closed: r.CLOSED ? s(r.CLOSED) : null, rate: n(r.RATE), balance: nn(r.BALANCE) })),
    history: [...byMonth.values()],
    events: events.map((r) => ({ date: s(r.D), kind: s(r.KIND), title: s(r.TITLE), detail: s(r.DETAIL), amount: nn(r.AMOUNT) })),
    offers: offers.map((r) => ({ offerId: s(r.OFFER_ID), name: s(r.OFFER_NAME), product: s(r.PRODUCT), channel: s(r.CHANNEL), propensity: n(r.PROPENSITY),
      expectedValue: n(r.EV), eligible: !!r.ELIGIBLE, touches6m: n(r.TOUCHES_6M), reason: s(r.REASON),
      checks: { segment: !!r.SEGMENT_OK, deposits: !!r.DEPOSITS_OK, notHeld: !!r.NOT_HELD, notFatigued: !!r.NOT_FATIGUED } })),
  };
}

export async function liveQueue(role: RoleId): Promise<Queue> {
  const rows = await query<Row>(role, `SELECT QUEUE_RANK, HOUSEHOLD_ID, HOUSEHOLD_NAME, SEGMENT, MARKETING_SEGMENT, DEPOSITS::FLOAT AS DEPOSITS,
      CHURN_SCORE::FLOAT AS CHURN, PROFIT_DECILE, OFFER_ID, OFFER_NAME, PRODUCT, CHANNEL, PROPENSITY::FLOAT AS PROPENSITY,
      EXPECTED_VALUE::FLOAT AS EV, REASON, TOUCHES_6M, LAST_ACTION, ASSIGNEE
    FROM V_NBA_QUEUE ORDER BY QUEUE_RANK LIMIT 150`);
  const tot = await query<Row>(role, `SELECT OFFER_NAME, COUNT(*) AS N, SUM(EXPECTED_VALUE)::FLOAT AS EV FROM V_NBA_QUEUE GROUP BY OFFER_NAME ORDER BY EV DESC`);
  return {
    rows: rows.map((r) => ({ rank: n(r.QUEUE_RANK), id: s(r.HOUSEHOLD_ID), name: s(r.HOUSEHOLD_NAME), segment: s(r.SEGMENT), marketingSegment: s(r.MARKETING_SEGMENT),
      deposits: n(r.DEPOSITS), churn: n(r.CHURN), profitDecile: n(r.PROFIT_DECILE), offerId: s(r.OFFER_ID), offer: s(r.OFFER_NAME), product: s(r.PRODUCT),
      channel: s(r.CHANNEL), propensity: n(r.PROPENSITY), expectedValue: n(r.EV), reason: s(r.REASON), touches6m: n(r.TOUCHES_6M),
      lastAction: r.LAST_ACTION ? s(r.LAST_ACTION) : null, assignee: r.ASSIGNEE ? s(r.ASSIGNEE) : null })),
    totals: { households: tot.reduce((a, r) => a + n(r.N), 0), expectedValue: tot.reduce((a, r) => a + n(r.EV), 0),
      byOffer: tot.map((r) => ({ offer: s(r.OFFER_NAME), households: n(r.N), expectedValue: n(r.EV) })) },
  };
}

export async function liveCampaigns(role: RoleId): Promise<Campaigns> {
  const camps = await query<Row>(role, `SELECT CAMPAIGN_ID, CAMPAIGN_NAME, ANY_VALUE(OFFER_NAME) AS OFFER, LISTAGG(DISTINCT CHANNEL, ', ') AS CHANNEL,
      COUNT(*) AS TOUCHES, COUNT(DISTINCT HOUSEHOLD_ID) AS HH, AVG(IFF(RESPONSE <> 'No response', 1, 0))::FLOAT AS OPEN_RATE,
      AVG(RESPONDED)::FLOAT AS RESP, AVG(ACCEPTED)::FLOAT AS ACC
    FROM V_CAMPAIGN_TOUCHES GROUP BY CAMPAIGN_ID, CAMPAIGN_NAME ORDER BY TOUCHES DESC`);
  const matrix = await query<Row>(role, `SELECT MARKETING_SEGMENT, OFFER_NAME, COUNT(*) AS TOUCHES, COUNT(DISTINCT HOUSEHOLD_ID) AS HH,
      AVG(RESPONDED)::FLOAT AS RESP, AVG(ACCEPTED)::FLOAT AS ACC, SUM(ACCEPTED) AS ACCEPTED
    FROM V_CAMPAIGN_TOUCHES GROUP BY ALL ORDER BY MARKETING_SEGMENT, OFFER_NAME`);
  const supp = await query<Row>(role, `SELECT MARKETING_SEGMENT, OFFER_NAME, COUNT(*) AS N FROM V_OFFER_CANDIDATES
    WHERE SEGMENT_OK AND DEPOSITS_OK AND NOT_HELD AND NOT NOT_FATIGUED GROUP BY ALL`);
  const [life] = await query<Row>(role, `
    WITH life AS (SELECT HOUSEHOLD_ID FROM V_HOUSEHOLD_CURRENT WHERE STATUS = 'Active' AND NEW_PAYROLL_3M > 0 AND HOME_PURCHASE_3M > 0 AND HAS_MORTGAGE = 0)
    SELECT (SELECT COUNT(*) FROM life) AS HH,
      (SELECT COUNT(*) FROM V_CAMPAIGN_TOUCHES t JOIN life USING (HOUSEHOLD_ID) WHERE t.PRODUCT = 'MORTGAGE') AS MT,
      (SELECT COUNT(DISTINCT CAMPAIGN_ID) FROM V_CAMPAIGN_TOUCHES WHERE PRODUCT = 'MORTGAGE') AS MC,
      (SELECT COUNT(*) FROM V_NBA_QUEUE q JOIN life USING (HOUSEHOLD_ID) WHERE q.PRODUCT = 'MORTGAGE') AS IQ,
      (SELECT SUM(EXPECTED_VALUE)::FLOAT FROM V_NBA_QUEUE q JOIN life USING (HOUSEHOLD_ID) WHERE q.PRODUCT = 'MORTGAGE') AS EV`);
  const m = matrix.map((r) => ({ segment: s(r.MARKETING_SEGMENT), offer: s(r.OFFER_NAME), touches: n(r.TOUCHES), households: n(r.HH),
    touchesPerHousehold: n(r.TOUCHES) / Math.max(1, n(r.HH)), responseRate: n(r.RESP), acceptRate: n(r.ACC), accepted: n(r.ACCEPTED) }));
  const suppressed = new Map(supp.map((r) => [`${s(r.MARKETING_SEGMENT)}|${s(r.OFFER_NAME)}`, n(r.N)]));
  return {
    campaigns: camps.map((r) => ({ id: s(r.CAMPAIGN_ID), name: s(r.CAMPAIGN_NAME), offer: s(r.OFFER), channel: s(r.CHANNEL), touches: n(r.TOUCHES),
      households: n(r.HH), openRate: n(r.OPEN_RATE), responseRate: n(r.RESP), acceptRate: n(r.ACC) })),
    matrix: m.map((c) => ({ segment: c.segment, offer: c.offer, touches: c.touches, households: c.households, touchesPerHousehold: c.touchesPerHousehold, responseRate: c.responseRate, acceptRate: c.acceptRate })),
    fatigue: m.filter((c) => c.touchesPerHousehold >= 3).sort((a, b) => a.acceptRate - b.acceptRate || b.touches - a.touches)
      .map((c) => ({ segment: c.segment, offer: c.offer, touches: c.touches, households: c.households, touchesPerHousehold: c.touchesPerHousehold,
        accepted: c.accepted, suppressedNow: suppressed.get(`${c.segment}|${c.offer}`) ?? 0 })),
    lifeEvent: { households: n(life.HH), mortgageTouches: n(life.MT), mortgageCampaigns: n(life.MC), inQueue: n(life.IQ), expectedValue: n(life.EV) },
  };
}

const MODEL_ARGS = `DEPOSITS, LOANS, CARD_BALANCE, PRODUCTS, HAS_SAVINGS, HAS_CD, HAS_CARD, HAS_MORTGAGE, HAS_AUTO, TENURE_YEARS, MEMBERS,
  SEGMENT_CODE, DEPOSIT_CHANGE_3M, DEPOSIT_DECLINES_3M, OUTSIDE_BROKERAGE_3M, HOME_PURCHASE_3M, NEW_PAYROLL_3M, AUTO_SPEND_2M, TRAVEL_SPEND_2M,
  CD_RATE_VIEWS_2M, MORTGAGE_RATE_VIEWS_2M, AUTO_LOAN_VIEWS_2M, SESSIONS_3M, MOVING_MONEY_NOTES_3M, RATE_NOTES_3M, HOME_NOTES_3M, FEE_NOTES_6M, PROFIT_3M`;

const INTENTS = ['Moving money to another institution', 'Rate or CD inquiry', 'Home purchase or mortgage question', 'Fee complaint',
  'Card servicing', 'Digital banking access', 'General servicing'];

// Re-scores one household now: both registered models and the churn model's SHAP explanation run from
// SQL on its latest Feature Store row, and AI_CLASSIFY re-reads its three latest service notes.
export async function liveRescore(role: RoleId, id: string) {
  const [[r], notes] = await Promise.all([
    query<Row>(role, `SELECT
      CUSTOMER_360_NBA.ML.CHURN_MODEL!PREDICT_PROBA(${MODEL_ARGS}):output_feature_1::FLOAT AS CHURN,
      CUSTOMER_360_NBA.ML.PROPENSITY_MODEL!PREDICT_PROBA(${MODEL_ARGS}) AS P,
      OBJECT_CONSTRUCT(v.*) AS F, OBJECT_CONSTRUCT(x.*) AS X
    FROM V_LATEST_SIGNALS v, TABLE(CUSTOMER_360_NBA.ML.CHURN_MODEL!EXPLAIN(${MODEL_ARGS})) x WHERE v.HOUSEHOLD_ID = ?`, [id]),
    query<Row>(role, `SELECT TO_CHAR(INTERACTION_DATE, 'YYYY-MM-DD') AS D, NOTE, AI_INTENT AS STORED,
      AI_CLASSIFY(NOTE, PARSE_JSON(?), {'task_description': 'Classify the main intent of a bank service note written by a banker or contact-center agent.'}):labels[0]::STRING AS LIVE
    FROM V_SERVICE_NOTES WHERE HOUSEHOLD_ID = ? ORDER BY INTERACTION_DATE DESC, INTERACTION_ID LIMIT 3`, [JSON.stringify(INTENTS), id]),
  ]);
  if (!r) return null;
  const obj = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v) as Record<string, number>;
  const p = obj(r.P), x = obj(r.X), f = obj(r.F);
  const round = (v: number) => Math.round(v * 10000) / 10000;
  const drivers: Driver[] = Object.entries(x)
    .map(([k, v]) => ({ feature: k.replace(/_explanation$/i, '').toUpperCase(), contribution: Number(v) }))
    .sort((a, b) => b.contribution - a.contribution).slice(0, 3).filter((d) => d.contribution > 0)
    .map((d) => ({ feature: d.feature, value: round(n(f[d.feature])), contribution: round(d.contribution) }));
  return { churn: round(n(r.CHURN)), propensity: { CD: round(p.output_feature_1), SAVINGS: round(p.output_feature_2), CARD: round(p.output_feature_3),
    AUTO: round(p.output_feature_4), MORTGAGE: round(p.output_feature_5) }, drivers,
    notes: notes.map((m) => ({ date: s(m.D), note: s(m.NOTE), stored: s(m.STORED), live: s(m.LIVE) })) };
}
