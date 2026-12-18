// Runs the whole app on this computer with a local database: nothing is sent to your Supabase project.
// The lookup answers with sample details. Everything is gone when you stop it.
//   npm run dev
import { PORT, build, serve } from '../scripts/build.js';
import { createDb } from '../supabase/functions/book-api/db.js';
import { createHandler } from '../supabase/functions/book-api/handler.js';
import { PEOPLE, PUBLISHABLE_KEY, SECRET_KEY, startSupabase } from './local-supabase.js';

const LOOKUP_MS = 1500;
const sampleAnswers = {
  save_book: { found: true, authors: ['Sample Author'], language: 'English', genres: ['Fiction'], mainCharacters: ['Sample Character'], pages: 320, releaseYear: 2001, originalLanguage: '', originalTitle: '', seriesName: '', seriesNumber: null, description: 'Sample details from the local test lookup.', pageUrls: [] },
  choose_cover: { number: 1 },
};
const claude = { beta: { messages: { create: async ({ tools }) => {
  await new Promise((r) => setTimeout(r, LOOKUP_MS));
  const { name } = tools.at(-1);
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name, input: sampleAnswers[name] }] };
} } } };

const supa = await startSupabase();
supa.setHandler(createHandler({ db: createDb({ url: supa.url, secretKey: SECRET_KEY, fetchUrl: fetch }), claude, fetchUrl: fetch, runInBackground: () => {} }));
build({ url: supa.url, publishableKey: PUBLISHABLE_KEY });
await serve();
console.log(`🍄 http://localhost:${PORT}   sign in with ${PEOPLE[0].email} / ${PEOPLE[0].password}`);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { supa.stop(); process.exit(); });
