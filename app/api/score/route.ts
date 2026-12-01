import { NextResponse } from 'next/server';
import { isSnowflakeConfigured, liveError, notConfigured } from '@/lib/snowflake';
import { isRole } from '@/lib/roles';
import { liveRescore } from '@/lib/live-queries';

// Live re-score: runs CHURN_MODEL and PROPENSITY_MODEL from the Model Registry on one household.
export async function POST(request: Request) {
  const { role, id } = await request.json().catch(() => ({}));
  if (!isRole(role) || typeof id !== 'string' || !/^H\d{5}$/.test(id)) return liveError('Invalid request', 400);
  if (!isSnowflakeConfigured()) return notConfigured();
  const t0 = Date.now();
  try {
    const r = await liveRescore(role, id);
    if (!r) return liveError('No current features for this household', 404);
    return NextResponse.json({ ...r, latencyMs: Date.now() - t0 });
  } catch (error) {
    return liveError(error);
  }
}
