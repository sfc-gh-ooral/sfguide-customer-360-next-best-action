import type { RoleId } from './roles';

export type Product = 'CHECKING' | 'SAVINGS' | 'CD' | 'CARD' | 'MORTGAGE' | 'AUTO';

export interface Portfolio {
  asOf: string;
  kpis: { households: number; customers: number; deposits: number; depositsYearAgo: number; loans: number;
          avgProducts: number; attritionRate: number; attrited: number; atRisk: number; atRiskDeposits: number };
  trend: { month: string; CHECKING: number; SAVINGS: number; CD: number; loans: number }[];
  penetration: { product: Product; share: number; households: number }[];
  attritionBySegment: { segment: string; households: number; attrited: number; rate: number; atRisk: number }[];
  spotlights: { kind: 'falling' | 'hidden' | 'lifeevent' | 'fatigue'; title: string; detail: string; householdId?: string; count: number }[];
}

export interface HouseholdRow {
  id: string; name: string; segment: string; marketingSegment: string; region: string; status: string; members: number;
  deposits: number; loans: number; products: number; depositChange3m: number | null; balancesFalling: boolean;
  profit12m: number; profitDecile: number; churn: number | null; bestOffer: string | null; expectedValue: number | null;
  lifeEvent: boolean; hiddenValue: boolean;
}

export interface Driver { feature: string; value: number; contribution: number }
export interface HouseholdDetail {
  role: RoleId;
  household: HouseholdRow & { tenureYears: number; propensity: Record<'CD' | 'SAVINGS' | 'CARD' | 'AUTO' | 'MORTGAGE', number | null>;
    drivers: Driver[]; outsideBrokerage3m: number; homePurchase3m: number; newPayroll3m: boolean; cdRateViews2m: number; movingMoneyNotes3m: number };
  customers: { id: string; firstName: string; lastName: string; age: number; dob: string; email: string; phone: string; primary: boolean; profit12m: number }[];
  accounts: { id: string; customerId: string; product: Product; opened: string; closed: string | null; rate: number; balance: number | null }[];
  history: { month: string; CHECKING: number; SAVINGS: number; CD: number; CARD: number; MORTGAGE: number; AUTO: number }[];
  events: { date: string; kind: string; title: string; detail: string; amount: number | null }[];
  offers: { offerId: string; name: string; product: string; channel: string; propensity: number; expectedValue: number; eligible: boolean;
    checks: { segment: boolean; deposits: boolean; notHeld: boolean; notFatigued: boolean }; touches6m: number; reason: string }[];
}

export interface QueueRow {
  rank: number; id: string; name: string; segment: string; marketingSegment: string; deposits: number; churn: number;
  profitDecile: number; offerId: string; offer: string; product: string; channel: string; propensity: number; expectedValue: number;
  reason: string; touches6m: number; lastAction: string | null; assignee: string | null;
}
export interface Queue { rows: QueueRow[]; totals: { households: number; expectedValue: number; byOffer: { offer: string; households: number; expectedValue: number }[] } }

export interface Campaigns {
  campaigns: { id: string; name: string; offer: string; channel: string; touches: number; households: number; openRate: number; responseRate: number; acceptRate: number }[];
  matrix: { segment: string; offer: string; touches: number; households: number; touchesPerHousehold: number; responseRate: number; acceptRate: number }[];
  fatigue: { segment: string; offer: string; touches: number; households: number; touchesPerHousehold: number; accepted: number; suppressedNow: number }[];
  lifeEvent: { households: number; mortgageTouches: number; mortgageCampaigns: number; inQueue: number; expectedValue: number };
}

export interface AiResult { text: string; source: 'sample' | 'live'; latencyMs?: number; sql?: string | null; table?: { columns: string[]; rows: (string | number | null)[][] } | null }
export interface RescoreNote { date: string; note: string; stored: string; live: string }
export interface Rescore { churn: number; propensity: Record<string, number>; drivers: Driver[]; notes: RescoreNote[]; latencyMs: number; source: 'sample' | 'live' }
