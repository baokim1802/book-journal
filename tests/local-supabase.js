// A local stand-in for Supabase, for tests and for trying the app without an account:
// a real Postgres and PostgREST in Docker, plus small versions of sign-in, storage and functions.
//   npm run dev   starts it together with the website
import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';

const ROOT = new URL('..', import.meta.url).pathname;
const JWT_SECRET = 'local-test-secret-local-test-secret';
const DAY_SECONDS = 86400;
export const PUBLISHABLE_KEY = 'sb_publishable_local';
export const SECRET_KEY = 'sb_secret_local';
export const PEOPLE = [
  { id: '11111111-1111-4111-8111-111111111111', email: 'reader@example.com', password: 'reading-is-fun' },
  { id: '22222222-2222-4222-8222-222222222222', email: 'other@example.com', password: 'reading-is-fun' },
];

// What a Supabase project already has before schema.sql runs.
const BASE_SQL = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role authenticator login password 'local' noinherit;
grant anon, authenticated, service_role to authenticator;
grant usage on schema public to anon, authenticated, service_role;
create schema auth; grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as
  $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`;

const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

function jwt(claims) {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...claims, exp: Math.floor(Date.now() / 1000) + DAY_SECONDS })}`;
  return `${body}.${createHmac('sha256', JWT_SECRET).update(body).digest('base64url')}`;
}

async function until(check, what) {
  for (let i = 0; i < 100; i++) {
    try { if (await check()) return; } catch { /* not ready yet */ }
    await sleep(200);
  }
  throw new Error(`${what} did not start`);
}

/** Starts everything. `handler` is the API function: (Request) => Response. */
export async function startSupabase({ port = 0 } = {}) {
  const name = `book-journal-${randomUUID().slice(0, 8)}`;
  const stop = () => { try { docker(['rm', '-f', `${name}-db`, `${name}-api`]); } catch { /* already gone */ } try { docker(['network', 'rm', name]); } catch { /* already gone */ } };
  const files = new Map();
  let handler = null;
  let server;
  const sql = (text) => docker(['exec', '-i', `${name}-db`, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'], text).trim();
  try {
    docker(['network', 'create', name]);
    docker(['run', '-d', '--rm', '--name', `${name}-db`, '--network', name, '--tmpfs', '/var/lib/postgresql/data', '-e', 'POSTGRES_PASSWORD=local', 'postgres:16-alpine']);
    // The image restarts Postgres once while setting up, so wait for the network port, which only opens at the end.
    await until(() => docker(['exec', `${name}-db`, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']), 'Postgres');
    sql(BASE_SQL);
    const schema = readFileSync(`${ROOT}supabase/schema.sql`, 'utf8');
    sql(schema);
    sql(schema); // it promises to be safe to run twice
    for (const p of PEOPLE) sql(`insert into auth.users values ('${p.id}', '${p.email}')`);
    docker(['run', '-d', '--rm', '--name', `${name}-api`, '--network', name, '-p', '127.0.0.1::3000',
      '-e', `PGRST_DB_URI=postgres://authenticator:local@${name}-db:5432/postgres`, '-e', 'PGRST_DB_SCHEMAS=public',
      '-e', 'PGRST_DB_ANON_ROLE=anon', '-e', `PGRST_JWT_SECRET=${JWT_SECRET}`, '-e', 'PGRST_DB_MAX_ROWS=1000', 'postgrest/postgrest:v12.2.3']);
    const rest = `http://${docker(['port', `${name}-api`, '3000']).trim().split('\n')[0]}`;
    await until(async () => (await fetch(`${rest}/book_books?limit=0`)).status === 401, 'PostgREST');

    const personOf = (token) => {
      try { return PEOPLE.find((p) => p.id === JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub); } catch { return undefined; }
    };
    const settings = new Map(); // what people saved with their account
    const userOf = (p) => ({ id: p.id, email: p.email, user_metadata: settings.get(p.id) ?? {} });
    const sessionFor = (p) => ({ access_token: jwt({ sub: p.id, role: 'authenticated' }), refresh_token: p.id, expires_in: DAY_SECONDS, user: userOf(p) });

    const route = async (req) => {
      const url = new URL(req.url);
      const token = req.headers.get('authorization')?.replace('Bearer ', '');
      const json = (status, body) => Response.json(body, { status });
      if (url.pathname === '/auth/v1/token') {
        const b = await req.json();
        const p = PEOPLE.find((x) => x.id === b.refresh_token || (x.email === b.email && x.password === b.password));
        return p ? json(200, sessionFor(p)) : json(400, { msg: 'Invalid login credentials' });
      }
      if (url.pathname === '/auth/v1/user') {
        const p = personOf(token);
        if (!p) return json(401, { msg: 'bad token' });
        if (req.method === 'PUT') settings.set(p.id, { ...settings.get(p.id), ...(await req.json()).data });
        return json(200, userOf(p));
      }
      if (url.pathname.startsWith('/auth/v1/')) return json(200, {});
      if (url.pathname.startsWith('/functions/v1/')) return handler ? handler(req) : json(404, { message: 'Function not found' });
      if (url.pathname.startsWith('/storage/v1/object/')) {
        const path = url.pathname.replace('/storage/v1/object/', '').replace(/^public\//, '');
        if (req.method === 'POST') { files.set(path, { type: req.headers.get('content-type'), bytes: Buffer.from(await req.arrayBuffer()) }); return json(200, { Key: path }); }
        if (req.method === 'DELETE') return json(files.delete(path) ? 200 : 404, {});
        const f = files.get(path);
        return f ? new Response(f.bytes, { headers: { 'content-type': f.type } }) : json(404, {});
      }
      if (url.pathname.startsWith('/rest/v1/')) {
        const headers = new Headers(req.headers);
        headers.delete('host'); headers.delete('connection'); headers.delete('content-length');
        if (req.headers.get('apikey') === SECRET_KEY) headers.set('authorization', `Bearer ${jwt({ role: 'service_role' })}`);
        const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await req.text();
        const res = await fetch(rest + url.pathname.replace('/rest/v1', '') + url.search, { method: req.method, headers, body });
        const none = [204, 304].includes(res.status);
        return new Response(none ? null : await res.text(), { status: res.status, headers: { 'content-type': res.headers.get('content-type') || 'application/json' } });
      }
      return json(404, {});
    };

    server = http.createServer(async (req, res) => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*' };
      if (req.method === 'OPTIONS') { res.writeHead(200, cors); return res.end(); }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      try {
        const out = await route(new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
        res.writeHead(out.status, { ...cors, ...Object.fromEntries(out.headers) });
        res.end(Buffer.from(await out.arrayBuffer()));
      } catch (err) {
        res.writeHead(500, cors); res.end(JSON.stringify({ message: err.message }));
      }
    });
    await new Promise((r) => server.listen(port, '127.0.0.1', r));
  } catch (err) {
    stop();
    throw err;
  }
  return {
    url: `http://localhost:${server.address().port}`,
    sql,
    files,
    setHandler: (h) => { handler = h; },
    stop: () => { server.closeAllConnections(); server.close(); stop(); },
  };
}

/** Keeps a session in memory. */
export function memoryStorage() {
  let session = null;
  return { load: () => session, save: (s) => { session = s; } };
}
