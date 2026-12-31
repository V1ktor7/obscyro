/**
 * The application keeps itself up to date.
 *
 * The Studio in the window is always the current one; this is about the
 * program around it. A newer version is fetched while the person works, checked,
 * and installed once they close the window: nothing is asked and nothing
 * restarts under them.
 *
 * The installer is private. It is asked for with the key of the person signed in,
 * so an account that lost its access gets no newer version.
 */

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const MAX_SIZE = 300 * 1024 * 1024;

/** Only forward: an older version may have a hole that was closed since. */
function isNewer(offered, mine) {
  if (!VERSION.test(offered) || !VERSION.test(mine)) return false;
  const [a, b] = [offered, mine].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** What the server offers, if it is a newer version described in full. */
function offerOf(answer, mine) {
  const i = answer?.installer;
  const whole = i && typeof i.version === "string" && /^[0-9a-f]{64}$/.test(i.sha256) && Number.isInteger(i.size) && i.size > 0 && i.size <= MAX_SIZE;
  return whole && isNewer(i.version, mine) ? { version: i.version, sha256: i.sha256, size: i.size } : null;
}

const hashOf = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function createUpdater({ api, mine, dir, fetch }) {
  let ready = null;
  let busy = false;

  const isWhole = (offer, file) => {
    try {
      return fs.statSync(file).size === offer.size && hashOf(file) === offer.sha256;
    } catch {
      return false;
    }
  };

  async function get(at, key) {
    // The key goes to our own server only, never on to where it might send us.
    const res = await fetch(`${api}/v1/desktop-app${at}`, { headers: { Authorization: `Bearer ${key}` }, redirect: "error" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  }

  /** Looks once, and leaves the newer version ready to install. Any failure is left for the next look. */
  async function look(key) {
    if (!key || busy) return;
    busy = true;
    try {
      const offer = offerOf(await (await get("", key)).json(), mine);
      if (!offer) {
        // Nothing newer, or no access any more: what was fetched before is not installed.
        ready = null;
        fs.rmSync(dir, { recursive: true, force: true });
        return;
      }
      const file = path.join(dir, `Obscyro-Setup-${offer.version}.exe`);
      if (ready?.sha256 === offer.sha256) return;
      ready = null;
      if (!isWhole(offer, file)) {
        fs.rmSync(dir, { recursive: true, force: true });
        fs.mkdirSync(dir, { recursive: true });
        let got = 0;
        const limit = new Transform({
          transform(b, _enc, next) {
            got += b.length;
            next(got > offer.size ? new Error("Longer than announced.") : null, b);
          },
        });
        await pipeline(Readable.fromWeb((await get("/installer", key)).body), limit, fs.createWriteStream(`${file}.part`));
        if (!isWhole(offer, `${file}.part`)) throw new Error("Not the file announced.");
        fs.renameSync(`${file}.part`, file);
      }
      ready = { ...offer, file };
    } finally {
      busy = false;
    }
  }

  /** The installer to run now, checked again since it has waited on the disk; null when there is none. */
  const take = () => {
    const r = ready;
    ready = null;
    return r && isWhole(r, r.file) ? r.file : null;
  };

  return { look, take };
}

module.exports = { createUpdater, isNewer, offerOf };
