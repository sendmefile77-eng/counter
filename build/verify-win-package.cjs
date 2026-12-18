const fs = require('node:fs');
const path = require('node:path');

module.exports = function verifyWindowsPackage(context) {
  if (context.electronPlatformName !== 'win32') return;
  const dependencies = path.join(context.appOutDir, 'resources', 'app.asar.unpacked', 'node_modules');
  function checkMaps(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) checkMaps(filename);
      else if (entry.name.endsWith('.map')) throw new Error(`Windows package contains a dependency source map: ${filename}`);
    }
  }
  if (fs.existsSync(dependencies)) checkMaps(dependencies);
  const locales = fs.readdirSync(path.join(context.appOutDir, 'locales')).filter(name => name.endsWith('.pak'));
  const expectedLocales = ['uk.pak', 'ru.pak', 'en-US.pak'];
  if (locales.length !== expectedLocales.length || expectedLocales.some(name => !locales.includes(name))) {
    throw new Error('Windows package must contain exactly the Ukrainian, Russian and English Electron locales');
  }

};
