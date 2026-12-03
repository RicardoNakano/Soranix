// Used by build-mac-linux.yml: runs the install step of Soranix's updater (mac-linux.js) on a built package.
//   node scripts/update-test.js <package> <program it must replace>
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const [pkg, program] = process.argv.slice(2).map(p => path.resolve(p));
const dir = fs.mkdtempSync(path.join(os.homedir(), 'update-test-'));
// the parts of Electron mac-linux.js asks for while it loads
const app = { getPath: () => dir, on() {}, whenReady: () => new Promise(() => {}), isPackaged: true, commandLine: { hasSwitch: () => false } };
const load = Module._load;
Module._load = (id, ...rest) => (id === 'electron' ? { app, clipboard: {} } : load(id, ...rest));
if (pkg.endsWith('.AppImage')) process.env.APPIMAGE = program; else delete process.env.APPIMAGE;
process.execPath = program;

(async () => {
  const { install, pickAsset } = require('../mac-linux.js');
  const digest = 'sha256:' + '0'.repeat(64);
  const names = ['Soranix-9.9.9.msi', 'Soranix-9.9.9-arm64.dmg', 'Soranix-9.9.9-x64.dmg', 'Soranix-9.9.9-x86_64.AppImage', 'soranix_9.9.9_amd64.deb'];
  const picked = pickAsset(names.map(name => ({ name, digest })))?.name;
  if (path.extname(picked || '') !== path.extname(pkg)) throw new Error('would download ' + picked);
  const file = path.join(dir, path.basename(pkg));
  fs.copyFileSync(pkg, file);
  const before = fs.statSync(program).ino;
  await install(file);
  fs.accessSync(program, fs.constants.X_OK);
  if (fs.statSync(program).ino === before) throw new Error('the program was not replaced');
  if (fs.existsSync(file)) throw new Error('the download was left behind');
  console.log('works: update with', picked);
  fs.rmSync(dir, { recursive: true, force: true });
})().catch(e => { console.log('::error::update: ' + e.message); process.exit(1); });
