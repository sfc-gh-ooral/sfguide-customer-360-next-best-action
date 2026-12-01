// Display helpers shared by the app, the AI prompt and the capture scripts.
export const usd = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined ? '—' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: digits, minimumFractionDigits: digits });
export function usdShort(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  const a = Math.abs(v), sign = v < 0 ? '-' : '';
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${sign}$${Math.round(a / 1e3)}k`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}k`;
  return `${sign}$${Math.round(a)}`;
}
export const pct = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(digits)}%`);
export const int = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString('en-US'));
export const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }) + (mo === 1 || mo === 12 ? ` ’${String(y).slice(2)}` : '');
};
export const dateLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export const PRODUCT_LABEL: Record<string, string> = {
  CHECKING: 'Checking', SAVINGS: 'Savings', CD: 'CD', CARD: 'Credit card', MORTGAGE: 'Mortgage', AUTO: 'Auto loan', RETENTION: 'Retention',
};

const FEATURE_LABELS: Record<string, string> = {
  DEPOSITS: 'Deposits', LOANS: 'Loan balances', CARD_BALANCE: 'Card balance', PRODUCTS: 'Products held', HAS_SAVINGS: 'Holds savings',
  HAS_CD: 'Holds a CD', HAS_CARD: 'Holds a card', HAS_MORTGAGE: 'Holds a mortgage', HAS_AUTO: 'Holds an auto loan', TENURE_YEARS: 'Tenure (years)',
  MEMBERS: 'Household members', SEGMENT_CODE: 'Segment', DEPOSIT_CHANGE_3M: 'Deposit change, 3 months', DEPOSIT_DECLINES_3M: 'Months with falling deposits',
  OUTSIDE_BROKERAGE_3M: 'Outside-brokerage card spend, 3 months', HOME_PURCHASE_3M: 'Home-purchase spend, 3 months', NEW_PAYROLL_3M: 'New payroll source',
  AUTO_SPEND_2M: 'Dealership spend, 2 months', TRAVEL_SPEND_2M: 'Travel spend, 2 months', CD_RATE_VIEWS_2M: 'CD rate page views', MORTGAGE_RATE_VIEWS_2M: 'Mortgage rate page views',
  AUTO_LOAN_VIEWS_2M: 'Auto loan page views', SESSIONS_3M: 'Digital sessions, 3 months', MOVING_MONEY_NOTES_3M: 'Notes about moving money (AI_CLASSIFY)',
  RATE_NOTES_3M: 'Rate questions (AI_CLASSIFY)', HOME_NOTES_3M: 'Home-purchase questions (AI_CLASSIFY)', FEE_NOTES_6M: 'Fee complaints (AI_CLASSIFY)', PROFIT_3M: 'Profit, 3 months',
};
export const featureLabel = (f: string) => FEATURE_LABELS[f] ?? f;
export function featureValue(f: string, v: number): string {
  if (f === 'DEPOSIT_CHANGE_3M') return pct(v, 0);
  if (/^HAS_|NEW_PAYROLL/.test(f)) return v > 0 ? 'Yes' : 'No';
  if (/DEPOSITS|LOANS|BALANCE|BROKERAGE|PURCHASE|SPEND|PROFIT/.test(f)) return usdShort(v);
  if (f === 'SEGMENT_CODE') return ['Mass market', 'Mass affluent', 'Affluent', 'Small business owner'][v] ?? String(v);
  return int(v);
}

// Model scores are shown floored to two decimals, so 0.9988 reads 0.99 rather than a certain 1.00.
export const score = (v: number | null | undefined) => (v === null || v === undefined ? '—' : (Math.floor(v * 100) / 100).toFixed(2));
