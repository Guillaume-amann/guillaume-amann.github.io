// Inicio Financial — sign-in page.

import { config } from './config.js';
import { getClient, getSession, isConfigured, signOut } from './inicio.js';

const form = document.getElementById('signin-form');
const email = document.getElementById('email');
const password = document.getElementById('password');
const submit = document.getElementById('signin-submit');
const errorEl = document.getElementById('form-error');
const signedIn = document.getElementById('signed-in');

document.getElementById('request-access').href = config.requestAccessUrl;
document.getElementById('demo-link').hidden = !config.allowPreview;

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = !message;
}

function friendlyError(error) {
  const msg = (error && error.message) || '';
  if (/invalid login credentials/i.test(msg)) return 'That email and password don’t match an account.';
  if (/email not confirmed/i.test(msg)) return 'This account hasn’t been confirmed yet. Check your inbox for the invitation.';
  if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Wait a minute, then try again.';
  if (/fetch|network/i.test(msg)) return 'Can’t reach the server. Check your connection and try again.';
  return msg || 'Something went wrong. Please try again.';
}

function showSignedIn(session) {
  form.hidden = true;
  signedIn.hidden = false;
  document.getElementById('signed-in-email').textContent = session.user.email;
}

async function init() {
  if (!isConfigured()) {
    document.getElementById('setup-notice').hidden = false;
    return;
  }
  const session = await getSession();
  if (session) showSignedIn(session);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showError('');

  if (!isConfigured()) {
    showError('Sign-in isn’t available yet. Try the demo instead.');
    return;
  }
  if (!email.value.trim() || !password.value) {
    showError('Enter your email and password.');
    (email.value.trim() ? password : email).focus();
    return;
  }

  submit.disabled = true;
  submit.textContent = 'Signing in…';
  const { error } = await getClient().auth.signInWithPassword({
    email: email.value.trim(),
    password: password.value,
  });

  if (error) {
    showError(friendlyError(error));
    submit.disabled = false;
    submit.textContent = 'Sign in';
    password.select();
    return;
  }
  window.location.assign('dashboard.html');
});

document.getElementById('signin-out').addEventListener('click', async () => {
  await signOut();
  signedIn.hidden = true;
  form.hidden = false;
  email.focus();
});

init();
