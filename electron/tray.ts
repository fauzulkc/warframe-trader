import { app, Tray, Menu, nativeImage, nativeTheme, BrowserWindow, Notification } from 'electron';
import { execFile } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

// The tray icon is a monochrome crystal like Windows' own tray icons: dark ink on a light taskbar, white
// on a dark one, with a gold dot while trade alerts wait. All of them come from scripts/make-icons.mjs.

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Bundled icons: next to the exe once packaged, in the repo's assets while developing. */
export function iconPath(name: string): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icons', name)
    : path.join(__dirname, '..', 'assets', 'icons', name);
}

const PAGES: { id: string; label: string }[] = [
  { id: 'dashboard', label: 'Overview' },
  { id: 'trades', label: 'Trades' },
  { id: 'platinum-sales', label: 'Platinum Sales' },
  { id: 'baro-kiosk', label: 'Baro Kiosk' },
  { id: 'explore', label: 'Explore' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'settings', label: 'Settings' }
];

class TrayManager {
  private tray: Tray | null = null;
  private mainWindow: BrowserWindow | null = null;
  private lightTaskbar = false;
  private alertCount = 0;
  private status = 'Watching for screenshots and trades';

  public init(window: BrowserWindow) {
    this.mainWindow = window;
    this.tray = new Tray(this.trayImage());
    this.tray.on('click', () => this.toggleWindow());
    this.tray.on('double-click', () => this.showWindow());
    this.refresh();

    // The taskbar has its own light/dark setting on Windows; re-read it whenever the system theme changes.
    this.readTaskbarTheme();
    nativeTheme.on('updated', () => this.readTaskbarTheme());
  }

  /** Trade alerts waiting: shown as a gold dot on the icon and a line in the menu. */
  public setAlertCount(count: number) {
    this.alertCount = Math.max(0, count);
    this.refresh();
  }

  /** The greyed line under the lead item that says what the app is doing. */
  public setStatus(text: string) {
    this.status = text;
    this.refresh();
  }

  private refresh() {
    if (!this.tray) return;
    this.tray.setImage(this.trayImage());
    this.tray.setToolTip(
      this.alertCount > 0
        ? `Warframe Trader · ${this.alertCount} trade alert${this.alertCount === 1 ? '' : 's'}`
        : 'Warframe Trader'
    );
    this.tray.setContextMenu(this.buildMenu());
  }

  private buildMenu(): Menu {
    const alerts = this.alertCount;
    return Menu.buildFromTemplate([
      {
        label: 'Open Warframe Trader',
        icon: nativeImage.createFromPath(iconPath('app.png')).resize({ width: 16, height: 16 }),
        click: () => this.showWindow()
      },
      { label: this.status, enabled: false },
      { type: 'separator' },
      {
        label: alerts > 0 ? `Trade alerts (${alerts})` : 'No trade alerts',
        enabled: alerts > 0,
        click: () => {
          this.navigate('trades');
          this.setAlertCount(0);
        }
      },
      {
        label: 'Go to',
        submenu: PAGES.map(page => ({ label: page.label, click: () => this.navigate(page.id) }))
      },
      { type: 'separator' },
      {
        label: 'Start with Windows',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: item => app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] })
      },
      { label: 'Hide to tray', enabled: Boolean(this.mainWindow?.isVisible()), click: () => this.hideWindow() },
      { type: 'separator' },
      { label: 'Quit Warframe Trader', click: () => app.quit() }
    ]);
  }

  private trayImage(): Electron.NativeImage {
    const theme = this.lightTaskbar ? 'light' : 'dark';
    return nativeImage.createFromPath(iconPath(`tray-${theme}${this.alertCount > 0 ? '-alert' : ''}.png`));
  }

  private readTaskbarTheme() {
    if (process.platform !== 'win32') {
      this.lightTaskbar = !nativeTheme.shouldUseDarkColors;
      this.refresh();
      return;
    }
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
    execFile('reg', ['query', key, '/v', 'SystemUsesLightTheme'], { windowsHide: true }, (err, stdout) => {
      const light = !err && /SystemUsesLightTheme\s+REG_DWORD\s+0x1/.test(stdout);
      if (light !== this.lightTaskbar) {
        this.lightTaskbar = light;
        this.refresh();
      }
    });
  }

  private navigate(view: string) {
    this.showWindow();
    this.mainWindow?.webContents.send('navigate-to', view);
  }

  public notify(title: string, body: string, onClickNavigate?: string) {
    if (!Notification.isSupported()) return;

    const notification = new Notification({
      title,
      body,
      icon: iconPath('app.png'),
      silent: false
    });

    notification.on('click', () => {
      if (onClickNavigate) this.navigate(onClickNavigate);
      else this.showWindow();
    });

    notification.show();
  }

  public toggleWindow() {
    if (!this.mainWindow) return;
    if (this.mainWindow.isVisible() && this.mainWindow.isFocused()) {
      this.hideWindow();
    } else {
      this.showWindow();
    }
  }

  public showWindow() {
    if (!this.mainWindow) return;
    if (this.mainWindow.isMinimized()) this.mainWindow.restore();
    this.mainWindow.show();
    this.mainWindow.focus();
    this.refresh();
  }

  public hideWindow() {
    if (!this.mainWindow) return;
    this.mainWindow.hide();
    this.refresh();
  }
}

export const trayManager = new TrayManager();
