const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { createUpdater, isNewer, offerOf } = require("./update");

const BYTES = Buffer.from("MZ the next version");
const sha256 = createHash("sha256").update(BYTES).digest("hex");
const next = { version: "0.3.0", size: BYTES.length, sha256 };

function setup(t, { installer = next, bytes = BYTES, status = 200 } = {}) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "obs-")), "update");
  t.after(() => fs.rmSync(path.dirname(dir), { recursive: true, force: true }));
  const served = { installer, bytes, status };
  const asked = [];
  const fetch = async (url, init) => {
    asked.push({ url, init });
    return url.endsWith("/installer") ? new Response(served.bytes, { status: served.status }) : new Response(JSON.stringify({ installer: served.installer }), { status: served.status });
  };
  return { u: createUpdater({ api: "https://api.example.org", mine: "0.2.0", dir, fetch }), asked, served, dir };
}

test("only a later version counts, by number and not by letters", () => {
  assert.equal(isNewer("0.10.0", "0.9.9"), true);
  assert.equal(isNewer("1.0.0", "0.9.9"), true);
  for (const v of ["0.2.0", "0.1.9", "9", "0.3.0-x", "../0.3.0", ""]) assert.equal(isNewer(v, "0.2.0"), false, v);
  assert.equal(offerOf({ installer: { ...next, sha256: "x" } }, "0.2.0"), null);
  assert.equal(offerOf({ installer: null }, "0.2.0"), null);
});

test("fetches the newer version once, with the person's key, and hands it over once", async (t) => {
  const { u, asked } = setup(t);
  await u.look("k");
  await u.look("k");
  assert.equal(asked.filter((a) => a.url.endsWith("/installer")).length, 1);
  for (const a of asked) {
    assert.ok(a.url.startsWith("https://api.example.org/v1/desktop-app"));
    assert.deepEqual(a.init, { headers: { Authorization: "Bearer k" }, redirect: "error" });
  }
  assert.deepEqual(fs.readFileSync(u.take()), BYTES);
  assert.equal(u.take(), null);
});

test("asks nothing while nobody is signed in", async (t) => {
  const { u, asked } = setup(t);
  await u.look(null);
  assert.equal(asked.length, 0);
});

test("a file that is not the one announced is never installed", async (t) => {
  for (const bytes of [Buffer.from("MZ the next versioX"), Buffer.from("MZ"), Buffer.concat([BYTES, BYTES])]) {
    const { u } = setup(t, { bytes });
    await assert.rejects(u.look("k"));
    assert.equal(u.take(), null);
  }
});

test("a file changed while it waited is not installed", async (t) => {
  const { u, dir } = setup(t);
  await u.look("k");
  fs.writeFileSync(path.join(dir, "Obscyro-Setup-0.3.0.exe"), "MZ something else!!");
  assert.equal(u.take(), null);
});

test("an access taken back stops an update already fetched", async (t) => {
  const { u, served, dir } = setup(t);
  await u.look("k");
  served.installer = null;
  await u.look("k");
  assert.equal(u.take(), null);
  assert.equal(fs.existsSync(dir), false);
});
