// SiK.os pour Windows : affiche l'app (dossier « web ») dans sa propre fenêtre, sans navigateur ni Internet.
const { app, BrowserWindow, Menu, dialog, net, protocol, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const WEB = path.join(__dirname, 'web');
const HOME = 'app://multipiste/'; // ancien nom de l'app : ne pas le changer, les morceaux sont rangés sous cette adresse

// adresse fixe et « sûre » : nécessaire pour le micro, l'AudioWorklet et pour garder les morceaux
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 940, minWidth: 900, minHeight: 600, show: false,
    title: 'SiK.os', backgroundColor: '#050507', icon: path.join(__dirname, 'icon.ico'),
    webPreferences: {
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false, // l'enregistrement continue si la fenêtre est réduite
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.on('closed', () => { win = null; });
  // Fermeture : la page garde le morceau et joue l'extinction, puis la fenêtre se ferme.
  // Rien n'est retenu si la page ne répond pas, ni quand Windows s'éteint.
  const w = win; let step = 0; let ending = false; // step : 0 ouvert, 1 extinction en cours, 2 on peut fermer
  const ask = (js, ms, other) => Promise.race([w.webContents.executeJavaScript(js, true).catch(() => other), new Promise((r) => { setTimeout(r, ms, other); })]);
  w.on('query-session-end', () => { ending = true; setTimeout(() => { ending = false; }, 30000); ask('window.sikos?.save().then(() => true)', 4000); });
  w.on('close', (e) => {
    if (step === 2 || ending || w.webContents.isCrashed()) return;
    e.preventDefault();
    // deuxième clic sur la croix : on passe l'animation (la sauvegarde, elle, se termine toujours)
    if (step) { ask(`dispatchEvent(new Event('pointerdown', { cancelable: true })) || true`, 1500, null).then((r) => { if (r === null && !w.isDestroyed()) { step = 2; w.close(); } }); return; }
    step = 1;
    (async () => {
      const rec = await ask('!!window.sikos?.recording()', 800, null); // null : la page ne répond pas
      const quick = w.isMinimized() || !w.isVisible();
      await ask(`window.sikos?.close(${quick})`, rec ? 20000 : rec === null ? 1700 : 13000); // une longue prise a le temps d'être écrite
      step = 2; if (!w.isDestroyed()) w.close();
    })();
  });
  // la fenêtre ne sort jamais de l'app
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => { if (!e.url.startsWith(HOME)) e.preventDefault(); });
  // F11 : plein écran
  win.webContents.on('before-input-event', (e, k) => {
    if (k.type === 'keyDown' && k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
  });
  win.loadURL(HOME);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    protocol.handle('app', (req) => {
      const u = new URL(req.url);
      const file = path.normalize(path.join(WEB, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname)));
      if (u.host !== 'multipiste' || !file.startsWith(WEB + path.sep)) return new Response('', { status: 404 });
      return net.fetch(pathToFileURL(file).toString()).catch(() => new Response('', { status: 404 }));
    });
    // carte son, choix de la sortie, fichiers et contrôleurs MIDI : autorisés pour l'app seulement
    const allowed = new Set(['media', 'speaker-selection', 'fileSystem', 'midi', 'midiSysex']);
    const ours = (url) => typeof url === 'string' && url.startsWith('app://multipiste');
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(allowed.has(perm) && ours(d.requestingUrl || wc?.getURL())));
    session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => allowed.has(perm) && ours(origin || wc?.getURL()));
    // les exports vont directement dans Téléchargements, sans écraser un fichier du même nom
    session.defaultSession.on('will-download', (e, item) => {
      const dir = app.getPath('downloads');
      const { name, ext } = path.parse(item.getFilename());
      let file = path.join(dir, name + ext);
      for (let i = 2; fs.existsSync(file); i++) file = path.join(dir, `${name} (${i})${ext}`);
      item.setSavePath(file);
    });
    // dossiers refusés par le moteur (Documents ou Téléchargements en entier, dossiers de Windows…) : le dire
    session.defaultSession.on('file-system-access-restricted', async (e, d, cb) => {
      const r = await dialog.showMessageBox(win, {
        type: 'info', title: 'SiK.os', noLink: true, cancelId: 1, defaultId: 0,
        message: 'Windows protège ce dossier : choisis-en un autre.',
        detail: 'Le plus simple : dans « Documents » ou « Musique », crée un nouveau dossier pour ton morceau, puis sélectionne-le.',
        buttons: ['Choisir un autre dossier', 'Annuler'],
      });
      cb(r.response === 0 ? 'tryAgain' : 'deny');
    });
    Menu.setApplicationMenu(null);
    createWindow();
  }).catch((e) => { dialog.showErrorBox('SiK.os', String(e?.message ?? e)); app.quit(); });
}
