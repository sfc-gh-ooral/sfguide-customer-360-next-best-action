'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Database, FlaskConical, Moon, ShieldCheck, Sun, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { HOSTED_EXAMPLE } from '@/lib/hosted';
import { setPreferredMode, type Mode } from '@/lib/mode';
import { ROLE_IDS, ROLES } from '@/lib/roles';
import { useC360 } from '@/lib/c360-data';
import { useDialogKeys } from '@/lib/use-dialog-keys';

export const REPO = 'https://github.com/sfc-gh-ooral/sfguide-customer-360-next-best-action';
const NAV = [
  { href: '/', label: 'Portfolio' },
  { href: '/households', label: 'Households' },
  { href: '/queue', label: 'Next best action' },
  { href: '/campaigns', label: 'Campaigns' },
];

export function Mark({ size = 30 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden>
      <rect width="32" height="32" rx="16" fill="#0F4C45" />
      <circle cx="16" cy="16" r="9" fill="none" stroke="#F6F3EC" strokeWidth="2" />
      <circle cx="16" cy="16" r="4" fill="#F6F3EC" />
      <path d="M22 10l5-5M22.5 5H27v4.5" fill="none" stroke="#F59E6C" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => { setDark(document.documentElement.dataset.theme === 'dark'); }, []);
  if (dark === null) return <span className="w-9" />;
  const flip = () => {
    const d = !dark; setDark(d);
    document.documentElement.dataset.theme = d ? 'dark' : 'light';
    window.localStorage.setItem('c360-theme', d ? 'dark' : 'light');
  };
  return (
    <button className="btn !p-2" onClick={flip} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}>
      {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </button>
  );
}

function ModeSwitch() {
  const { mode, configured } = useC360();
  const [help, setHelp] = useState(false);
  useDialogKeys(help, () => setHelp(false));
  if (!mode) return <span className="skeleton inline-block w-[132px] h-8 rounded-full" />;
  const choose = (next: Mode) => {
    if (next === mode) return;
    if (next === 'live' && !configured) { setHelp(true); return; }
    setPreferredMode(next); window.location.reload();
  };
  const live = mode === 'live';
  return (
    <>
      <div className="seg" role="radiogroup" aria-label="Data source">
        <button role="radio" aria-checked={!live} onClick={() => choose('sample')} title="Bundled synthetic data; AI answers are captured samples">
          <FlaskConical className="w-3.5 h-3.5 hidden sm:inline" aria-hidden />Sample</button>
        <button role="radio" aria-checked={live} onClick={() => choose('live')} title={configured ? 'Data, models and AI from your Snowflake account' : 'Needs a Snowflake connection'}>
          {live ? <span className="live-dot" aria-hidden /> : <Database className="w-3.5 h-3.5 hidden sm:inline" aria-hidden />}Live</button>
      </div>
      {help && (
        <div className="fixed inset-0 z-50 grid place-items-center p-4" style={{ background: 'rgba(10,20,18,.55)' }} onClick={() => setHelp(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="live-help" className="card max-w-lg w-full p-5 max-h-[calc(100dvh-2rem)] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 mb-3">
              <h2 id="live-help" className="font-display text-lg font-semibold">Connect Snowflake to use Live mode</h2>
              <button onClick={() => setHelp(false)} aria-label="Close" className="p-1"><X className="w-4 h-4" /></button>
            </div>
            {HOSTED_EXAMPLE ? (
              <p className="text-sm" style={{ color: 'var(--muted)' }}>This hosted example runs only on synthetic data in your browser. To use Live mode, clone the{' '}
                <a className="underline" href={REPO} target="_blank" rel="noreferrer">repository</a> and follow{' '}
                <a className="underline" href={`${REPO}#live-mode`} target="_blank" rel="noreferrer">Live mode</a> in the README.</p>
            ) : (
              <div className="text-sm space-y-3" style={{ color: 'var(--muted)' }}>
                <p>No Snowflake connection is configured on this server. The app never takes credentials in the browser. Set them up once on the machine running it:</p>
                <ol className="list-decimal pl-5 space-y-1.5">
                  <li>Run <code>sql/setup.sql</code> in a Snowsight worksheet as ACCOUNTADMIN.</li>
                  <li>Create a key pair outside the repository and register the public key on your user.</li>
                  <li>Copy <code>.env.example</code> to <code>.env.local</code> and fill in:</li>
                </ol>
                <pre className="well text-xs p-3 overflow-x-auto">{`SNOWFLAKE_ACCOUNT=<orgname>-<account_name>
SNOWFLAKE_USERNAME=<YOUR_USER>
SNOWFLAKE_PRIVATE_KEY_PATH=/absolute/path/to/c360_key.p8`}</pre>
                <p>Then restart with <code>npm run dev</code> and switch to Live. <a className="underline" href={`${REPO}#live-mode`} target="_blank" rel="noreferrer">Full guide</a></p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function RoleSwitch() {
  const { role, setRole } = useC360();
  return (
    <div className="seg" role="radiogroup" aria-label="View as">
      {ROLE_IDS.map((id) => (
        <button key={id} role="radio" aria-checked={role === id} onClick={() => setRole(id)} title={ROLES[id].note}>
          <span className="hidden sm:inline">{ROLES[id].label}</span><span className="sm:hidden">{ROLES[id].short}</span>
        </button>
      ))}
    </div>
  );
}

// The policy line under the header: which role the screens query as and what masking does to PII.
export function PolicyNote() {
  const { role, mode } = useC360();
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px]">
      <span className="chip chip-spruce"><ShieldCheck className="w-3.5 h-3.5" aria-hidden />Viewing as {ROLES[role].label} · {ROLES[role].role}</span>
      <span className="chip">Dynamic Data Masking: {ROLES[role].policy}</span>
      {mode === 'sample' && <span className="chip chip-nba">Sample mode: data and AI answers captured from a Live run</span>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, children, right }: { eyebrow: string; title: ReactNode; children?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 fade-in">
      <div className="min-w-0 max-w-3xl">
        <div className="eyebrow mb-1.5">{eyebrow}</div>
        <h1 className="font-display text-[28px] md:text-[34px] font-semibold leading-[1.12]">{title}</h1>
        {children && <p className="mt-2 text-[14.5px]" style={{ color: 'var(--muted)' }}>{children}</p>}
      </div>
      {right}
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/\/$/, '') || '/';
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href) || (href === '/households' && path.startsWith('/household')));
  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 border-b" style={{ background: 'var(--card)', borderColor: 'var(--line)' }}>
        <div className="mx-auto max-w-[1240px] px-4 md:px-6 flex items-center gap-3 lg:gap-8 h-[60px]">
          <Link href="/" className="flex items-center gap-2.5 shrink-0" aria-label="Customer 360 and Next Best Action, Portfolio">
            <Mark />
            <span className="leading-tight">
              <span className="block font-display text-[17px] font-semibold">Customer 360</span>
              <span className="block text-[11px] tracking-[.12em] uppercase" style={{ color: 'var(--muted)' }}>Next Best Action</span>
            </span>
          </Link>
          <nav className="hidden lg:flex items-center gap-6 self-stretch" aria-label="Main">
            {NAV.map((n) => <Link key={n.href} href={n.href} className="tab" aria-current={active(n.href) ? 'page' : undefined}>{n.label}</Link>)}
          </nav>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2"><div className="hidden md:block"><RoleSwitch /></div><ModeSwitch /><ThemeToggle /></div>
        </div>
        <div className="lg:hidden border-t overflow-x-auto" style={{ borderColor: 'var(--line)' }}>
          <nav className="flex items-center gap-5 px-4 min-w-max" aria-label="Main">
            {NAV.map((n) => <Link key={n.href} href={n.href} className="tab !py-2.5 text-[13.5px]" aria-current={active(n.href) ? 'page' : undefined}>{n.label}</Link>)}
          </nav>
        </div>
      </header>
      <div className="mx-auto max-w-[1240px] w-full px-4 md:px-6 pt-4 flex flex-wrap items-center justify-between gap-3">
        <PolicyNote />
        <div className="md:hidden"><RoleSwitch /></div>
      </div>
      <main className="mx-auto max-w-[1240px] w-full flex-1 px-4 md:px-6 py-6 min-w-0">{children}</main>
      <footer className="border-t" style={{ borderColor: 'var(--line)' }}>
        <div className="mx-auto max-w-[1240px] px-4 md:px-6 py-5 text-[12px] leading-relaxed" style={{ color: 'var(--muted)' }}>
          Illustrative example on synthetic data as of November 30, 2026. Scores are illustrative model outputs, not credit or marketing decisions;
          offer eligibility and fair-lending review are the bank&apos;s responsibility. Not an official Snowflake product and not supported by Snowflake Support.{' '}
          <a className="underline" href={REPO} target="_blank" rel="noreferrer">Source on GitHub</a>
        </div>
      </footer>
    </div>
  );
}
