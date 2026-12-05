'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ArrowLeft, Check, RefreshCw, Sparkles, X } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHeader } from '@/components/Shell';
import { AiLabel, Bar, Card, ErrorBox, legendText, Markdown, Powered, Skeleton, SourceNote, Steps } from '@/components/ui';
import { Flags } from '@/components/Flags';
import { runAi, runRescore, sampleJson, useC360, useOp } from '@/lib/c360-data';
import { dateLabel, featureLabel, featureValue, monthLabel, pct, PRODUCT_LABEL, score, usd, usdShort } from '@/lib/format';
import type { AiResult, HouseholdDetail, Rescore } from '@/lib/types';

const tip = { contentStyle: { background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 10, fontSize: 12.5, color: 'var(--ink)' } };
const KIND_TONE: Record<string, string> = { Transaction: 'chip-sky', 'Service note': 'chip-spruce', Campaign: 'chip', 'Account opened': 'chip-good', 'Account closed': 'chip-risk' };
const PROPS = ['CD', 'SAVINGS', 'CARD', 'AUTO', 'MORTGAGE'] as const;

export default function HouseholdPage() {
  return <Suspense fallback={<Skeleton h={480} />}><Household /></Suspense>;
}

function Household() {
  const id = useSearchParams().get('id') ?? 'H00417';
  const valid = /^H\d{5}$/.test(id);
  const { role } = useC360();
  const { data, error, loading, source, latencyMs } = useOp<HouseholdDetail>('household', { id }, `household-${id}-{role}`, [id, role]);
  if (!valid) return <ErrorBox message="Unknown household ID." />;
  return (
    <>
      <Link href="/households" className="inline-flex items-center gap-1.5 text-[13px] mb-3" style={{ color: 'var(--muted)' }}><ArrowLeft className="w-4 h-4" aria-hidden />All households</Link>
      {error && <ErrorBox message={error} />}
      {loading && <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]"><Skeleton h={360} /><Skeleton h={360} /></div>}
      {data && !loading && <Dossier d={data} source={source} latencyMs={latencyMs} />}
    </>
  );
}

function Dossier({ d, source, latencyMs }: { d: HouseholdDetail; source?: 'sample' | 'live'; latencyMs?: number }) {
  const h = d.household;
  const hist = d.history.map((m) => ({ label: monthLabel(m.month), Checking: m.CHECKING, Savings: m.SAVINGS, CD: m.CD }));
  return (
    <>
      <PageHeader eyebrow={`${h.id} · ${h.marketingSegment} · ${h.region} · ${h.tenureYears} years with the bank`} title={h.name} right={<SourceNote source={source} latencyMs={latencyMs} />}>
        <span className="inline-flex flex-wrap gap-1.5 items-center">
          <span className={`chip ${h.status === 'Active' ? 'chip-good' : 'chip-risk'}`}>{h.status}</span><Flags h={h} />
        </span>
      </PageHeader>
      <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <div className="space-y-5 min-w-0">
          <Card title="Relationships" sub="Every customer and account in the household, with 12-month profit" right={<Powered>Dynamic Data Masking</Powered>}>
            <div className="grid gap-3 sm:grid-cols-3 mb-4">
              <Stat label="Deposits" value={usdShort(h.deposits)} sub={h.depositChange3m !== null ? `${pct(h.depositChange3m, 0)} in 3 months` : undefined} risk={(h.depositChange3m ?? 0) < -0.05} />
              <Stat label="Loans" value={usdShort(h.loans)} />
              <Stat label="Household profit, 12 mo" value={usdShort(h.profit12m)} sub={`Profit decile ${h.profitDecile} of 10`} />
            </div>
            <div className="space-y-3">
              {d.customers.map((c) => (
                <div key={c.id} className="well p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="font-semibold">{c.firstName} {c.lastName} {c.primary && <span className="chip ml-1">Primary</span>}</div>
                    <div className="text-[13px] tabular">Profit, 12 mo: <span className="font-semibold" style={{ color: c.profit12m < 0 ? 'var(--risk)' : undefined }}>{usd(c.profit12m)}</span></div>
                  </div>
                  <div className="text-[12.5px] mt-1 flex flex-wrap gap-x-4 gap-y-0.5" style={{ color: 'var(--muted)' }}>
                    <span>Born {c.dob}</span><span>{c.email}</span><span>{c.phone}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {d.accounts.filter((a) => a.customerId === c.id).map((a) => (
                      <span key={a.id} className={`chip ${a.closed ? 'chip-risk' : ''}`} title={`${a.id} · opened ${a.opened}`}>
                        {PRODUCT_LABEL[a.product]} · {a.closed ? `closed ${a.closed}` : usdShort(a.balance)}</span>
                    ))}
                    {d.accounts.filter((a) => a.customerId === c.id).length === 0 && <span className="text-[12px]" style={{ color: 'var(--muted)' }}>No accounts in their name</span>}
                  </div>
                </div>
              ))}
            </div>
            {h.hiddenValue && (
              <p className="mt-3 text-[13px] chip-spruce rounded-lg p-3">Looked at one account at a time, a member of this household loses money for the bank. The household as a whole is in the top profit decile, so pricing or fee decisions should be made at household level.</p>
            )}
          </Card>
          <Card title="Balance history" sub="Month-end deposit balances by product, from the HOUSEHOLD_MONTHLY Dynamic Table" right={<Powered>Dynamic Tables</Powered>}>
            <div className="h-[220px]">
              <ResponsiveContainer>
                <AreaChart data={hist} margin={{ left: -6, right: 8 }}>
                  <CartesianGrid stroke="var(--line)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted)' }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} tickLine={false} axisLine={false} tickFormatter={(v) => usdShort(v)} width={54} />
                  <Tooltip {...tip} formatter={(v) => usd(Number(v))} />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                  <Area dataKey="Checking" stackId="1" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.85} />
                  <Area dataKey="Savings" stackId="1" stroke="var(--chart-2)" fill="var(--chart-2)" fillOpacity={0.8} />
                  <Area dataKey="CD" stackId="1" stroke="var(--chart-3)" fill="var(--chart-3)" fillOpacity={0.9} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card title="Recent events" sub="Signal transactions, service notes classified by AI_CLASSIFY at setup (Re-score now classifies the latest notes again), campaign touches and account changes" right={<Powered>Cortex AI_CLASSIFY</Powered>}>
            <ol className="space-y-2.5">
              {d.events.slice(0, 14).map((e, i) => (
                <li key={i} className="grid grid-cols-[88px_1fr] gap-3 text-[13px]">
                  <span className="tabular" style={{ color: 'var(--muted)' }}>{dateLabel(e.date)}</span>
                  <span className="min-w-0">
                    <span className={`chip ${KIND_TONE[e.kind] ?? ''} mr-1.5`}>{e.kind}</span><span className="font-semibold">{e.title}</span>
                    {e.amount !== null && <span className="tabular"> · {usd(e.amount)}</span>}
                    <span className="block mt-0.5" style={{ color: 'var(--muted)', overflowWrap: 'anywhere' }}>{e.detail}</span>
                  </span>
                </li>
              ))}
              {d.events.length === 0 && <li className="text-[13px]" style={{ color: 'var(--muted)' }}>No signal events in the last 12 months.</li>}
            </ol>
          </Card>
        </div>
        <div className="space-y-5 min-w-0">
          <Scores d={d} />
          <Summary d={d} />
          <Offers d={d} />
        </div>
      </div>
    </>
  );
}

function Stat({ label, value, sub, risk }: { label: string; value: string; sub?: string; risk?: boolean }) {
  return (
    <div className="well p-3">
      <div className="eyebrow">{label}</div>
      <div className="font-display text-[22px] font-semibold tabular mt-0.5">{value}</div>
      {sub && <div className="text-[12px] mt-0.5" style={{ color: risk ? 'var(--risk)' : 'var(--muted)' }}>{sub}</div>}
    </div>
  );
}

function Scores({ d }: { d: HouseholdDetail }) {
  const { mode, role } = useC360();
  const h = d.household;
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Rescore | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const churn = res?.churn ?? h.churn;
  const props = res?.propensity ?? h.propensity;
  const drivers = res?.drivers ?? h.drivers;
  const maxP = Math.max(0.05, ...PROPS.map((p) => props[p] ?? 0));
  const rescore = async () => {
    if (!mode) return;
    setBusy(true); setErr(null);
    try {
      setRes(await runRescore(mode, role, h.id, async () => {
        // Recorded live re-scores for the story households; other households replay their batch results.
        const rec = await sampleJson<Omit<Rescore, 'source'>>(`rescore-${h.id}`).catch(() => null);
        if (rec) return rec;
        const t = await sampleJson<{ latencyMs: number }>('rescore-timing');
        const notes = d.events.filter((e) => e.kind === 'Service note').slice(0, 3)
          .map((e) => ({ date: e.date, note: e.detail.replace(/^[^:]+: /, ''), stored: e.title, live: e.title }));
        return { churn: h.churn ?? 0, propensity: h.propensity as Record<string, number>, drivers: h.drivers, notes, latencyMs: t.latencyMs };
      }));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (churn === null) return <Card title="Scores"><p className="text-[13px]" style={{ color: 'var(--muted)' }}>This household has closed its deposit accounts, so it isn&apos;t scored.</p></Card>;
  const tone = churn >= 0.5 ? 'var(--risk)' : churn >= 0.2 ? 'var(--apricot-ink)' : 'var(--good)';
  return (
    <Card title="Churn and propensity" sub="XGBoost models from the Model Registry, on Feature Store features as of Nov 30" right={<Powered>Snowflake ML</Powered>}>
      <div className="flex items-center gap-4">
        <div className="relative w-[92px] h-[92px] shrink-0" aria-label={`Churn score ${score(churn)}`}>
          <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90" aria-hidden>
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--well)" strokeWidth="4" />
            <circle cx="18" cy="18" r="15.5" fill="none" stroke={tone} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${Math.max(1.5, churn * 97.4)} 97.4`} />
          </svg>
          <div className="absolute inset-0 grid place-items-center text-center">
            <div><div className="font-display text-[22px] font-semibold tabular leading-none" style={{ color: tone }}>{score(churn)}</div><div className="text-[11px] uppercase tracking-wider mt-0.5" style={{ color: 'var(--muted)' }}>churn</div></div>
          </div>
        </div>
        <div className="text-[13px] min-w-0">
          <div className="font-semibold mb-1">Top drivers <span className="font-normal" style={{ color: 'var(--muted)' }}>(SHAP, CHURN_MODEL!EXPLAIN · Preview{res ? ', just now' : ', batch run'})</span></div>
          <ul className="space-y-1">
            {drivers.length === 0 && <li style={{ color: 'var(--muted)' }}>No feature pushes the score up.</li>}
            {drivers.map((x) => <li key={x.feature} className="flex justify-between gap-3"><span className="min-w-0">{featureLabel(x.feature)}</span><span className="tabular font-semibold shrink-0">{featureValue(x.feature, x.value)}</span></li>)}
          </ul>
        </div>
      </div>
      <div className="mt-4">
        <div className="eyebrow mb-2">Propensity to open in the next 2 months</div>
        <ul className="space-y-2">
          {PROPS.map((p) => (
            <li key={p} className="grid grid-cols-[92px_1fr_52px] items-center gap-2 text-[13px]">
              <span>{PRODUCT_LABEL[p]}</span><Bar value={props[p] ?? 0} max={maxP} color="var(--sky)" /><span className="tabular text-right">{pct(props[p], 1)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button className="btn" onClick={rescore} disabled={busy}><RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} aria-hidden />Re-score now</button>
        {res && (res.source === 'sample' ? <span className="chip chip-nba">Sample run · replays results captured from Live</span>
          : <span className="chip chip-good">Live · {(res.latencyMs / 1000).toFixed(1)} s · scores match the batch run{Math.abs(res.churn - (h.churn ?? 0)) > 0.001 ? ' (changed)' : ''}</span>)}
      </div>
      {res && res.notes.length > 0 && (
        <div className="mt-4">
          <div className="eyebrow mb-2">Latest service notes, classified again by AI_CLASSIFY</div>
          <ul className="space-y-2">
            {res.notes.map((x, i) => (
              <li key={i} className="text-[13px]">
                <div><span className="tabular" style={{ color: 'var(--muted)' }}>{x.date}</span> · <span className="font-semibold">{x.live}</span>
                  {x.live === x.stored ? <span style={{ color: 'var(--muted)' }}> (matches setup)</span> : <span style={{ color: 'var(--apricot-ink)' }}> (setup said {x.stored})</span>}</div>
                <div className="line-clamp-2" style={{ color: 'var(--muted)' }}>{x.note}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {busy && <div className="mt-3"><Steps expectedMs={mode === 'live' ? 60000 : 6000} steps={['Reading the household row from the HOUSEHOLD_SIGNALS feature view', 'Running CHURN_MODEL!PREDICT_PROBA and CHURN_MODEL!EXPLAIN on the warehouse', 'Running PROPENSITY_MODEL!PREDICT_PROBA for five products', 'Classifying the latest service notes with AI_CLASSIFY']} /></div>}
      {err && <div className="mt-3"><ErrorBox message={err} /></div>}
    </Card>
  );
}

function Summary({ d }: { d: HouseholdDetail }) {
  const { mode, role } = useC360();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<AiResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [featured, setFeatured] = useState<string[] | null>(null);
  useEffect(() => {
    if (mode !== 'sample') return;
    sampleJson<{ ids: string[] }>('featured').then((f) => setFeatured(f.ids)).catch(() => setFeatured([]));
  }, [mode]);
  const go = async () => {
    if (!mode) return;
    setBusy(true); setErr(null); setRes(null);
    try { setRes(await runAi(mode, 'ai', { role, id: d.household.id }, `ai-${d.household.id}-${role}`)); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Card title="Relationship summary" sub="Written by AI_COMPLETE from this household's data, as the current role sees it" right={<Powered>Cortex AI_COMPLETE</Powered>}>
      {!res && !busy && (mode === 'sample' && featured && !featured.includes(d.household.id)
        ? <p className="text-[13px]" style={{ color: 'var(--muted)' }}>Sample summaries are bundled for {featured.length} featured households: the planted stories, the spotlights and the top of the queue. <Link className="underline" href="/household?id=H00417">Open the Whitfield household</Link>, or switch to Live mode to write one for this household.</p>
        : <button className="btn btn-primary" onClick={go}><Sparkles className="w-4 h-4" aria-hidden />Write summary</button>)}
      {busy && <Steps expectedMs={mode === 'live' ? 9000 : 6000} steps={['Reading the household under the current role (masking applies)', 'Building the fact pack: balances, scores, events, offers', 'Generating the summary with AI_COMPLETE']} />}
      {err && <ErrorBox message={err} />}
      {res && (
        <div className="fade-in">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1"><AiLabel source={res.source} latencyMs={res.latencyMs} /><button className="btn !py-1 !px-3 text-[12.5px]" onClick={go}>Regenerate</button></div>
          <Markdown text={res.text} />
        </div>
      )}
    </Card>
  );
}

function Offers({ d }: { d: HouseholdDetail }) {
  const ok = (b: boolean, label: string) => <span className={`chip ${b ? 'chip-good' : 'chip-risk'}`}>{b ? <Check className="w-3 h-3" aria-hidden /> : <X className="w-3 h-3" aria-hidden />}{label}</span>;
  return (
    <Card title="Offers and eligibility" sub="Expected value = propensity × annual offer value; retention uses churn × 35% save rate × 12-month profit">
      <ul className="space-y-3">
        {d.offers.map((o, i) => (
          <li key={o.offerId} className={`rounded-xl p-3 border ${i === 0 && o.eligible ? 'chip-nba !rounded-xl' : ''}`} style={{ borderColor: 'var(--line)' }}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">{i === 0 && o.eligible && <span className="eyebrow mr-1.5" style={{ color: 'var(--apricot-ink)' }}>Next best action</span>}{o.name}</span>
              <span className="tabular text-[13px]">EV <b>{usd(o.expectedValue, 2)}</b> · {pct(o.propensity, 1)}</span>
            </div>
            <div className="text-[12.5px] mt-1" style={{ color: 'var(--muted)' }}>{o.reason} · {o.channel}</div>
            <div className="flex flex-wrap gap-1 mt-2">
              {ok(o.checks.segment, 'Segment')}{ok(o.checks.deposits, 'Min. deposits')}{ok(o.checks.notHeld, 'Not held')}
              {ok(o.checks.notFatigued, o.checks.notFatigued ? 'Not fatigued' : `Fatigued · ${o.touches6m} unanswered`)}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
