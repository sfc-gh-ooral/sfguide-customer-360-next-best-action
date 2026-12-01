import { NextResponse } from 'next/server';
import { isSnowflakeConfigured, liveError, notConfigured } from '@/lib/snowflake';
import { isRole } from '@/lib/roles';
import { HOUSEHOLD_FILTERS, liveCampaigns, liveHousehold, liveHouseholds, livePortfolio, liveQueue } from '@/lib/live-queries';

// Live screen data under the chosen role. Sample mode never calls this route.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const op = url.searchParams.get('op');
  const role = url.searchParams.get('role');
  if (!isRole(role)) return liveError('Unknown role', 400);
  if (!isSnowflakeConfigured()) return notConfigured();
  const t0 = Date.now();
  try {
    let data: unknown;
    switch (op) {
      case 'portfolio': data = await livePortfolio(role); break;
      case 'households': {
        const filter = url.searchParams.get('filter') ?? 'all';
        if (!HOUSEHOLD_FILTERS.includes(filter)) return liveError('Unknown filter', 400);
        data = await liveHouseholds(role, filter); break;
      }
      case 'household': {
        const id = url.searchParams.get('id') ?? '';
        if (!/^H\d{5}$/.test(id)) return liveError('Unknown household', 400);
        data = await liveHousehold(role, id);
        if (!data) return liveError('Household not found', 404);
        break;
      }
      case 'queue': data = await liveQueue(role); break;
      case 'campaigns': data = await liveCampaigns(role); break;
      default: return liveError('Unknown op', 400);
    }
    return NextResponse.json({ data, latencyMs: Date.now() - t0 });
  } catch (error) {
    return liveError(error);
  }
}
