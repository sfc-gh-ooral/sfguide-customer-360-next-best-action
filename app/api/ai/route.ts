import { NextResponse } from 'next/server';
import { COMPLETE_MODEL, isSnowflakeConfigured, liveError, notConfigured, query } from '@/lib/snowflake';
import { isRole } from '@/lib/roles';
import { liveHousehold } from '@/lib/live-queries';
import { summaryPrompt } from '@/lib/prompts';

// Live AI relationship summary. The household is read under the chosen role, so a marketing analyst's
// prompt carries masked PII only. The prompt is a bind variable.
export async function POST(request: Request) {
  const { role, id } = await request.json().catch(() => ({}));
  if (!isRole(role) || typeof id !== 'string' || !/^H\d{5}$/.test(id)) return liveError('Invalid request', 400);
  if (!isSnowflakeConfigured()) return notConfigured();
  const t0 = Date.now();
  try {
    const d = await liveHousehold(role, id);
    if (!d) return liveError('Household not found', 404);
    const rows = await query<{ R: string }>(role, 'SELECT AI_COMPLETE(?, ?) AS R', [COMPLETE_MODEL, summaryPrompt(d)]);
    let text = String(rows[0]?.R ?? '');
    if (text.startsWith('"')) { try { text = JSON.parse(text); } catch { /* keep raw */ } }
    return NextResponse.json({ text, latencyMs: Date.now() - t0, model: COMPLETE_MODEL });
  } catch (error) {
    return liveError(error);
  }
}
