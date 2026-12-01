import type { HouseholdRow } from '@/lib/types';
import { score } from '@/lib/format';

export function Flags({ h }: { h: HouseholdRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      {h.churn !== null && h.churn >= 0.5 && <span className="chip chip-risk">Churn {score(h.churn)}</span>}
      {h.balancesFalling && <span className="chip chip-risk">Falling balances</span>}
      {h.hiddenValue && <span className="chip chip-spruce">Hidden value</span>}
      {h.lifeEvent && <span className="chip chip-nba">Life event</span>}
    </span>
  );
}
