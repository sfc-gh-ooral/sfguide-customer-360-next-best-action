'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { BellOff, Download, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/Shell';
import { Card, ErrorBox, Kpi, Powered, Skeleton, SourceNote } from '@/components/ui';
import { postAction, useC360, useOp } from '@/lib/c360-data';
import { int, pct, score, usd, usdShort } from '@/lib/format';
import type { Queue, QueueRow } from '@/lib/types';

const BANKERS = ['Jordan Pike (Northeast team)', 'Alana Reyes (Southeast team)', 'Sam Okoro (Midwest team)', 'Lee Marchetti (West team)'];

export default function QueuePage() {
  const { mode, role } = useC360();
  const { data, error, loading, source, latencyMs, reload } = useOp<Queue>('queue', {}, 'queue', [], true);
  const [offer, setOffer] = useState('all');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [assignee, setAssignee] = useState(BANKERS[0]);
  const [local, setLocal] = useState<Record<string, { action: string; assignee?: string }>>({});
  const [msg, setMsg] = useState<{ text: string; tone: 'good' | 'risk' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(25);

  const rows = useMemo(() => (data?.rows ?? []).filter((r) => (offer === 'all' || r.offer === offer) && local[r.id]?.action !== 'Suppressed'), [data, offer, local]);
  const maxEv = Math.max(1, ...rows.map((r) => r.expectedValue));
  const picked = rows.filter((r) => sel.has(r.id));
  const status = (r: QueueRow) => local[r.id] ?? (r.lastAction ? { action: r.lastAction, assignee: r.assignee ?? undefined } : null);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const act = async (action: 'Assigned' | 'Suppressed' | 'Exported') => {
    if (!picked.length || !mode) return;
    setBusy(true); setMsg(null);
    try {
      if (action === 'Exported') downloadCsv(picked);
      if (mode === 'live') {
        const r = await postAction(role, action, picked.map((p) => ({ id: p.id, offerId: p.offerId })), assignee);
        setMsg({ tone: 'good', text: `${r.recorded} ${action.toLowerCase()} · saved to APP.NBA_ACTIONS in ${(r.latencyMs / 1000).toFixed(1)} s` });
        if (action !== 'Exported') reload();
      } else {
        setMsg({ tone: 'good', text: `${picked.length} ${action.toLowerCase()} · Sample mode: kept in this browser only, not saved to Snowflake` });
      }
      setLocal((l) => { const n = { ...l }; for (const p of picked) n[p.id] = { action, assignee: action === 'Assigned' ? assignee : undefined }; return n; });
      setSel(new Set());
    } catch (e) { setMsg({ tone: 'risk', text: (e as Error).message }); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader eyebrow="Next best action" title="Who to call, with what, and why" right={<SourceNote source={source} latencyMs={latencyMs} />}>
        Each household&apos;s best eligible offer, ranked by expected value. Eligibility rules and fatigue suppression run in SQL views over the model scores.
      </PageHeader>
      {error && <ErrorBox message={error} />}
      {loading && !data && <Skeleton h={480} />}
      {data && (
        <div className="space-y-5">
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
            <Kpi label="Households in queue" value={int(data.totals.households)} note="Eligible for at least one offer" />
            <Kpi label="Expected value" value={usdShort(data.totals.expectedValue)} tone="nba" note="Sum of best offers, next 2 months" />
            {data.totals.byOffer.slice(0, 2).map((o) => <Kpi key={o.offer} label={o.offer} value={int(o.households)} note={`${usdShort(o.expectedValue)} expected value`} />)}
          </div>
          <Card pad={false} title={`Top ${rows.length} actions`} sub="Select rows to assign them to a banker, suppress them, or export a call list" right={<Powered>Snowflake ML + SQL eligibility rules</Powered>}>
            <div className="px-5 pb-3 flex flex-wrap items-center gap-2">
              <select className="field" value={offer} onChange={(e) => setOffer(e.target.value)} aria-label="Filter by offer">
                <option value="all">All offers</option>
                {data.totals.byOffer.map((o) => <option key={o.offer} value={o.offer}>{o.offer}</option>)}
              </select>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <span className="text-[12.5px] tabular" style={{ color: 'var(--muted)' }}>{picked.length} selected</span>
                <select className="field" value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Assign to">
                  {BANKERS.map((b) => <option key={b}>{b}</option>)}
                </select>
                <button className="btn btn-primary" disabled={!picked.length || busy} onClick={() => act('Assigned')}><UserPlus className="w-4 h-4" aria-hidden />Assign</button>
                <button className="btn" disabled={!picked.length || busy} onClick={() => act('Suppressed')}><BellOff className="w-4 h-4" aria-hidden />Suppress</button>
                <button className="btn" disabled={!picked.length || busy} onClick={() => act('Exported')}><Download className="w-4 h-4" aria-hidden />Export list</button>
              </div>
            </div>
            {msg && <div role="status" className={`mx-5 mb-3 chip ${msg.tone === 'good' ? 'chip-good' : 'chip-risk'} !rounded-lg !py-2 !px-3`}>{msg.text}</div>}
            <ul className="md:hidden rows text-[13px]">
              {rows.slice(0, limit).map((r) => {
                const st = status(r);
                return (
                  <li key={r.id} className="grid grid-cols-[auto_1fr] gap-x-3">
                    <input type="checkbox" className="mt-0.5" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} />
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0"><span className="tabular mr-1.5" style={{ color: 'var(--muted)' }}>{r.rank}</span><Link href={`/household?id=${r.id}`} className="font-semibold hover:underline">{r.name}</Link></span>
                        <span className="tabular font-semibold shrink-0">{usd(r.expectedValue)}</span>
                      </div>
                      <div className="text-[12px] mt-0.5 tabular" style={{ color: 'var(--muted)' }}>{r.marketingSegment} · {usdShort(r.deposits)} · churn {score(r.churn)}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="chip chip-nba">{r.offer}</span>
                        <span className="text-[12px] tabular" style={{ color: 'var(--muted)' }}>propensity {pct(r.propensity, 1)} · {r.channel}</span>
                        {st && <span className="chip chip-spruce">{st.action}{st.assignee ? ` · ${st.assignee.split(' (')[0]}` : ''}</span>}
                      </div>
                      <div className="text-[12.5px] mt-1">{r.reason}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="relative overflow-x-auto hidden md:block">
              <table className="tbl min-w-[940px]">
                <thead><tr><th className="w-8"><span className="sr-only">Select</span></th><th>#</th><th>Household</th><th>Next best offer</th><th>Reason</th><th>Channel</th><th className="text-right">Expected value</th><th>Status</th></tr></thead>
                <tbody>
                  {rows.slice(0, limit).map((r) => {
                    const st = status(r);
                    return (
                      <tr key={r.id}>
                        <td><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} /></td>
                        <td className="tabular" style={{ color: 'var(--muted)' }}>{r.rank}</td>
                        <td><Link href={`/household?id=${r.id}`} className="font-semibold hover:underline">{r.name}</Link>
                          <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>{r.marketingSegment} · {usdShort(r.deposits)} · churn {score(r.churn)}</div></td>
                        <td><span className="chip chip-nba">{r.offer}</span><div className="text-[11.5px] mt-0.5 tabular" style={{ color: 'var(--muted)' }}>propensity {pct(r.propensity, 1)}</div></td>
                        <td className="text-[12.5px] max-w-[280px]">{r.reason}</td>
                        <td className="text-[12.5px] whitespace-nowrap">{r.channel}</td>
                        <td className="text-right"><div className="tabular font-semibold">{usd(r.expectedValue)}</div><div className="ev-bar mt-1 ml-auto w-24"><span style={{ width: `${(r.expectedValue / maxEv) * 100}%` }} /></div></td>
                        <td className="text-[12px]">{st ? <span className="chip chip-spruce">{st.action}{st.assignee ? ` · ${st.assignee.split(' (')[0]}` : ''}</span> : <span style={{ color: 'var(--muted)' }}>New</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rows.length > limit && <div className="p-4 text-center"><button className="btn" onClick={() => setLimit((l) => l + 25)}>Show 25 more of {rows.length}</button></div>}
          </Card>
        </div>
      )}
    </>
  );
}

function downloadCsv(rows: QueueRow[]) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [['rank', 'household_id', 'household', 'segment', 'offer', 'channel', 'expected_value', 'reason'].join(',')]
    .concat(rows.map((r) => [r.rank, r.id, r.name, r.marketingSegment, r.offer, r.channel, r.expectedValue.toFixed(2), r.reason].map(esc).join(',')));
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'next-best-action-list.csv' });
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
