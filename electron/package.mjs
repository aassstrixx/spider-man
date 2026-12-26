// Builds the Windows package: release/BrokenDimension-windows-x64.zip, a folder
// to unpack with BrokenDimension.exe in it. Run with `npm run package:win`.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { packager } from '@electron/packager';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const release = path.join(root, 'release');
const stage = path.join(release, 'stage');
const NAME = 'BrokenDimension';
const node = (script, ...args) => execFileSync(process.execPath, [script, ...args], { cwd: root, stdio: 'inherit' });

rmSync(release, { recursive: true, force: true });
node(require.resolve('typescript/bin/tsc'), '--noEmit');
node(path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', path.join(stage, 'app'), '--emptyOutDir');

const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const file of ['main.cjs', 'preload.cjs']) cpSync(path.join(root, 'electron', file), path.join(stage, file));
writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: 'broken-dimension', productName: NAME, version, main: 'main.cjs' }, null, 2));
// data files go beside the program, outside its archive, where they can be added to
const data = path.join(stage, 'app', 'data'), aside = path.join(release, 'data');
if (existsSync(data)) renameSync(data, aside);

const [built] = await packager({
  dir: stage, out: release, platform: 'win32', arch: 'x64', name: NAME, executableName: NAME, overwrite: true, asar: true, prune: false,
  electronVersion: require('electron/package.json').version,
  icon: path.join(root, 'electron', 'icon.ico'),
  win32metadata: { CompanyName: 'The Broken Dimension', ProductName: 'The Broken Dimension', FileDescription: 'The Broken Dimension' },
});
const folder = path.join(release, NAME);
renameSync(built, folder);
rmSync(stage, { recursive: true, force: true });

// Chromium's own menus exist in some fifty languages; keep the two that can show
const locales = path.join(folder, 'locales');
for (const file of readdirSync(locales)) if (!['ru.pak', 'en-US.pak'].includes(file)) rmSync(path.join(locales, file));
if (existsSync(aside)) renameSync(aside, path.join(folder, 'data'));
else mkdirSync(path.join(folder, 'data'));
// with a byte-order mark and Windows line ends, so that Notepad shows the Russian
const readme = readFileSync(path.join(root, 'electron', 'README.ru.txt'), 'utf8');
writeFileSync(path.join(folder, 'README.txt'), '\ufeff' + readme.replace(/\r?\n/g, '\r\n'));

const zip = `${NAME}-windows-x64.zip`;
if (process.platform === 'win32') execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${NAME}' -DestinationPath '${zip}'`], { cwd: release, stdio: 'inherit' });
else execFileSync('zip', ['-r', '-q', '-9', zip, NAME], { cwd: release, stdio: 'inherit' });
console.log(`release/${zip}  ${(statSync(path.join(release, zip)).size / 1048576).toFixed(1)} MiB`);
