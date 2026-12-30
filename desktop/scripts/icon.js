/** Draws the site's own icon as the 512 px image the installer needs: `npm run icon`. */
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

app.disableHardwareAcceleration();
app.commandLine.appendSwitch("force-device-scale-factor", "1");
void app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, "../../frontend/app/icon.svg"), "utf8").replace(/width="32" height="32">/, 'width="512" height="512">');
  const w = new BrowserWindow({ width: 512, height: 512, useContentSize: true, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await w.loadURL(`data:text/html,${encodeURIComponent(`<style>*{margin:0}body{background:transparent;overflow:hidden}svg{display:block}</style>${svg}`)}`);
  await new Promise((r) => setTimeout(r, 500));
  const image = await w.webContents.capturePage();
  fs.writeFileSync(path.join(__dirname, "../build-resources/icon.png"), image.resize({ width: 512, height: 512 }).toPNG());
  app.quit();
});
