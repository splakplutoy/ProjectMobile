const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { projectId, password, accounts } = require('./demo-data');

process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
for (const host of [process.env.FIREBASE_AUTH_EMULATOR_HOST, process.env.FIRESTORE_EMULATOR_HOST]) {
  if (!/^127\.0\.0\.1:\d+$/u.test(host)) throw new Error('Akun uji hanya dapat dibuat di emulator loopback.');
}
initializeApp({ projectId });

async function seed() {
  const auth = getAuth();
  const db = getFirestore();
  for (const account of accounts) {
    try {
      await auth.getUser(account.uid);
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
      await auth.createUser({
        uid: account.uid, email: account.email, displayName: account.name, password,
      });
    }
    const profile = db.collection('profiles').doc(account.uid);
    if (!(await profile.get()).exists) await profile.create(account);
  }
  console.log('Empat akun uji siap di Auth dan Firestore Emulator.');
}

seed().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
