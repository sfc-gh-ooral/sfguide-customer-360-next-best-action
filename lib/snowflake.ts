import snowflake from 'snowflake-sdk';
import { ROLES, type RoleId } from './roles';

// Live mode: one connection per app role, so Dynamic Data Masking applies exactly as it would for that
// person. Secondary roles are turned off so only the chosen role counts.
snowflake.configure({ logLevel: 'ERROR' });
const pool = new Map<string, Promise<snowflake.Connection>>();

export function isSnowflakeConfigured(): boolean {
  return !!(process.env.SNOWFLAKE_ACCOUNT && process.env.SNOWFLAKE_USERNAME && process.env.SNOWFLAKE_PRIVATE_KEY_PATH);
}

function connect(role: string): Promise<snowflake.Connection> {
  const conn = snowflake.createConnection({
    account: process.env.SNOWFLAKE_ACCOUNT!, username: process.env.SNOWFLAKE_USERNAME!,
    authenticator: 'SNOWFLAKE_JWT', privateKeyPath: process.env.SNOWFLAKE_PRIVATE_KEY_PATH!,
    database: process.env.SNOWFLAKE_DATABASE ?? 'CUSTOMER_360_NBA', schema: 'APP',
    warehouse: process.env.SNOWFLAKE_WAREHOUSE ?? 'C360_WH', role,
  });
  return new Promise((resolve, reject) => {
    conn.connect((err) => {
      if (err) return reject(new Error(`Snowflake connection failed for ${role}: ${err.message}`));
      conn.execute({ sqlText: 'USE SECONDARY ROLES NONE', complete: (e) => (e ? reject(e) : resolve(conn)) });
    });
  });
}

async function connectionFor(roleId: RoleId) {
  const role = ROLES[roleId].role;
  const existing = pool.get(role);
  if (existing) {
    const c = await existing.catch(() => null);
    if (c && c.isUp()) return c;
  }
  const p = connect(role);
  pool.set(role, p);
  p.catch(() => pool.delete(role));
  return p;
}

export async function query<T = Record<string, unknown>>(roleId: RoleId, sqlText: string, binds: snowflake.Binds = []): Promise<T[]> {
  const conn = await connectionFor(roleId);
  return new Promise((resolve, reject) => {
    conn.execute({ sqlText, binds, complete: (err, _s, rows) => (err ? reject(new Error(err.message)) : resolve((rows ?? []) as T[])) });
  });
}

// Live-mode error response. Routes never substitute sample data; the UI shows this message.
export function liveError(error: unknown, status = 500) {
  const message = error instanceof Error ? error.message : String(error);
  return Response.json({ error: message }, { status });
}
export function notConfigured() {
  return liveError('No Snowflake connection is configured. Copy .env.example to .env.local and restart.', 503);
}
export const COMPLETE_MODEL = process.env.SNOWFLAKE_COMPLETE_MODEL ?? 'claude-sonnet-4-5';
export const AGENT_NAME = 'CUSTOMER_360_NBA.APP.C360_AGENT';
