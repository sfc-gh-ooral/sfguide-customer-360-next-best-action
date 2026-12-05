'use client';

import { AlertTriangle, Check, Loader2, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { Mode } from '@/lib/mode';

export function Card({ title, sub, right, children, className = '', pad = true }: { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`card fade-in ${className}`}>
      {(title || right) && (
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
          <div className="min-w-0">
            {title && <h2 className="font-display text-[17px] font-semibold leading-snug">{title}</h2>}
            {sub && <p className="text-[12.5px] mt-0.5" style={{ color: 'var(--muted)' }}>{sub}</p>}
          </div>
          {right}
        </div>
      )}
      <div className={pad ? 'p-5' : 'pt-3'}>{children}</div>
    </section>
  );
}

export function Kpi({ label, value, note, trend, tone }: { label: string; value: string; note?: string; trend?: number | null; tone?: 'risk' | 'nba' }) {
  const color = tone === 'risk' ? 'var(--risk)' : tone === 'nba' ? 'var(--apricot-ink)' : 'var(--ink)';
  return (
    <div className="card p-4 fade-in">
      <div className="eyebrow">{label}</div>
      <div className="font-display text-[28px] font-semibold tabular mt-1 leading-none" style={{ color }}>{value}</div>
      {(note || trend !== undefined) && (
        <div className="mt-2 flex items-center gap-1.5 text-[12.5px]" style={{ color: 'var(--muted)' }}>
          {trend !== undefined && trend !== null && (trend < 0
            ? <TrendingDown className="w-3.5 h-3.5" style={{ color: 'var(--risk)' }} aria-hidden />
            : <TrendingUp className="w-3.5 h-3.5" style={{ color: 'var(--good)' }} aria-hidden />)}
          {note}
        </div>
      )}
    </div>
  );
}

// "Powered by" badge naming the Snowflake capability behind a component.
export function Powered({ children }: { children: ReactNode }) {
  return <span className="chip chip-sky text-[11px]"><Sparkles className="w-3 h-3" aria-hidden />{children}</span>;
}

// Recharts colors legend labels with the series color; pale series fail contrast, so labels use ink.
export const legendText = (value: string) => <span style={{ color: 'var(--ink)' }}>{value}</span>;

export function Skeleton({ h = 120, className = '' }: { h?: number; className?: string }) {
  return <div className={`skeleton ${className}`} style={{ height: h }} aria-hidden />;
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div role="alert" className="card p-4 flex gap-3 items-start" style={{ borderColor: 'var(--risk)' }}>
      <AlertTriangle className="w-5 h-5 shrink-0" style={{ color: 'var(--risk)' }} aria-hidden />
      <div className="text-[13.5px]"><div className="font-semibold mb-0.5">Live query failed</div><div style={{ color: 'var(--muted)' }}>{message}</div></div>
    </div>
  );
}

export function SourceNote({ source, latencyMs }: { source?: Mode; latencyMs?: number }) {
  if (!source) return null;
  return (
    <span className="text-[11.5px] tabular" style={{ color: 'var(--muted)' }}>
      {source === 'live' ? `Live from Snowflake · ${((latencyMs ?? 0) / 1000).toFixed(1)} s` : 'Sample data (captured from a Live run)'}
    </span>
  );
}

// Staged progress for AI and model calls. The steps name what the Live path really runs.
export function Steps({ steps, expectedMs = 6000 }: { steps: string[]; expectedMs?: number }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = window.setInterval(() => setElapsed(Date.now() - t0), 100);
    return () => { window.clearInterval(id); };
  }, []);
  const step = Math.min(steps.length - 1, Math.floor(elapsed / (expectedMs / steps.length)));
  return (
    <div className="well p-4" role="status" aria-live="polite">
      <div className="flex items-center justify-between mb-2.5 text-[12.5px]">
        <span className="font-semibold">Working</span><span className="tabular" style={{ color: 'var(--muted)' }}>{(elapsed / 1000).toFixed(1)} s</span>
      </div>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={s} className="flex items-center gap-2.5 text-[13px]" style={{ color: i > step ? 'var(--muted)' : 'var(--ink)' }}>
            {i < step ? <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--good)' }} aria-hidden />
              : i === step ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" style={{ color: 'var(--spruce)' }} aria-hidden />
              : <span className="w-4 h-4 shrink-0 rounded-full border" style={{ borderColor: 'var(--line)' }} aria-hidden />}
            {s}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function AiLabel({ source, latencyMs, extra }: { source: Mode; latencyMs?: number; extra?: string }) {
  return source === 'sample'
    ? <span className="chip chip-nba">Sample AI response{extra ? ` · ${extra}` : ''}</span>
    : <span className="chip chip-good">Live · {((latencyMs ?? 0) / 1000).toFixed(1)} s{extra ? ` · ${extra}` : ''}</span>;
}

// Minimal Markdown for AI text: headings, bold, bullets and paragraphs. Text is rendered as React nodes, never HTML.
export function Markdown({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p));
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) { blocks.push(<ul key={blocks.length}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>); list = []; } };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (/^[-*•]\s+/.test(line)) { list.push(line.replace(/^[-*•]\s+/, '')); continue; }
    flush();
    if (!line) continue;
    if (/^#{1,4}\s+/.test(line)) blocks.push(<h3 key={blocks.length}>{inline(line.replace(/^#{1,4}\s+/, ''))}</h3>);
    else blocks.push(<p key={blocks.length}>{inline(line)}</p>);
  }
  flush();
  return <div className="md text-[14px] leading-relaxed">{blocks}</div>;
}

export function Bar({ value, max, color = 'var(--spruce)' }: { value: number; max: number; color?: string }) {
  return <div className="h-2 rounded-full w-full" style={{ background: 'var(--well)' }}><div className="h-2 rounded-full" style={{ width: `${Math.max(2, Math.min(100, (value / Math.max(max, 1e-9)) * 100))}%`, background: color }} /></div>;
}
