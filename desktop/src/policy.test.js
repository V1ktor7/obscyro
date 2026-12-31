const assert = require("node:assert/strict");
const { test } = require("node:test");
const { HOME, mayAsk, openAt, whereTo } = require("./policy");

test("Obscyro stays in the window, other sites open in the browser", () => {
  assert.equal(whereTo(HOME), "stay");
  assert.equal(whereTo("https://obscyro.com/sign-in"), "stay");
  assert.equal(whereTo("https://www.obscyro.com/studio/data?env=x"), "stay");
  assert.equal(whereTo("https://github.com/x"), "browser");
  assert.equal(whereTo("mailto:a@example.org"), "browser");
});

test("the public site is not in the application", () => {
  for (const p of ["docs", "docs/product/analyst", "features/x", "privacy", "app/keys", "studios"]) assert.equal(whereTo(`https://www.obscyro.com/${p}`), "browser", p);
  // Signing out leads to the front page: the application goes to its own start instead.
  assert.equal(whereTo("https://www.obscyro.com/"), "home");
});

test("an address that only looks like ours is not ours", () => {
  for (const u of ["https://www.obscyro.com.example.org/", "https://example.org/www.obscyro.com", "http://www.obscyro.com/", "https://www.obscyro.com@example.org/"]) {
    assert.equal(whereTo(u), "browser", u);
  }
});

test("a link to a file, a script or a program goes nowhere", () => {
  for (const u of ["file:///C:/Windows/System32/calc.exe", "javascript:alert(1)", "ms-settings:privacy", "data:text/html,x", "", "nothing"]) {
    assert.equal(whereTo(u), "refuse", u);
  }
});

test("the page may copy, and ask for nothing else", () => {
  assert.equal(mayAsk("clipboard-sanitized-write", HOME), true);
  assert.equal(mayAsk("fullscreen", HOME), true);
  assert.equal(mayAsk("fullscreen", "https://example.org"), false);
  assert.equal(mayAsk("clipboard-sanitized-write", "https://example.org"), false);
  for (const p of ["media", "geolocation", "clipboard-read", "notifications", "openExternal", "hid", "usb"]) assert.equal(mayAsk(p, HOME), false, p);
});

test("the window comes back where it was, unless that screen is gone", () => {
  const areas = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  assert.deepEqual(openAt({ x: 50, y: 60, width: 1200, height: 800 }, areas), { x: 50, y: 60, width: 1200, height: 800 });
  assert.deepEqual(openAt({ x: 2500, y: 60, width: 1200, height: 800 }, areas), { width: 1200, height: 800 });
  assert.deepEqual(openAt(null, areas), { width: 1360, height: 860 });
  assert.deepEqual(openAt({ width: "a", height: 3 }, areas), { width: 1360, height: 860 });
});
