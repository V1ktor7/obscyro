/**
 * What the window may do. Kept apart from Electron so that it can be tested.
 *
 * The page runs without any access to the computer. The only thing left to
 * decide is where it may go and what it may ask for: Obscyro stays in the
 * window, everything else on the web opens in the person's own browser. That
 * includes the public site: its pages and its documentation are not the app.
 */

const HOME = "https://www.obscyro.com/studio";
const OURS = new Set(["https://www.obscyro.com", "https://obscyro.com"]);

const parse = (url) => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

/** By whole origin: "obscyro.com.example.org" and plain http are not ours. */
const isOurs = (url) => OURS.has(parse(url)?.origin);

/**
 * "stay" in the window for the Studio and its sign-in, "home" for the front
 * page (where signing out leads), "browser" for any other page, "refuse" for
 * file:, javascript: and any program link.
 */
function whereTo(url) {
  if (isOurs(url)) {
    const at = parse(url).pathname;
    if (/^\/(studio|sign-in)(\/|$)/.test(at)) return "stay";
    if (at === "/") return "home";
  }
  const p = parse(url)?.protocol;
  return p === "https:" || p === "http:" || p === "mailto:" ? "browser" : "refuse";
}

/** The page copies a key or an address, takes the full screen, and nothing more: no camera, microphone, location or reading of the clipboard. */
const mayAsk = (permission, url) => ["clipboard-sanitized-write", "fullscreen"].includes(permission) && isOurs(url);

/** The size and place to open at: the last ones, unless that screen is no longer there. */
function openAt(kept, areas) {
  const fresh = { width: 1360, height: 860 };
  const n = (v) => Number.isFinite(v);
  if (!kept || !n(kept.width) || !n(kept.height)) return fresh;
  const size = { width: Math.max(900, Math.round(kept.width)), height: Math.max(600, Math.round(kept.height)) };
  if (!n(kept.x) || !n(kept.y)) return size;
  // The title bar has to be reachable, or the window cannot be moved back.
  const seen = areas.some((a) => kept.x + 100 < a.x + a.width && kept.x + size.width - 100 > a.x && kept.y >= a.y - 10 && kept.y + 40 < a.y + a.height);
  return seen ? { ...size, x: Math.round(kept.x), y: Math.round(kept.y) } : size;
}

module.exports = { HOME, isOurs, whereTo, mayAsk, openAt };
