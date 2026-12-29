const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn } = require('child_process');
const readline = require('readline');
const path = require('path');
const fs = require('fs');

let win, engine, seq = 0;
const pending = new Map();

function startEngine() {
  const child = app.isPackaged
    ? spawn(path.join(process.resourcesPath, 'engine', 'engine.exe'), [], { windowsHide: true })
    : spawn(process.platform === 'win32' ? 'python' : 'python3', [path.join(__dirname, 'engine', 'engine.py')]);
  engine = child;
  const fail = msg => {
    if (engine !== child) return;
    engine = null;
    pending.forEach(p => p.reject(new Error(msg)));
    pending.clear();
  };
  child.on('error', e => fail('CBS motoru başlatılamadı: ' + e.message));
  child.on('exit', () => fail('CBS motoru kapandı.'));
  child.stdin.on('error', () => {});
  child.stderr.on('data', d => win?.webContents.send('log', String(d)));
  readline.createInterface({ input: child.stdout }).on('line', line => {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    m.ok ? p.resolve(m.result) : p.reject(new Error(m.error));
  });
}

ipcMain.handle('engine', (_, cmd, args) => new Promise((resolve, reject) => {
  if (!engine) startEngine();
  const id = ++seq;
  pending.set(id, { resolve, reject });
  engine.stdin.write(JSON.stringify({ id, cmd, args }) + '\n');
}));
ipcMain.handle('cancel', () => engine?.kill());

const filters = [{ name: 'OsGis Projesi', extensions: ['osgis'] }];
ipcMain.handle('openData', async () => (await dialog.showOpenDialog(win, {
  properties: ['openFile', 'multiSelections'],
  filters: [{ name: 'CBS verisi', extensions: ['tif', 'tiff', 'img', 'asc', 'dem', 'shp', 'geojson', 'json', 'gpkg', 'kml', 'gml', 'dxf'] }]
})).filePaths);
ipcMain.handle('save', async (_, text, current) => {
  const file = current || (await dialog.showSaveDialog(win, { filters })).filePath;
  if (file) fs.writeFileSync(file, text, 'utf8');
  return file;
});
ipcMain.handle('png', async (_, rect) => {
  const image = await win.webContents.capturePage(rect);
  const { filePath } = await dialog.showSaveDialog(win, { defaultPath: 'harita.png' });
  if (filePath) fs.writeFileSync(filePath, image.toPNG());
});
ipcMain.handle('capture', async (_, rect) => (await win.webContents.capturePage(rect)).toDataURL());
ipcMain.handle('pdf', async (_, svg, w, h) => {
  const { filePath } = await dialog.showSaveDialog(win, { defaultPath: 'harita.pdf' });
  if (!filePath) return;
  const temp = path.join(app.getPath('temp'), 'osgis-sayfa.html');
  fs.writeFileSync(temp, `<meta charset="utf-8"><style>@page{size:${w}mm ${h}mm;margin:0}body{margin:0}svg{display:block}</style>${svg}`);
  const page = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    await page.loadFile(temp);
    fs.writeFileSync(filePath, await page.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true }));
  } finally { page.destroy(); }
});
ipcMain.handle('open', async () => {
  const [file] = (await dialog.showOpenDialog(win, { filters })).filePaths;
  return file ? { file, text: fs.readFileSync(file, 'utf8') } : null;
});

app.whenReady().then(() => {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 650, backgroundColor: '#1d2024',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.setMenuBarVisibility(false);
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile('renderer/index.html');
  startEngine();
});
app.on('window-all-closed', () => { engine?.kill(); app.quit(); });
