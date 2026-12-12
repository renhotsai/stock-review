// One JSON line per event so Vercel Runtime Logs can search/filter by field (#46).
// Never pass secrets/PII: values under sensitive keys are redacted as a safety net.
type Level = 'info' | 'warn' | 'error';

const SENSITIVE = /(secret|token|password|authorization|api[-_]?key|cookie|email|signature)/i;

function redact(value: unknown, depth = 0): unknown {
  if (depth > 3 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? '[redacted]' : redact(v, depth + 1)]),
  );
}

export function formatLog(level: Level, event: string, fields: Record<string, unknown> = {}, err?: unknown): string {
  const errFields =
    err === undefined
      ? {}
      : err instanceof Error
        ? { error: { name: err.name, message: err.message, stack: err.stack } }
        : { error: { message: String(err) } };
  return JSON.stringify({ level, event, ...(redact(fields) as object), ...errFields, ts: new Date().toISOString() });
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
