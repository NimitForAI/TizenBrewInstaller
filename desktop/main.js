'use strict';
// TBINSTALLER-1: TizenBrew Installer for macOS.
// One window, one process. The installer service runs inside this process, so quitting the app
// (Cmd+Q, or closing the window) stops everything. No terminal, no browser tab, nothing left behind.

const { app, BrowserWindow, ipcMain, shell, dialog, Menu } = require('electron');
const path = require('path');

const UI_URL = 'http://127.0.0.1:8091/ui/dist/index.html/desktop';
const SIGN_IN_HOSTS = ['account.samsung.com', 'localhost', '127.0.0.1'];

// A second launch focuses this window instead of starting another copy.
if (!app.requestSingleInstanceLock()) {
    app.quit();
    process.exit(0);
}

let mainWindow = null;
let signInWindow = null;
let service = null;

// Packaged: copied into the .app's Resources by electron-builder. Dev (`npm start`): straight from client/.
const SERVICE_DIR = app.isPackaged
    ? path.join(process.resourcesPath, 'service')
    : path.join(__dirname, '..', 'client', 'services', 'tizenbrew-installer-service', 'dist');
const UI_DIR = app.isPackaged
    ? path.join(process.resourcesPath, 'ui')
    : path.join(__dirname, '..', 'client', 'ui', 'dist');

function startService() {
    return new Promise((resolve, reject) => {
        process.env.TBI_EMBEDDED = '1';
        const { onStart } = require(path.join(SERVICE_DIR, 'index.js'));
        service = onStart({ uiDir: UI_DIR, onReady: resolve, onError: reject });
    });
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 520,
        height: 640,
        minWidth: 440,
        minHeight: 520,
        show: false,
        title: 'TizenBrew Installer',
        titleBarStyle: 'hiddenInset',
        trafficLightPosition: { x: 16, y: 18 },
        backgroundColor: '#0b0d12',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    });

    mainWindow.once('ready-to-show', () => mainWindow.show());
    mainWindow.on('closed', () => { mainWindow = null; });

    // window.open from the UI: Samsung sign-in opens as a sheet-like child window; anything else goes to the browser.
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        let host = '';
        try { host = new URL(url).hostname; } catch (_) { }
        if (host === 'account.samsung.com') {
            openSignIn(url);
        } else if (/^https?:/.test(url)) {
            shell.openExternal(url);
        }
        return { action: 'deny' };
    });
    // Never navigate the main window away from the installer.
    mainWindow.webContents.on('will-navigate', (e, url) => {
        if (!url.startsWith('http://127.0.0.1:8091/')) { e.preventDefault(); shell.openExternal(url); }
    });

    mainWindow.loadURL(UI_URL);
}

function openSignIn(url) {
    if (signInWindow) { signInWindow.focus(); return; }
    signInWindow = new BrowserWindow({
        parent: mainWindow,
        width: 480,
        height: 680,
        title: 'Sign in to Samsung Account',
        minimizable: false,
        fullscreenable: false,
        backgroundColor: '#ffffff',
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    // Keep the sign-in window on Samsung's site and the local callback page only.
    signInWindow.webContents.on('will-navigate', (e, next) => {
        try {
            const host = new URL(next).hostname;
            if (!SIGN_IN_HOSTS.includes(host) && !host.endsWith('.samsung.com')) { e.preventDefault(); shell.openExternal(next); }
        } catch (_) { e.preventDefault(); }
    });
    signInWindow.webContents.setWindowOpenHandler(({ url: u }) => { shell.openExternal(u); return { action: 'deny' }; });
    signInWindow.on('closed', () => {
        signInWindow = null;
        if (mainWindow) mainWindow.webContents.send('signin-closed');
    });
    signInWindow.loadURL(url);
}

// The UI calls this once the certificate is saved, then retries the install by itself.
ipcMain.on('signin-done', () => {
    if (signInWindow) signInWindow.close();
    if (mainWindow) mainWindow.focus();
});

app.on('second-instance', () => {
    if (!mainWindow) return createWindow();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
});

// Closing the window quits the app, which stops the service with it.
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { try { service && service.close(); } catch (_) { } });

app.whenReady().then(async () => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'editMenu' },
        { role: 'windowMenu' }
    ]));

    try {
        await startService();
    } catch (e) {
        const busy = e && e.code === 'EADDRINUSE';
        dialog.showErrorBox(
            'TizenBrew Installer can’t start',
            busy
                ? `Port ${e.port || '8091/4794'} is already in use. Quit any other copy of TizenBrew Installer (or a terminal running it) and open the app again.`
                : String(e && e.message || e)
        );
        app.quit();
        return;
    }
    createWindow();
});
