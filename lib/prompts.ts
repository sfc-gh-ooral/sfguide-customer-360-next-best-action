import type { HouseholdDetail } from './types';
import { featureLabel } from './format';

// The AI relationship summary prompt. It sees only what the chosen role sees (masked PII for marketing).
export function summaryPrompt(d: HouseholdDetail): string {
  const h = d.household;
  const facts = {
    household: h.name, segment: h.segment, tenureYears: h.tenureYears, members: d.customers.map((c) => ({ name: `${c.firstName} ${c.lastName}`, age: c.age, profit12m: c.profit12m })),
    deposits: Math.round(h.deposits), loans: Math.round(h.loans), depositChange3mPct: h.depositChange3m === null ? null : Math.round(h.depositChange3m * 100),
    profit12m: h.profit12m, profitDecile: h.profitDecile, churnScore: h.churn, propensity: h.propensity,
    churnDrivers: h.drivers.map((x) => `${featureLabel(x.feature)} = ${x.value}`),
    accounts: d.accounts.map((a) => ({ product: a.product, balance: a.balance, closed: a.closed })),
    recentEvents: d.events.slice(0, 12).map((e) => `${e.date} ${e.kind}: ${e.title} - ${e.detail}${e.amount ? ` (${e.amount})` : ''}`),
    topEligibleOffers: d.offers.filter((o) => o.eligible).slice(0, 3).map((o) => ({ offer: o.name, expectedValue: o.expectedValue, reason: o.reason })),
  };
  return 'You are briefing a relationship banker before a call. Using only the facts below, write a relationship summary in Markdown: ' +
    'one bold headline sentence, then three short sections titled "Relationship", "What changed" and "Suggested conversation" (2-3 bullets each). ' +
    'Use the numbers as given and round dollar amounts to the nearest $100. Service notes record what a customer asked or said, not completed transactions: say "asked about moving" rather than "moved" unless a transaction shows it. Use ### for the section titles. Mention the churn score and the best eligible offer. ' +
    'Do not name any real bank, brokerage or company; refer to them generically. This is synthetic data and scores are illustrative; ' +
    'offer eligibility and fair-lending review stay with the bank, so do not promise approval.\n\nFacts: ' + JSON.stringify(facts);
}
