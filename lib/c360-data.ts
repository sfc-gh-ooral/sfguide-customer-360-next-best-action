'use client';

// The "View as" role, the Sample/Live mode, and one loader for every screen. Sample mode reads the bundled
// files in public/sample (captured from a Live run); Live mode calls the API and never falls back to sample.
import { createContext, createElement, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { liveJson, useMode, type Mode } from './mode';
import { BASE_PATH } from './hosted';
import { isRole, type RoleId } from './roles';
import { sampleDelayMs, wait } from './sample-timing';
import type { AiResult, Rescore } from './types';

const RKEY = 'c360-role';
interface Ctx { role: RoleId; setRole: (r: RoleId) => void; mode: Mode | undefined; configured: boolean }
const C360Ctx = createContext<Ctx>({ role: 'banker', setRole: () => {}, mode: undefined, configured: false });

export function C360Provider({ children }: { children: ReactNode }) {
  const [role, setR] = useState<RoleId>('banker');
  const { mode, configured } = useMode();
  useEffect(() => {
    const saved = window.localStorage.getItem(RKEY);
    if (isRole(saved)) setR(saved);
  }, []);
  const setRole = useCallback((r: RoleId) => { window.localStorage.setItem(RKEY, r); setR(r); }, []);
  return createElement(C360Ctx.Provider, { value: { role, setRole, mode, configured } }, children);
}
export const useC360 = () => useContext(C360Ctx);

export async function sampleJson<T>(key: string): Promise<T> {
  const res = await fetch(`${BASE_PATH}/sample/${key}.json`);
  if (!res.ok) throw new Error(`Not in the sample bundle (${key}). Switch to Live mode to load it from Snowflake.`);
  return res.json() as Promise<T>;
}

export interface Loaded<T> { data: T | null; error: string | null; loading: boolean; latencyMs?: number; source?: Mode }

// Loads one screen op. `sampleKey` names the bundled file; `params` become the Live query string.
export function useOp<T>(op: string, params: Record<string, string>, sampleKey: string, deps: unknown[] = [], keep = false): Loaded<T> & { reload: () => void } {
  const { role, mode } = useC360();
  const [state, setState] = useState<Loaded<T>>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const qs = new URLSearchParams({ op, role, ...params }).toString();
  const key = sampleKey.replace('{role}', role);
  useEffect(() => {
    if (!mode) return;
    let alive = true;
    setState((s) => ({ ...s, data: keep ? s.data : null, loading: true, error: null }));
    const p = mode === 'sample'
      ? sampleJson<{ data: T; latencyMs: number }>(key).then((r) => ({ ...r, source: 'sample' as const }))
      : liveJson<{ data: T; latencyMs: number }>(`/api/data?${qs}`).then((r) => ({ ...r, source: 'live' as const }));
    p.then((r) => alive && setState({ data: r.data, error: null, loading: false, latencyMs: r.latencyMs, source: r.source }))
      .catch((e: Error) => alive && setState({ data: null, error: e.message, loading: false, source: mode }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, qs, key, tick, ...deps]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

// Sample mode waits 4-8 s before replaying the captured answer; Live mode calls the API with no added delay.
export async function runAi(mode: Mode, kind: 'ai' | 'agent', body: Record<string, string>, sampleKey: string): Promise<AiResult> {
  if (mode === 'sample') {
    const [r] = await Promise.all([sampleJson<AiResult>(sampleKey), wait(sampleDelayMs())]);
    return { ...r, source: 'sample' };
  }
  const r = await liveJson<AiResult>(`/api/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { ...r, source: 'live' };
}

export async function runRescore(mode: Mode, role: RoleId, id: string, sample: () => Promise<Omit<Rescore, 'source'>>): Promise<Rescore> {
  if (mode === 'sample') {
    const [r] = await Promise.all([sample(), wait(sampleDelayMs())]);
    return { ...r, source: 'sample' };
  }
  const r = await liveJson<Omit<Rescore, 'source'>>('/api/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role, id }) });
  return { ...r, source: 'live' };
}

export async function postAction(role: RoleId, action: string, items: { id: string; offerId: string }[], assignee?: string) {
  return liveJson<{ recorded: number; latencyMs: number }>('/api/actions', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, action, items, assignee }) });
}
