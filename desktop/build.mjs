// Fabrique le zip Windows : node build.mjs [dossier de sortie]
// (choisir un dossier au chemin court : Windows limite la longueur des chemins)
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const root = path.join(here, '..');
const out = path.resolve(process.argv[2] ?? path.join(here, 'out'));
const src = path.join(out, 'src');
const web = path.join(src, 'web');
const { version } = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));

// 1. l'app web, sans ce qui ne sert qu'au site
execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: root, stdio: 'inherit' });
fs.rmSync(src, { recursive: true, force: true });
fs.cpSync(path.join(root, 'dist'), web, { recursive: true, filter: (f) => !/(sw|workbox-\w+)\.js$|\.webmanifest$/.test(f) });

// 2. les polices, pour marcher sans Internet
const fonts = [
  ['Inter', 'inter', 'inter-latin-wght-normal.woff2', 'font-weight: 100 900;'],
  ['Archivo', 'archivo', 'archivo-latin-wdth-normal.woff2', 'font-weight: 100 900; font-stretch: 62% 125%;'],
];
fs.mkdirSync(path.join(web, 'fonts'), { recursive: true });
let css = '';
for (const [family, pkg, file, axes] of fonts) {
  const dir = path.join(here, 'node_modules/@fontsource-variable', pkg);
  fs.copyFileSync(path.join(dir, 'files', file), path.join(web, 'fonts', file));
  fs.copyFileSync(path.join(dir, 'LICENSE'), path.join(web, 'fonts', `LICENSE-${pkg}.txt`));
  css += `@font-face { font-family: '${family}'; font-style: normal; ${axes} src: url('${file}') format('woff2'); }\n`;
}
fs.writeFileSync(path.join(web, 'fonts/fonts.css'), css);
const index = path.join(web, 'index.html');
const html = fs.readFileSync(index, 'utf8')
  .replace(/\s*<link rel="(?:preconnect|manifest)"[^>]*>/g, '')
  .replace(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>/, '<link href="./fonts/fonts.css" rel="stylesheet" />');
if (/https?:\/\//.test(html)) throw new Error('index.html dépend encore d’Internet');
fs.writeFileSync(index, html);

// 3. le logiciel
for (const f of ['main.cjs', 'icon.ico']) fs.copyFileSync(path.join(here, f), path.join(src, f));
// « Multipiste », l'ancien nom, désigne le dossier de Windows où sont les morceaux et les kits : ne pas le changer
fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'multipiste', productName: 'Multipiste', version, main: 'main.cjs' }));
const electronVersion = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')).devDependencies.electron;
const [made] = await packager({
  dir: src, out: path.join(out, 'app'), overwrite: true, platform: 'win32', arch: 'x64', electronVersion,
  name: 'SiKos', executableName: 'SiKos', icon: path.join(here, 'icon.ico'), asar: true, prune: false,
  win32metadata: { ProductName: 'SiK.os', FileDescription: 'SiK.os' },
});
const final = path.join(out, 'SiKos');
fs.rmSync(final, { recursive: true, force: true });
fs.renameSync(made, final);
// seules les langues utiles : le zip est plus léger
for (const f of fs.readdirSync(path.join(final, 'locales'))) if (!/^(fr|en-US)\.pak$/.test(f)) fs.rmSync(path.join(final, 'locales', f));
fs.copyFileSync(path.join(here, 'LISEZ-MOI.txt'), path.join(final, 'LISEZ-MOI.txt'));

// 4. le zip (tar est fourni avec Windows)
const zip = path.join(out, `SiKos-v.${version.replace(/(\.0)+$/, '')}.zip`);
fs.rmSync(zip, { force: true });
execFileSync(path.join(process.env.SystemRoot, 'System32/tar.exe'), ['-a', '-c', '-f', zip, '-C', out, 'SiKos'], { stdio: 'inherit' });
console.log(zip, (fs.statSync(zip).size / 1e6).toFixed(0) + ' Mo');
