/** Reads the password CSV that Chrome, Edge, Brave and Firefox export. */
export type ImportedLogin = {
  title: string;
  url: string;
  username: string;
  password: string;
};

export type ImportPlan = {
  logins: ImportedLogin[];
  /** Already in the vault, or repeated in the file. */
  duplicates: number;
  /** No username or no password. */
  incomplete: number;
  /** Rows with a note. Notes are not imported: the server keeps them unencrypted. */
  notes: number;
};

/** RFC 4180: quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[i + 1] === '"') {
        field += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell !== ''));
}

export function siteName(url: string): string {
  const host = url
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split(/[/?#]/)[0];
  // android://<hash>@com.example.app/ keeps the app id after the @.
  return (host.split('@').pop() ?? '').replace(/^www\./i, '').toLowerCase();
}

const loginKey = (site: string, username: string) =>
  `${site}\n${username.trim().toLowerCase()}`;

type Existing = {
  title: string;
  url?: string;
  username?: string;
  email?: string;
};

export function planImport(text: string, existing: Existing[]): ImportPlan {
  const [header, ...rows] = parseCsv(text);
  const columns = (header ?? []).map((name) => name.trim().toLowerCase());
  const column = (...names: string[]) =>
    columns.findIndex((name) => names.includes(name));
  const nameAt = column('name', 'title');
  const urlAt = column('url', 'login_uri', 'website');
  const userAt = column('username', 'login_username');
  const passAt = column('password', 'login_password');
  const noteAt = column('note', 'notes');
  if (userAt < 0 || passAt < 0) {
    throw new Error(
      'This file has no username and password columns. Export passwords as CSV from your browser.',
    );
  }

  const seen = new Set<string>();
  for (const item of existing) {
    for (const user of [item.username, item.email]) {
      if (!user) continue;
      if (item.url) seen.add(loginKey(siteName(item.url), user));
      seen.add(loginKey(item.title.trim().toLowerCase(), user));
    }
  }

  const plan: ImportPlan = { logins: [], duplicates: 0, incomplete: 0, notes: 0 };
  for (const cells of rows) {
    const url = (cells[urlAt] ?? '').trim();
    const username = (cells[userAt] ?? '').trim();
    const password = cells[passAt] ?? '';
    if (noteAt >= 0 && cells[noteAt]?.trim()) plan.notes += 1;
    if (!username || !password) {
      plan.incomplete += 1;
      continue;
    }
    const title = (cells[nameAt] ?? '').trim() || siteName(url) || username;
    const key = loginKey(url ? siteName(url) : title.toLowerCase(), username);
    if (seen.has(key)) {
      plan.duplicates += 1;
      continue;
    }
    seen.add(key);
    plan.logins.push({ title, url, username, password });
  }
  return plan;
}
