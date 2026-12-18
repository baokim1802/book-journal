// Starts the API on Supabase. The logic is in handler.js.
import Anthropic from 'npm:@anthropic-ai/sdk@1.20.0';
import { createDb } from './db.js';
import { createHandler } from './handler.js';

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

/** The secret key from the project's current keys, or the older service_role key when there are none. */
function secretKey(): string {
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
  const key = keys.default ?? Object.values(keys)[0] ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) throw new Error('No Supabase secret key is available to this function.');
  return key;
}

const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY');

Deno.serve(createHandler({
  db: createDb({ url: Deno.env.get('SUPABASE_URL')!, secretKey: secretKey(), fetchUrl: fetch }),
  claude: anthropicKey ? new Anthropic({ apiKey: anthropicKey }) : null,
  fetchUrl: fetch,
  runInBackground: (work: Promise<unknown>) => EdgeRuntime.waitUntil(work),
}));
