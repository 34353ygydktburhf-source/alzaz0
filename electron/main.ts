import fs from "node:fs";
import path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { DesktopStorageManager, type BackupReason } from "./storage.js";

let mainWindow: BrowserWindow | null = null;
let pendingExitCount = 0;

// Prevent GPU compositor freezes on certain Windows drivers / portable environments
app.disableHardwareAcceleration();

function createMainWindow(storage: DesktopStorageManager) {
  const healthLogPath = path.join(app.getPath("userData"), "renderer-health.log");
  const logRendererHealth = (event: string) => {
    try {
      fs.appendFileSync(healthLogPath, `${new Date().toISOString()} ${event}\n`, "utf8");
    } catch (error) {
      console.error("Failed to write renderer health log.", error);
    }
  };

  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, "livcashier-icon.png")
    : path.join(process.cwd(), "public", "livcashier-icon.png");

  const win = new BrowserWindow({
    show: false,
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: "LIV Cashier",
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  logRendererHealth("window-created acceleration=disabled");
  win.on("unresponsive", () => logRendererHealth("renderer-unresponsive"));
  win.on("responsive", () => logRendererHealth("renderer-responsive"));
  win.webContents.on("render-process-gone", (_event, details) => {
    logRendererHealth(
      `renderer-process-gone reason=${details.reason} exitCode=${details.exitCode}`,
    );
  });

  win.once("ready-to-show", () => {
    win.show();
    win.focus();
  });

  // Block closing the Windows app if there are pending held invoices / unresolved actions
  win.on("close", (e) => {
    if (pendingExitCount > 0) {
      e.preventDefault();
      dialog.showMessageBoxSync(win, {
        type: "warning",
        title: "لا يمكن إغلاق النظام حالياً",
        message: `يوجد ${pendingExitCount} فاتورة معلقة أو إجراء غير مكتمل في نقطة البيع.`,
        detail: "يرجى استئناف الفواتير المعلقة أو حسمها وإغلاق الوردية قبل إغلاق التطبيق.",
        buttons: ["العودة للنظام"],
      });
      return;
    }
    const latest = storage.loadStoreData();
    if (latest) {
      storage.saveBackup(latest, "manual");
    }
  });

  const devUrl = process.env["VITE_DEV_SERVER_URL"];
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    const indexHtml = path.join(process.cwd(), "dist-desktop", "desktop.html");
    const packagedHtml = path.join(__dirname, "..", "dist-desktop", "desktop.html");
    void win.loadFile(app.isPackaged ? packagedHtml : indexHtml);
  }

  mainWindow = win;
}

void app.whenReady().then(() => {
  const storage = new DesktopStorageManager(app.getPath("userData"));

  ipcMain.handle("liv:load-store", () => storage.loadStoreData());
  ipcMain.handle("liv:save-store", (_e, snapshot: Record<string, string>) =>
    storage.saveStoreData(snapshot),
  );
  ipcMain.on("liv:save-store-sync", (e, snapshot: Record<string, string>) => {
    e.returnValue = storage.saveStoreData(snapshot);
  });
  ipcMain.handle("liv:save-backup", (_e, snapshot: Record<string, string>, reason: BackupReason) =>
    storage.saveBackup(snapshot, reason),
  );
  ipcMain.handle("liv:get-backup-dir", () => storage.getBackupDir());
  ipcMain.handle("liv:choose-backup-dir", async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: "اختر مجلد حفظ النسخة الاحتياطية",
      properties: ["openDirectory", "createDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return storage.setBackupDir(res.filePaths[0]);
  });
  ipcMain.handle("liv:list-backups", () => storage.listBackups());
  ipcMain.handle("liv:restore-backup", (_e, filePath: string) => storage.restoreBackup(filePath));
  ipcMain.on("liv:pending-exit", (_e, count: number) => {
    pendingExitCount = Number(count) || 0;
  });
  ipcMain.handle("liv:open-external", async (_e, appUrl: string, webUrl: string) => {
    try {
      await shell.openExternal(appUrl);
      return { ok: true };
    } catch {
      try {
        await shell.openExternal(webUrl);
        return { ok: true };
      } catch {
        return { ok: false };
      }
    }
  });

  createMainWindow(storage);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow(storage);
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
