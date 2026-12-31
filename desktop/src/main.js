/**
 * Obscyro on the desktop.
 *
 * A window on the same Studio as the site: one product, always the current
 * version, nothing to keep in step. The page is given no bridge to the
 * computer: no preload, no Node, a sandboxed process.
 */

const { app, BrowserWindow, Menu, nativeTheme, net, screen, session, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const { HOME, isOurs, mayAsk, openAt, whereTo } = require("./policy");
const { createUpdater } = require("./update");

const OFFLINE = path.join(__dirname, "offline.html");
let win = null;
let updater = null;
let shuttingDown = false;

const kept = () => path.join(app.getPath("userData"), "window.json");
const readKept = () => {
  try {
    return JSON.parse(fs.readFileSync(kept(), "utf8"));
  } catch {
    return null;
  }
};

/** The key the Studio in the window signs its requests with; null when nobody is signed in. */
async function keyInWindow() {
  const page = win?.webContents;
  if (!page || !isOurs(page.getURL())) return null;
  const key = await page.executeJavaScript('window.localStorage.getItem("obs_api_key")');
  return typeof key === "string" && /^[\x21-\x7e]{1,200}$/.test(key) ? key : null;
}

const lookForUpdate = () => void keyInWindow().then((key) => updater.look(key)).catch(() => undefined);

/** A newer version goes in once the window is closed, without a question. */
function installOnQuit() {
  if (shuttingDown) return; // Windows would cut the installer halfway.
  const file = updater?.take();
  if (file) spawn(file, ["--updated", "/S"], { detached: true, stdio: "ignore" }).on("error", () => undefined).unref();
}

/** Leaves the window only for a site opened in the person's own browser. */
function elsewhere(url) {
  if (whereTo(url) === "browser") void shell.openExternal(url);
}

function open() {
  const last = readKept();
  win = new BrowserWindow({
    ...openAt(last, screen.getAllDisplays().map((d) => d.workArea)),
    minWidth: 900,
    minHeight: 600,
    title: "Obscyro",
    backgroundColor: "#080a09",
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false },
  });
  if (last?.maximized) win.maximize();
  win.once("ready-to-show", () => win?.show());
  win.on("close", () => {
    try {
      fs.writeFileSync(kept(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
    } catch {
      // The place of the window is a comfort: not being able to keep it stops nothing.
    }
  });
  win.on("session-end", () => { shuttingDown = true; });
  win.on("closed", () => { win = null; });

  const page = win.webContents;
  const start = () => void page.loadURL(HOME).catch(() => undefined); // a failure is told by did-fail-load
  // Our own pages that ask for a new tab open here; there are no tabs.
  page.setWindowOpenHandler(({ url }) => {
    if (whereTo(url) === "stay") void page.loadURL(url).catch(() => undefined);
    else if (whereTo(url) === "home") start();
    else elsewhere(url);
    return { action: "deny" };
  });
  const leave = (e) => {
    if (whereTo(e.url) === "stay") return;
    e.preventDefault();
    if (whereTo(e.url) === "home") start();
    else elsewhere(e.url);
  };
  // A link inside the page changes the address without a load, so it cannot be
  // stopped, only sent back.
  page.on("did-navigate-in-page", (_e, url, main) => {
    if (!main || whereTo(url) === "stay") return;
    start();
    elsewhere(url);
  });
  // The site's own menu and footer lead to pages that are not here.
  page.on("did-navigate", () => void page.insertCSS("[data-site-chrome]{display:none!important}").catch(() => undefined));
  page.on("will-navigate", leave);
  page.on("will-redirect", (e) => { if (e.isMainFrame) leave(e); });
  page.on("will-attach-webview", (e) => e.preventDefault());
  // -3 is a load the person or the page itself replaced by another.
  page.on("did-fail-load", (_e, code, _text, url, main) => {
    if (main && code !== -3 && isOurs(url)) void win?.loadFile(OFFLINE);
  });
  page.on("render-process-gone", (_e, d) => { if (d.reason !== "clean-exit") start(); });

  start();
}

function menu() {
  const go = (fn) => () => { if (win) fn(win.webContents); };
  return Menu.buildFromTemplate([
    { label: "File", submenu: [{ label: "Home", accelerator: "Alt+Home", click: go((p) => void p.loadURL(HOME).catch(() => undefined)) }, { type: "separator" }, { role: "quit" }] },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { label: "Back", accelerator: "Alt+Left", click: go((p) => p.navigationHistory.goBack()) },
        { label: "Forward", accelerator: "Alt+Right", click: go((p) => p.navigationHistory.goForward()) },
        { role: "reload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { role: "togglefullscreen" },
      ],
    },
  ]);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (!win) return open();
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on("window-all-closed", () => app.quit());
  void app.whenReady().then(() => {
    app.setAppUserModelId("com.obscyro.desktop");
    nativeTheme.themeSource = "dark";
    const s = session.defaultSession;
    s.setPermissionRequestHandler((page, permission, answer, d) => answer(mayAsk(permission, d.requestingUrl ?? page.getURL())));
    s.setPermissionCheckHandler((_page, permission, origin) => mayAsk(permission, origin));
    Menu.setApplicationMenu(menu());
    updater = createUpdater({
      api: require("../package.json").api,
      mine: app.getVersion(),
      dir: path.join(app.getPath("userData"), "update"),
      fetch: (url, init) => net.fetch(url, { ...init, credentials: "omit", cache: "no-store" }),
    });
    open();
    setTimeout(lookForUpdate, 15_000);
    setInterval(lookForUpdate, 60 * 60_000);
  });
  app.on("will-quit", installOnQuit);
}
