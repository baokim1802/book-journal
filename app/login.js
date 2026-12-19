// The sign-in page. There is no "create account" on purpose: sign-ups are turned off in Supabase
// and people are invited from its dashboard. Invite and password emails link back here.
import { DEFAULT_NAME } from './data.js';
import { esc, field } from './ui.js';

const LINK = { INVITE: 'invite', RECOVERY: 'recovery' };
const BAD_REQUEST = 400;

/** Email links put their result after '#'. Reads it and cleans the address. */
function readLink() {
  const hash = location.hash.slice(1);
  if (!/(^|&)(access_token|error_description)=/.test(hash)) return null;
  history.replaceState(null, '', `${location.pathname}#/`);
  return new URLSearchParams(hash);
}

const page = (inner) => { document.getElementById('main').innerHTML = `<div class="signin panel">${inner}<p id="say" role="alert"></p></div>`; };
const say = (text) => { document.getElementById('say').textContent = text; };

/** Runs `work` when the form is sent, and shows the reason when it fails. */
function onSubmit(work) {
  document.querySelector('.signin form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = e.target.querySelector('button');
    button.disabled = true;
    try { await work(new FormData(e.target)); } catch (err) { say(err.message); }
    button.disabled = false;
  });
}

const choosePassword = (db) => new Promise((resolve) => {
  page(`<h1>Choose a password</h1><p>Signed in as ${esc(db.user.email)}.</p><form>
    ${field('Password', 'password', { type: 'password', required: true, attrs: 'minlength="8" autocomplete="new-password"', hint: 'At least 8 characters' })}
    <button class="btn primary">Save</button></form>`);
  onSubmit(async (form) => { await db.setPassword(form.get('password')); resolve(); });
});

const signInForm = (db, notice) => new Promise((resolve) => {
  page(`<h1>${DEFAULT_NAME}</h1><form>
    ${field('Email', 'email', { type: 'email', required: true, attrs: 'autocomplete="email"' })}
    ${field('Password', 'password', { type: 'password', required: true, attrs: 'autocomplete="current-password"' })}
    <button class="btn primary">Sign in</button></form><button class="link" id="forgot">Forgot password?</button>`);
  say(notice);
  onSubmit(async (form) => {
    try {
      await db.signIn(form.get('email').trim(), form.get('password'));
      resolve();
    } catch (err) {
      throw err.status === BAD_REQUEST ? new Error('Wrong email or password.') : err;
    }
  });
  document.getElementById('forgot').addEventListener('click', async () => {
    const email = document.getElementById('f-email').value.trim();
    if (!email) return say('Type your email first.');
    try {
      await db.sendReset(email, location.origin + location.pathname);
      say(`If ${email} has an account, a link to choose a new password is on its way.`);
    } catch (err) {
      say(err.message);
    }
  });
});

/** Resolves once someone is signed in. */
export async function ensureSignedIn(db) {
  const link = readLink();
  let notice = '';
  if (link?.get('error_description')) notice = `That link did not work: ${link.get('error_description')}`;
  else if (link) {
    try {
      await db.useLinkTokens(link);
      if (Object.values(LINK).includes(link.get('type'))) await choosePassword(db);
    } catch (err) {
      notice = `That link did not work: ${err.message}`;
    }
  }
  if (!db.user) await signInForm(db, notice);
}
