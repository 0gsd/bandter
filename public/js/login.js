// Sign-in page script (login.bandter.org).
//
// 1. Google sign-in in a popup, via the Firebase Auth browser SDK.
// 2. Send the resulting ID token to our server (POST /session), which sets
//    the session cookie for every bandter site.
// 3. Go back to where the visitor came from.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth, connectAuthEmulator, inMemoryPersistence, setPersistence,
  GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword, signOut,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';

const config = JSON.parse(document.getElementById('login-config').textContent);
const button = document.querySelector('[data-google-signin]');
const title = document.querySelector('[data-login-title]');
const status = document.querySelector('[data-login-status]');
const error = document.querySelector('[data-login-error]');

const auth = getAuth(initializeApp(config.firebase));
if (config.emulator) connectAuthEmulator(auth, config.emulator, { disableWarnings: true });
// The server's cookie is the session; don't keep a second one in the browser.
await setPersistence(auth, inMemoryPersistence);

async function finish(credential) {
  status.textContent = 'Signed in. You are now being redirected…';
  const idToken = await credential.user.getIdToken();
  const res = await fetch('/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  await signOut(auth);
  if (!res.ok) throw new Error('session');
  window.location.assign(config.next);
}

async function attempt(signIn) {
  button.disabled = true;
  error.hidden = true;
  title.textContent = 'You are being redirected…';
  status.textContent = 'Waiting for Google…';
  try {
    await finish(await signIn());
  } catch (err) {
    console.warn('sign-in failed:', err?.code || err);
    title.textContent = 'You are not being redirected.';
    status.textContent = 'You only need to sign in to clap, comment or write.';
    error.hidden = false;
    button.textContent = 'Try again';
    button.disabled = false;
  }
}

button.addEventListener('click', () => attempt(() => signInWithPopup(auth, new GoogleAuthProvider())));
button.disabled = false;

// Local development only: one-click sign-in as a seeded emulator account.
for (const dev of document.querySelectorAll('[data-dev-signin]')) {
  dev.addEventListener('click', () =>
    attempt(() => signInWithEmailAndPassword(auth, dev.dataset.devSignin, 'bandter-dev')),
  );
}
