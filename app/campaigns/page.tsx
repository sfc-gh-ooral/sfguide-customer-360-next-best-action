'use client';

import { useState } from 'react';
import { Home, MailX, Send } from 'lucide-react';
import { PageHeader } from '@/components/Shell';
import { AiLabel, Card, ErrorBox, Markdown, Powered, Skeleton, SourceNote, Steps } from '@/components/ui';
import { runAi, useC360, useOp } from '@/lib/c360-data';
import { int, pct, usdShort } from '@/lib/format';
import type { AiResult, Campaigns } from '@/lib/types';

const QUESTIONS = [
  'Which households with falling balances should get a CD offer?',
  'Which segment has the lowest response rate to the premium card email?',
  'How many households show a home-purchase life event and no mortgage campaign touch?',
];

export default function CampaignsPage() {
  const { data, error, loading, source, latencyMs } = useOp<Campaigns>('campaigns', {}, 'campaigns');
  return (
    <>
      <PageHeader eyebrow="Campaign insight" title="What's working, and who's tired of hearing from us" right={<SourceNote source={source} latencyMs={latencyMs} />}>
        Response and fatigue by segment and offer from twelve months of campaign touches, plus a Cortex Agent for follow-up questions.
      </PageHeader>
      {error && <ErrorBox message={error} />}
      {loading && <Skeleton h={420} />}
      {data && <Body d={data} />}
    </>
  );
}

function Body({ d }: { d: Campaigns }) {
  const offers = [...new Set(d.matrix.map((m) => m.offer))];
  const segments = [...new Set(d.matrix.map((m) => m.segment))];
  const cell = (s: string, o: string) => d.matrix.find((m) => m.segment === s && m.offer === o);
  const worst = d.fatigue[0];
  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        {worst && (
          <div className="card p-4 flex gap-3 fade-in">
            <span className="chip chip-sky !p-2 h-fit"><MailX className="w-4 h-4" aria-hidden /></span>
            <div className="min-w-0">
              <div className="eyebrow">Offer fatigue</div>
              <div className="font-semibold mt-0.5">&ldquo;{worst.segment}&rdquo; got the {worst.offer.toLowerCase()} {worst.touchesPerHousehold.toFixed(1)} times per household</div>
              <p className="text-[13px] mt-1" style={{ color: 'var(--muted)' }}>{int(worst.touches)} touches to {int(worst.households)} households, {int(worst.accepted)} accepted. The fatigue rule now suppresses the offer for {int(worst.suppressedNow)} of them, so the queue picks their next-best offer instead.</p>
            </div>
          </div>
        )}
        <div className="card p-4 flex gap-3 fade-in">
          <span className="chip chip-nba !p-2 h-fit"><Home className="w-4 h-4" aria-hidden /></span>
          <div className="min-w-0">
            <div className="eyebrow">Untargeted life event</div>
            <div className="font-semibold mt-0.5">{int(d.lifeEvent.households)} households show a new payroll deposit and home-purchase spend</div>
            <p className="text-[13px] mt-1" style={{ color: 'var(--muted)' }}>{d.lifeEvent.mortgageCampaigns === 0 ? 'No campaign this year offered a mortgage' : `${d.lifeEvent.mortgageCampaigns} mortgage campaigns`} ({int(d.lifeEvent.mortgageTouches)} touches to these households). {int(d.lifeEvent.inQueue)} are now in the queue for a mortgage pre-approval, worth {usdShort(d.lifeEvent.expectedValue)} in expected value.</p>
          </div>
        </div>
      </div>

      <Card title="Response by segment and offer" sub="Click or accept rate per touch · darker is better · a slash marks a fatigued cell (3+ touches per household)" pad={false}>
        <ul className="md:hidden rows text-[13px] mt-1">
          {segments.map((s) => (
            <li key={s}>
              <div className="font-semibold mb-1">{s}</div>
              <ul className="space-y-0.5">
                {offers.map((o) => {
                  const c = cell(s, o);
                  if (!c) return null;
                  return (
                    <li key={o} className="flex justify-between gap-3 tabular">
                      <span className="min-w-0" style={{ color: 'var(--muted)' }}>{o}</span>
                      <span className="shrink-0"><b>{pct(c.responseRate, 1)}</b> · {c.touchesPerHousehold.toFixed(1)}×{c.touchesPerHousehold >= 3 && <span style={{ color: 'var(--risk)' }}> · fatigued</span>}</span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
        <div className="relative overflow-x-auto px-5 pb-5 hidden md:block">
          <table className="tbl min-w-[720px]">
            <thead><tr><th>Segment</th>{offers.map((o) => <th key={o} className="text-center">{o}</th>)}</tr></thead>
            <tbody>
              {segments.map((s) => (
                <tr key={s}><td className="whitespace-nowrap text-[13px]">{s}</td>
                  {offers.map((o) => {
                    const c = cell(s, o);
                    if (!c) return <td key={o} className="text-center" style={{ color: 'var(--muted)' }}>·</td>;
                    // Shading caps at 45% so ink text stays at AA contrast on the darkest cell in both themes.
                    const a = Math.min(1, c.responseRate / 0.25);
                    const fat = c.touchesPerHousehold >= 3;
                    return (
                      <td key={o} className="text-center tabular text-[13px]" title={`${int(c.touches)} touches · ${int(c.households)} households · ${pct(c.acceptRate)} accepted`}
                        style={{ background: `color-mix(in srgb, var(--spruce) ${Math.round(a * 45)}%, transparent)`,
                          backgroundImage: fat ? 'repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in srgb, var(--risk) 22%, transparent) 6px 8px)' : undefined }}>
                        {pct(c.responseRate, 1)}<div className="text-[11px]">{c.touchesPerHousehold.toFixed(1)}×</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.15fr]">
        <Card title="Campaigns" sub="Last 12 months" pad={false}>
          <ul className="md:hidden rows text-[13px] mt-1">
            {d.campaigns.map((c) => (
              <li key={c.id}>
                <div className="flex items-baseline justify-between gap-3"><span className="font-semibold min-w-0">{c.name}</span><span className="text-[12px] shrink-0" style={{ color: 'var(--muted)' }}>{c.channel}</span></div>
                <div className="tabular mt-0.5" style={{ color: 'var(--muted)' }}>{int(c.touches)} touches · {pct(c.openRate, 0)} opened · {pct(c.responseRate, 1)} responded · <span style={{ color: 'var(--ink)' }}>{pct(c.acceptRate, 1)} accepted</span></div>
              </li>
            ))}
          </ul>
          <div className="relative overflow-x-auto px-5 pb-5 hidden md:block">
            <table className="tbl"><thead><tr><th>Campaign</th><th className="text-right">Touches</th><th className="text-right">Opened</th><th className="text-right">Responded</th><th className="text-right">Accepted</th></tr></thead>
              <tbody>{d.campaigns.map((c) => (
                <tr key={c.id}><td className="text-[13px]"><div className="font-semibold">{c.name}</div><div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>{c.channel}</div></td>
                  <td className="text-right tabular">{int(c.touches)}</td><td className="text-right tabular">{pct(c.openRate, 0)}</td>
                  <td className="text-right tabular">{pct(c.responseRate, 1)}</td><td className="text-right tabular">{pct(c.acceptRate, 1)}</td></tr>))}
              </tbody>
            </table>
          </div>
        </Card>
        <Ask />
      </div>
    </div>
  );
}

function Ask() {
  const { mode, role } = useC360();
  const [q, setQ] = useState(QUESTIONS[0]);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<AiResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ask = async (question: string) => {
    if (!mode || !question.trim()) return;
    setQ(question); setBusy(true); setErr(null); setRes(null);
    const idx = QUESTIONS.indexOf(question);
    try {
      if (mode === 'sample' && idx < 0) throw new Error('Sample mode replays answers for the three suggested questions. Switch to Live mode to ask your own.');
      setRes(await runAi(mode, 'agent', { role, question }, `agent-${idx + 1}`));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Card title="Ask about campaigns" sub="C360_AGENT answers with Cortex Analyst over the C360_SV semantic view, under your role" right={<Powered>Cortex Agents · Semantic View</Powered>}>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {QUESTIONS.map((x) => <button key={x} className="chip hover:border-[var(--spruce)] text-left" onClick={() => ask(x)} disabled={busy}>{x}</button>)}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input className="field flex-1" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Question" maxLength={500} />
        <button className="btn btn-primary" disabled={busy} aria-label="Ask"><Send className="w-4 h-4" aria-hidden /></button>
      </form>
      <div className="mt-3">
        {busy && <Steps expectedMs={mode === 'live' ? 16000 : 6000} steps={['Planning with the Cortex Agent', 'Generating SQL with Cortex Analyst over C360_SV', 'Running the query on C360_WH', 'Writing the answer']} />}
        {err && <ErrorBox message={err} />}
        {res && (
          <div className="fade-in">
            <AiLabel source={res.source} latencyMs={res.latencyMs} />
            <div className="mt-2"><Markdown text={res.text} /></div>
            {res.table && res.table.rows.length > 0 && (
              <div className="relative overflow-x-auto mt-2 well">
                <table className="tbl text-[12.5px]"><thead><tr>{res.table.columns.map((c) => <th key={c}>{c.replace(/_/g, ' ')}</th>)}</tr></thead>
                  <tbody>{res.table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className="tabular">{fmtCell(v)}</td>)}</tr>)}</tbody></table>
              </div>
            )}
            {res.sql && <details className="mt-2 text-[12px]"><summary className="cursor-pointer" style={{ color: 'var(--muted)' }}>SQL from Cortex Analyst</summary><pre className="well p-3 mt-1 overflow-x-auto whitespace-pre">{res.sql}</pre></details>}
          </div>
        )}
      </div>
    </Card>
  );
}

function fmtCell(v: string | number | null) {
  if (v === null) return '—';
  const n = Number(v);
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(n)) return Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return String(v);
}
