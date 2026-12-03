const { spawnSync } = require('node:child_process');
const { readFileSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const file = path.join(root, '.firebase-test-' + process.pid + '.json');
const config = JSON.parse(readFileSync(path.join(root, 'firebase.json')));
const services = ['auth', 'firestore', 'functions', 'hosting', 'hub', 'logging'];
const start = 21000 + (process.pid % 1000) * 10;
for (const [index, service] of services.entries()) {
  config.emulators[service] = { host: '127.0.0.1', port: start + index };
}
config.emulators.ui = { enabled: false };
const host = (service) => '127.0.0.1:' + config.emulators[service].port;
const tests = ['server/demo.test.js'];
if (process.argv.includes('--browser')) tests.push('tests/browser.test.js');

try {
  writeFileSync(file, JSON.stringify(config), { flag: 'wx' });
  const result = spawnSync(process.execPath, [
    require.resolve('firebase-tools/lib/bin/firebase.js'),
    'emulators:exec', '--project', 'demo-campus-safety', '--config', file,
    '--only', 'auth,firestore,functions,hosting',
    'node server/seed.js && node --test --test-concurrency=1 ' + tests.join(' '),
  ], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      FIREBASE_AUTH_EMULATOR_HOST: host('auth'),
      FIRESTORE_EMULATOR_HOST: host('firestore'),
      FUNCTIONS_DISCOVERY_TIMEOUT: process.env.FUNCTIONS_DISCOVERY_TIMEOUT || '60',
      CAMPUS_TEST_ORIGIN: 'http://' + host('hosting'),
    },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(file, { force: true });
}
