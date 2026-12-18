const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const verify = require('../build/verify-win-package.cjs');
function packageFixture(t, arch = 'x64') {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lad-package-'));
  t.after(() => fs.rmSync(appOutDir, { recursive: true, force: true }));
  const locales = path.join(appOutDir, 'locales');
  fs.mkdirSync(locales);
  for (const name of ['uk', 'ru', 'en-US']) fs.writeFileSync(path.join(locales, name + '.pak'), 'locale');
  const root = path.join(appOutDir, 'resources/app.asar.unpacked/node_modules');
  fs.mkdirSync(root, { recursive: true });
  return { root, context: { appOutDir, electronPlatformName: 'win32' } };
}
test('Windows guard accepts packages without OCR native binaries', t => {
  assert.doesNotThrow(() => verify(packageFixture(t).context));
});
test('Windows guard leaves other target platforms alone', () => {
  assert.doesNotThrow(() => verify({electronPlatformName:'linux'}));
});

test('Windows guard rejects debug maps and unexpected locales', t => {
  const p = packageFixture(t); const map = path.join(p.root, 'debug.map'); fs.writeFileSync(map, '{}');
  assert.throws(() => verify(p.context), /source map/); fs.unlinkSync(map);
  fs.writeFileSync(path.join(p.context.appOutDir, 'locales', 'fr.pak'), 'locale');
  assert.throws(() => verify(p.context), /exactly the Ukrainian/);
});
