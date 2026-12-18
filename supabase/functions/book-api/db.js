// Reads and writes the database for the function. It uses the project's secret key, which can see
// every row, so every caller in this folder must limit its query to the right person.

export function createDb({ url, secretKey, fetchUrl }) {
  async function call(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
    const res = await fetchUrl(url + path, {
      method,
      headers: {
        apikey: secretKey,
        // the older service_role key is a token and has to be sent as one too
        ...(secretKey.startsWith('eyJ') ? { Authorization: `Bearer ${secretKey}` } : {}),
        ...(raw ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined || raw ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
    if (!res.ok) throw Object.assign(new Error(data?.message || data?.msg || `HTTP ${res.status}`), { status: res.status, code: data?.code });
    return data;
  }

  return {
    select: (table, query) => call(`/rest/v1/${table}?${query}`),
    update: (table, query, patch) => call(`/rest/v1/${table}?${query}`, { method: 'PATCH', body: patch, headers: { Prefer: 'return=minimal' } }),
    rpc: (fn, args) => call(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args }),

    /** The signed-in person a token belongs to, or null when it is not valid. */
    async userOf(token) {
      try {
        return (await call('/auth/v1/user', { headers: { Authorization: `Bearer ${token}` } })).id;
      } catch (err) {
        if (err.status >= 400 && err.status < 500) return null;
        throw err;
      }
    },

    /** Stores a file and returns its public address. */
    async upload(bucket, path, bytes, type) {
      await call(`/storage/v1/object/${bucket}/${path}`, { method: 'POST', body: bytes, raw: true, headers: { 'Content-Type': type } });
      return `${url}/storage/v1/object/public/${bucket}/${path}`;
    },
  };
}
