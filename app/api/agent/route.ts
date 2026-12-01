import { NextResponse } from 'next/server';
import { AGENT_NAME, isSnowflakeConfigured, liveError, notConfigured, query } from '@/lib/snowflake';
import { isRole } from '@/lib/roles';

interface Block { type: string; text?: string; table?: { result_set?: { data?: (string | null)[][]; resultSetMetaData?: { rowType?: { name: string }[] } } };
  tool_result?: { content?: { json?: { sql?: string } }[] } }

// Live campaign question: C360_AGENT (Cortex Agent with Cortex Analyst over C360_SV) under the chosen role.
// The answer is every text and table block after the last tool result.
export async function POST(request: Request) {
  const { role, question } = await request.json().catch(() => ({}));
  if (!isRole(role)) return liveError('Unknown role', 400);
  if (typeof question !== 'string' || !question.trim() || question.length > 1000) return liveError('Question is required', 400);
  if (!isSnowflakeConfigured()) return notConfigured();
  const t0 = Date.now();
  try {
    const payload = JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'text', text: question }] }] });
    const rows = await query<{ R: string }>(role, `SELECT TRY_PARSE_JSON(SNOWFLAKE.CORTEX.DATA_AGENT_RUN('${AGENT_NAME}', ?, TRUE)):content::STRING AS R`, [payload]);
    const blocks = JSON.parse(rows[0]?.R ?? '[]') as Block[];
    let last = -1;
    blocks.forEach((b, i) => { if (b.type === 'tool_result' || b.type === 'tool_use') last = i; });
    const tail = blocks.slice(last + 1);
    const text = tail.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n\n').trim();
    const tb = tail.find((b) => b.type === 'table')?.table?.result_set;
    const table = tb?.data ? { columns: (tb.resultSetMetaData?.rowType ?? []).map((c) => c.name), rows: tb.data.slice(0, 10) } : null;
    const sql = blocks.flatMap((b) => b.tool_result?.content ?? []).map((c) => c.json?.sql).find(Boolean) ?? null;
    if (!text) return liveError('The Cortex Agent returned no text. Check that sql/setup.sql ran.');
    return NextResponse.json({ text, table, sql, latencyMs: Date.now() - t0 });
  } catch (error) {
    return liveError(error);
  }
}
