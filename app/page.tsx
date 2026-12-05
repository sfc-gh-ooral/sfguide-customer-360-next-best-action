'use client';

import Link from 'next/link';
import { ArrowRight, Gem, Home, MailX, TrendingDown } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHeader } from '@/components/Shell';
import { Card, ErrorBox, Kpi, legendText, Powered, Skeleton, SourceNote } from '@/components/ui';
import { useOp } from '@/lib/c360-data';
import { int, monthLabel, pct, PRODUCT_LABEL, usdShort } from '@/lib/format';
import type { Portfolio } from '@/lib/types';

const SPOT = {
  falling: { icon: TrendingDown, tone: 'chip-risk', label: 'Attrition signal', href: (id?: string) => `/household?id=${id}` },
  hidden: { icon: Gem, tone: 'chip-spruce', label: 'Hidden value', href: (id?: string) => `/household?id=${id}` },
  fatigue: { icon: MailX, tone: 'chip-sky', label: 'Offer fatigue', href: () => '/campaigns' },
  lifeevent: { icon: Home, tone: 'chip-nba', label: 'Untargeted life event', href: (id?: string) => `/household?id=${id}` },
} as const;

const tip = { contentStyle: { background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 10, fontSize: 12.5, color: 'var(--ink)' } };

export default function PortfolioPage() {
  const { data, error, loading, source, latencyMs } = useOp<Portfolio>('portfolio', {}, 'portfolio');
  return (
    <>
      <PageHeader eyebrow="Portfolio · as of Nov 30, 2026" title="Every household, every relationship" right={<SourceNote source={source} latencyMs={latencyMs} />}>
        Deposits, cards, loans and digital activity rolled up to the household by Dynamic Tables, with churn scores from the Model Registry.
      </PageHeader>
      {error && <ErrorBox message={error} />}
      {loading && !data && <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={104} />)}<Skeleton h={300} className="col-span-2 lg:col-span-4" /></div>}
      {data && <Body d={data} />}
    </>
  );
}

function Body({ d }: { d: Portfolio }) {
  const k = d.kpis;
  const depChange = k.deposits / Math.max(1, k.depositsYearAgo) - 1;
  const trend = d.trend.map((t) => ({ ...t, label: monthLabel(t.month), CHECKING: t.CHECKING / 1e6, SAVINGS: t.SAVINGS / 1e6, CD: t.CD / 1e6 }));
  const maxRate = Math.max(...d.attritionBySegment.map((s) => s.rate));
  return (
    <div className="space-y-5">
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <Kpi label="Active households" value={int(k.households)} note={`${int(k.customers)} customers · ${k.avgProducts.toFixed(1)} products each`} />
        <Kpi label="Deposits" value={usdShort(k.deposits)} trend={depChange} note={`${depChange >= 0 ? '+' : ''}${pct(depChange)} since Dec 2025`} />
        <Kpi label="Attrition, 12 months" value={pct(k.attritionRate)} tone="risk" note={`${int(k.attrited)} households closed their deposits`} />
        <Kpi label="At risk now" value={int(k.atRisk)} tone="nba" note={`${usdShort(k.atRiskDeposits)} deposits · churn score ≥ 0.5`} />
      </div>

      <section aria-label="Stories to act on" className="grid gap-3 md:grid-cols-2">
        {d.spotlights.map((s) => {
          const m = SPOT[s.kind];
          const Icon = m.icon;
          return (
            <Link key={s.kind} href={m.href(s.householdId)} className="card p-4 flex gap-3 items-start group fade-in hover:border-[var(--spruce)]">
              <span className={`chip ${m.tone} !p-2 shrink-0`}><Icon className="w-4 h-4" aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="eyebrow block">{m.label}</span>
                <span className="block font-semibold mt-0.5">{s.title}</span>
                <span className="block text-[13px] mt-0.5" style={{ color: 'var(--muted)' }}>{s.detail}</span>
              </span>
              <ArrowRight className="w-4 h-4 mt-1 shrink-0 opacity-50 group-hover:opacity-100" aria-hidden />
            </Link>
          );
        })}
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <Card title="Deposit balances by product" sub="Month-end, all households ($M), from the HOUSEHOLD_MONTHLY Dynamic Table" right={<Powered>Dynamic Tables</Powered>}>
          <div className="h-[260px]">
            <ResponsiveContainer>
              <AreaChart data={trend} margin={{ left: -8, right: 8, top: 4 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11.5, fill: 'var(--muted)' }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11.5, fill: 'var(--muted)' }} tickLine={false} axisLine={false} tickFormatter={(v) => `$${v}`} />
                <Tooltip {...tip} formatter={(v) => `$${Number(v).toFixed(1)}M`} />
                <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                <Area dataKey="CHECKING" name="Checking" stackId="1" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.85} />
                <Area dataKey="SAVINGS" name="Savings" stackId="1" stroke="var(--chart-2)" fill="var(--chart-2)" fillOpacity={0.8} />
                <Area dataKey="CD" name="CD" stackId="1" stroke="var(--chart-3)" fill="var(--chart-3)" fillOpacity={0.9} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Product penetration" sub="Share of active households holding each product">
          <ul className="space-y-3">
            {d.penetration.map((p) => (
              <li key={p.product}>
                <div className="flex justify-between text-[13px] mb-1"><span>{PRODUCT_LABEL[p.product]}</span><span className="tabular font-semibold">{pct(p.share, 0)}</span></div>
                <div className="h-2 rounded-full" style={{ background: 'var(--well)' }}><div className="h-2 rounded-full" style={{ width: `${p.share * 100}%`, background: 'var(--spruce)' }} /></div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Attrition by segment" sub="Households that closed deposits in the last 12 months, and active households the churn model scores at 0.5 or more" right={<Powered>Snowflake ML · Model Registry</Powered>}>
        <div className="grid gap-5 md:grid-cols-[1fr_1.1fr] items-center">
          <div className="h-[220px]">
            <ResponsiveContainer>
              <BarChart data={d.attritionBySegment.map((s) => ({ ...s, ratePct: s.rate * 100 }))} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid stroke="var(--line)" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11.5, fill: 'var(--muted)' }} tickFormatter={(v) => `${v}%`} domain={[0, Math.ceil(maxRate * 100 + 1)]} />
                <YAxis type="category" dataKey="segment" width={128} tick={{ fontSize: 12, fill: 'var(--ink)' }} tickLine={false} axisLine={false} />
                <Tooltip {...tip} formatter={(v) => `${Number(v).toFixed(1)}%`} />
                <Bar dataKey="ratePct" name="Attrition rate" fill="var(--risk)" radius={[0, 6, 6, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ul className="md:hidden -mx-5 rows text-[13px]">
            {d.attritionBySegment.map((s) => (
              <li key={s.segment}>
                <div className="font-semibold">{s.segment}</div>
                <div className="tabular mt-0.5" style={{ color: 'var(--muted)' }}>{int(s.households)} households · {int(s.attrited)} attrited ({pct(s.rate)}) · {int(s.atRisk)} at risk now</div>
              </li>
            ))}
          </ul>
          <div className="relative overflow-x-auto hidden md:block">
            <table className="tbl">
              <thead><tr><th>Segment</th><th className="text-right">Households</th><th className="text-right">Attrited</th><th className="text-right">At risk now</th></tr></thead>
              <tbody>
                {d.attritionBySegment.map((s) => (
                  <tr key={s.segment}><td>{s.segment}</td><td className="text-right tabular">{int(s.households)}</td>
                    <td className="text-right tabular">{int(s.attrited)} <span style={{ color: 'var(--muted)' }}>({pct(s.rate)})</span></td>
                    <td className="text-right tabular">{int(s.atRisk)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Card>
    </div>
  );
}
