// Plain-words logging for the database connection. No password is ever printed.

/** "postgres@localhost:5433/drive" from a DATABASE_URL, without the password. */
export function describeDb(url: string): string {
  try {
    const u = new URL(url);
    const user = decodeURIComponent(u.username) || '(no user)';
    return `${user}@${u.hostname || '(no host)'}:${u.port || '5432'}${u.pathname || '/'}`;
  } catch {
    return '(DATABASE_URL is not a valid address)';
  }
}

/** A raw "@" in the password splits the address in the wrong place. */
function rawAtInPassword(url: string): boolean {
  const authority = url.replace(/^[a-z]+:\/\//i, '').split('/')[0] ?? '';
  return (authority.match(/@/g) ?? []).length > 1;
}

/** Why the connection failed, and what to check. */
export function dbFailureHint(url: string, err: unknown): string {
  const e = err as { code?: string; message?: string };
  const code = e?.code ?? '';
  const msg = e?.message ?? String(err);
  const atHint = rawAtInPassword(url) ? ' The password has an "@": write it as %40 in DATABASE_URL.' : '';
  if (code === '28P01' || /password authentication failed/i.test(msg))
    return `wrong user or password.${atHint || ' Special characters in the password must be encoded (@ = %40, # = %23, / = %2F).'}`;
  if (code === '3D000') return 'the database does not exist (migrate creates it when the user may create databases).';
  if (code === 'ECONNREFUSED') return `nothing answers at that host and port: is Postgres running, and is the port right?${atHint}`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `the host name is unknown.${atHint}`;
  if (code === 'ETIMEDOUT' || code === 'CONNECT_TIMEOUT') return 'no answer in time: a firewall, or the wrong host.';
  if (/invalid url/i.test(msg)) return `DATABASE_URL is not a valid address.${atHint}`;
  return `${msg}${atHint}`;
}
