// A tiny Supabase client, so the project has no dependencies. Supabase is a few HTTP APIs:
//   /auth/v1       sign in, email links, passwords (it hands out a short-lived access token)
//   /rest/v1       the tables, as JSON (each request carries the token; Row Level Security checks it)
//   /storage/v1    pictures
//   /functions/v1  our own API function
// Used by the website and by the scripts behind /enrich.
//
// `storage` keeps the session between visits: { load() -> session | null, save(session | null) }.

const PAGE_SIZE = 1000; // Supabase returns at most this many rows per request
const UNAUTHORIZED = 401;
const ENDED_SESSION = ['session_not_found', 'bad_jwt'];

export function createClient({ url, publishableKey, storage }) {
  const base = url.replace(/\/+$/, '');
  let session = storage.load();
  let refreshing = null;

  const signedOut = (message) => Object.assign(new Error(message), { status: UNAUTHORIZED });

  async function call(path, { method = 'GET', body, token, headers = {}, raw = false } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        apikey: publishableKey,
        ...(raw ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined || raw ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      // The session was ended somewhere else: forget it, so the app goes back to the sign-in page.
      if (token && ENDED_SESSION.includes(data?.error_code)) {
        keep(null);
        throw signedOut('Your sign-in ended. Please sign in again.');
      }
      const msg = data?.msg || data?.message || data?.error_description || data?.error || `HTTP ${res.status}`;
      throw Object.assign(new Error(msg), { status: res.status });
    }
    return data;
  }

  function keep(s) {
    session = s && {
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_at: Number(s.expires_at) || Math.floor(Date.now() / 1000) + (Number(s.expires_in) || 3600),
      user: s.user ? { id: s.user.id, email: s.user.email, data: s.user.user_metadata ?? {} } : null,
    };
    storage.save(session);
  }

  /** A valid access token, refreshed when it is about to expire (they last an hour). */
  async function token() {
    const stored = storage.load(); // another tab may have refreshed it already
    if (stored && (!session || stored.expires_at > session.expires_at)) session = stored;
    if (!session) throw signedOut('Please sign in.');
    if (session.expires_at * 1000 > Date.now() + 60_000) return session.access_token;
    refreshing ||= call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token } })
      .then(keep, (err) => {
        if (!err.status || err.status >= 500) throw err; // offline or Supabase is down: keep the session and try again later
        keep(null);
        throw signedOut('Your sign-in expired. Please sign in again.');
      })
      .finally(() => { refreshing = null; });
    await refreshing;
    return session.access_token;
  }

  const rest = async (path, options) => call(`/rest/v1/${path}`, { ...options, token: await token() });
  const back = (to) => `?redirect_to=${encodeURIComponent(to)}`;

  return {
    get user() { return session?.user || null; },

    async signIn(email, password) {
      keep(await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }));
      return session.user;
    },

    /** Emails a link to choose a new password. */
    async sendReset(email, redirectTo) {
      await call(`/auth/v1/recover${back(redirectTo)}`, { method: 'POST', body: { email } });
    },

    /** Signs in with the tokens an email link (invite or password reset) puts in the address after '#'. */
    async useLinkTokens(params) {
      const tokens = Object.fromEntries(params);
      keep({ ...tokens, user: await call('/auth/v1/user', { token: tokens.access_token }) });
      return session.user;
    },

    async setPassword(password) {
      await call('/auth/v1/user', { method: 'PUT', token: await token(), body: { password } });
    },

    /** Reads the settings again, in case another device changed them. */
    async refreshUser() {
      const t = await token();
      const user = await call('/auth/v1/user', { token: t });
      keep({ ...session, user });
    },

    /** Saves small settings with the account, so every device has them. Other settings stay as they are. */
    async setUserData(data) {
      const t = await token();
      const user = await call('/auth/v1/user', { method: 'PUT', token: t, body: { data } });
      keep({ ...session, user });
    },

    /** Signs out this device only. */
    async signOut() {
      const t = session?.access_token;
      keep(null);
      if (t) await call('/auth/v1/logout?scope=local', { method: 'POST', token: t }).catch(() => {});
    },

    /** Every row the query matches, fetched in pages. The query must include an order that never ties. */
    async select(table, query) {
      const rows = [];
      for (;;) {
        const page = await rest(`${table}?${query}&limit=${PAGE_SIZE}&offset=${rows.length}`);
        rows.push(...page);
        if (page.length < PAGE_SIZE) return rows;
      }
    },

    /** Adds a row and returns it. With `onConflict`, an existing row with the same columns is replaced. */
    async insert(table, row, onConflict) {
      const [saved] = await rest(`${table}${onConflict ? `?on_conflict=${onConflict}` : ''}`, {
        method: 'POST',
        body: row,
        headers: { Prefer: `return=representation${onConflict ? ',resolution=merge-duplicates' : ''}` },
      });
      return saved;
    },

    /** Changes the rows the filter matches. Throws when there are none, e.g. deleted on another device. */
    async update(table, filter, patch) {
      const [saved] = await rest(`${table}?${filter}`, { method: 'PATCH', body: patch, headers: { Prefer: 'return=representation' } });
      if (!saved) throw new Error('This was deleted on another device. Refresh the page.');
      return saved;
    },

    remove: (table, filter) => rest(`${table}?${filter}`, { method: 'DELETE' }),
    rpc: (fn, args) => rest(`rpc/${fn}`, { method: 'POST', body: args }),

    /** Calls one of our functions on Supabase. */
    async invoke(fn, body) {
      return call(`/functions/v1/${fn}`, { method: 'POST', token: await token(), body });
    },

    publicUrl: (bucket, path) => `${base}/storage/v1/object/public/${bucket}/${path}`,

    /** Stores a picture and returns its public address. */
    async upload(bucket, path, blob) {
      await call(`/storage/v1/object/${bucket}/${path}`, { method: 'POST', token: await token(), body: blob, raw: true, headers: { 'Content-Type': blob.type } });
      return this.publicUrl(bucket, path);
    },

    async removeFile(bucket, path) {
      await call(`/storage/v1/object/${bucket}/${path}`, { method: 'DELETE', token: await token() });
    },
  };
}
