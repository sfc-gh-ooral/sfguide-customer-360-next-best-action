'use client';

import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/Shell';
import { Card, ErrorBox, Skeleton, SourceNote } from '@/components/ui';
import { useOp } from '@/lib/c360-data';
import { int, pct, usdShort } from '@/lib/format';
import type { HouseholdRow } from '@/lib/types';
import { Flags } from '@/components/Flags';

const FILTERS = [
  { id: 'all', label: 'All active' }, { id: 'atrisk', label: 'At risk' }, { id: 'falling', label: 'Falling balances' },
  { id: 'hidden', label: 'Hidden value' }, { id: 'lifeevent', label: 'Life event' },
];

export default function HouseholdsPage() {
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const { data, error, loading, source, latencyMs } = useOp<{ rows: HouseholdRow[]; total: number }>('households', { filter }, `households-${filter}`, [filter]);
  const rows = (data?.rows ?? []).filter((r) => !q || `${r.name} ${r.id} ${r.segment}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PageHeader eyebrow="Households" title="Find a household" right={<SourceNote source={source} latencyMs={latencyMs} />}>
        Households are ranked by the expected value of their best eligible offer. Filters come from the same signals the models use.
      </PageHeader>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="seg flex-wrap" role="radiogroup" aria-label="Filter households">
          {FILTERS.map((f) => <button key={f.id} role="radio" aria-checked={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>)}
        </div>
        <input className="field ml-auto w-full sm:w-64" placeholder="Search name or ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search households" />
      </div>
      {error && <ErrorBox message={error} />}
      {loading && <Skeleton h={420} />}
      {data && !loading && (
        <Card pad={false} title={`${int(data.total)} households`} sub={data.total > data.rows.length ? `Showing the top ${data.rows.length} by expected value` : undefined}>
          <ul className="md:hidden rows text-[13px]">
            {rows.map((h) => (
              <li key={h.id}>
                <div className="flex items-baseline justify-between gap-3">
                  <Link className="font-semibold hover:underline min-w-0" href={`/household?id=${h.id}`}>{h.name}</Link>
                  <span className="tabular font-semibold shrink-0">{usdShort(h.deposits)}</span>
                </div>
                <div className="text-[12px] mt-0.5 tabular" style={{ color: 'var(--muted)' }}>
                  {h.id} · {h.region} · {h.marketingSegment} · <span style={{ color: (h.depositChange3m ?? 0) < -0.05 ? 'var(--risk)' : undefined }}>{pct(h.depositChange3m, 0)} in 3 mo</span> · profit {usdShort(h.profit12m)} (decile {h.profitDecile})
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <Flags h={h} />
                  {h.bestOffer && <span className="chip chip-nba">{h.bestOffer} · EV {usdShort(h.expectedValue)}</span>}
                </div>
              </li>
            ))}
            {rows.length === 0 && <li className="text-center py-10" style={{ color: 'var(--muted)' }}>No households match that search.</li>}
          </ul>
          <div className="relative overflow-x-auto hidden md:block">
            <table className="tbl min-w-[860px]">
              <thead><tr><th>Household</th><th>Segment</th><th className="text-right">Deposits</th><th className="text-right">3-mo change</th>
                <th className="text-right">Profit, 12 mo</th><th>Signals</th><th>Best offer</th></tr></thead>
              <tbody>
                {rows.map((h) => (
                  <tr key={h.id}>
                    <td><Link className="font-semibold hover:underline" href={`/household?id=${h.id}`}>{h.name}</Link><div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>{h.id} · {h.region}</div></td>
                    <td className="text-[13px]">{h.marketingSegment}</td>
                    <td className="text-right tabular">{usdShort(h.deposits)}</td>
                    <td className="text-right tabular" style={{ color: (h.depositChange3m ?? 0) < -0.05 ? 'var(--risk)' : undefined }}>{pct(h.depositChange3m, 0)}</td>
                    <td className="text-right tabular">{usdShort(h.profit12m)}<div className="text-[11px]" style={{ color: 'var(--muted)' }}>decile {h.profitDecile}</div></td>
                    <td><Flags h={h} /></td>
                    <td className="text-[13px]">{h.bestOffer ? <><span className="chip chip-nba">{h.bestOffer}</span><div className="text-[11px] mt-0.5 tabular" style={{ color: 'var(--muted)' }}>EV {usdShort(h.expectedValue)}</div></> : '—'}</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={7} className="text-center py-10" style={{ color: 'var(--muted)' }}>No households match that search.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
