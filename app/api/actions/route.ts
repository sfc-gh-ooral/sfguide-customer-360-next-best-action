import { NextResponse } from 'next/server';
import { isSnowflakeConfigured, liveError, notConfigured, query } from '@/lib/snowflake';
import { isRole } from '@/lib/roles';

const ACTIONS = new Set(['Assigned', 'Suppressed', 'Exported']);

// Records queue actions in APP.NBA_ACTIONS. Suppressed households drop out of V_NBA_QUEUE.
export async function POST(request: Request) {
  const { role, action, items, assignee, note } = await request.json().catch(() => ({}));
  if (!isRole(role) || !ACTIONS.has(action) || !Array.isArray(items) || items.length === 0 || items.length > 200) return liveError('Invalid request', 400);
  const clean = items.filter((i: { id?: unknown; offerId?: unknown }) => typeof i?.id === 'string' && /^H\d{5}$/.test(i.id) && typeof i.offerId === 'string' && /^O-[A-Z0-9]+$/.test(i.offerId));
  if (clean.length !== items.length) return liveError('Invalid household or offer', 400);
  if (action === 'Assigned' && (typeof assignee !== 'string' || !assignee.trim() || assignee.length > 80)) return liveError('Pick an assignee', 400);
  if (!isSnowflakeConfigured()) return notConfigured();
  const t0 = Date.now();
  try {
    for (const i of clean) {
      await query(role, `INSERT INTO NBA_ACTIONS (HOUSEHOLD_ID, OFFER_ID, ACTION, ASSIGNEE, NOTE, ACTED_BY) SELECT ?, ?, ?, ?, ?, CURRENT_ROLE()`,
        [i.id, i.offerId, action, action === 'Assigned' ? assignee : null, typeof note === 'string' ? note.slice(0, 200) : null]);
    }
    return NextResponse.json({ recorded: clean.length, latencyMs: Date.now() - t0 });
  } catch (error) {
    return liveError(error);
  }
}
