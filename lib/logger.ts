// One JSON line per event so Vercel Runtime Logs can search/filter by field (#46).
// Never pass secrets/PII: sensitive keys are redacted and emails scrubbed as a safety net.
type Level = 'info' | 'warn' | 'error';

const SENSITIVE = /(secret|token|password|authorization|api[-_]?key|cookie|email|signature)/i;
const EMAIL = /[^\s<>"'@]+@[^\s<>"']+/g;
const scrub = (s: string) => s.replace(EMAIL, '[email]');

function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrub(value);
  if (value === null || typeof value !== 'object') return typeof value === 'bigint' ? value.toString() : value;
  if (depth > 3) return '[truncated]';
  if (value instanceof Error) return serializeError(value, depth + 1);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? '[redacted]' : redact(v, depth + 1)]),
  );
}

// Keeps library fields (Stripe code/requestId, Postgres code/detail) and `cause`, which plain console.error(err) used to print.
function serializeError(err: Error, depth = 0): Record<string, unknown> {
  return {
    ...(redact({ ...err }, depth) as object),
    name: err.name,
    message: scrub(err.message),
    stack: err.stack ? scrub(err.stack) : undefined,
    ...(err.cause !== undefined ? { cause: redact(err.cause, depth) } : {}),
  };
}

export function formatLog(level: Level, event: string, fields: Record<string, unknown> = {}, err?: unknown): string {
  try {
    const error = err === undefined ? {} : { error: err instanceof Error ? serializeError(err) : { message: redact(String(err)) } };
    // reserved keys last so a caller field can't override them
    return JSON.stringify({ ...(redact(fields) as object), ...error, level, event, ts: new Date().toISOString() });
  } catch {
    // Logging must never throw inside a route's catch block (circular refs etc.)
    return JSON.stringify({ level, event, logError: true, ts: new Date().toISOString() });
  }
}

function emit(level: Level, event: string, fields?: Record<string, unknown>, err?: unknown) {
  const line = formatLog(level, event, fields, err);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (event: string, fields?: Record<string, unknown>) => emit('info', event, fields),
  warn: (event: string, fields?: Record<string, unknown>, err?: unknown) => emit('warn', event, fields, err),
  error: (event: string, fields?: Record<string, unknown>, err?: unknown) => emit('error', event, fields, err),
};
