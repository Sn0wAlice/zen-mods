// Shared by the address bar button and the settings page.
// Zen caches this file: after changing it, restart Zen.

import { ContextualIdentityService } from "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs";
import { SelectableProfileService } from "resource:///modules/profiles/SelectableProfileService.sys.mjs";
import { setTimeout } from "resource://gre/modules/Timer.sys.mjs";

// Each container is a full Zen profile in its own folder. They stay out of
// profiles.ini, so they can never become the profile Zen opens by default.
const ROOT = PathUtils.join(
  Services.dirsvc.get("UAppData", Ci.nsIFile).path,
  "sn0walice-containers"
);

const DEFAULTS = {
  outline: 3,
  badge: "bottom",
  proxy: { type: "system", host: "", port: 0 },
  dns: "",
  blockWebrtc: false,
  resistFingerprinting: false,
  httpsOnly: false,
  clearOnQuit: false,
};
const PROXIES = ["system", "http", "socks5"];
const SWITCHES = ["blockWebrtc", "resistFingerprinting", "httpsOnly", "clearOnQuit"];
export const OUTLINES = [2, 3, 6];
export const BADGES = ["bottom", "top", "hidden"];

const starting = new Set();

function isValid(container) {
  const { name, icon, color, outline, badge, proxy, dns } = container;
  return (
    typeof name === "string" &&
    !!name.trim() &&
    !!ContextualIdentityService.getContainerIconURL(icon) &&
    !!ContextualIdentityService.getContainerColorCode(color) &&
    OUTLINES.includes(outline) &&
    BADGES.includes(badge) &&
    PROXIES.includes(proxy?.type) &&
    typeof proxy.host === "string" &&
    Number.isInteger(proxy.port) &&
    typeof dns === "string" &&
    SWITCHES.every((key) => typeof container[key] === "boolean")
  );
}

// Why this container can't be opened, or "". An unfinished proxy must stop the
// container: opening it without one would show the real IP address.
export function problemOf({ proxy, dns }) {
  if (proxy.type !== "system") {
    if (!/^([a-z0-9._-]+|[0-9a-f:]+)$/i.test(proxy.host)) {
      return "Enter the proxy host, without http:// or a port.";
    }
    if (proxy.port < 1 || proxy.port > 65535) return "Enter a proxy port between 1 and 65535.";
  } else if (dns && URL.parse(dns)?.protocol !== "https:") {
    return "The DNS server must be an https:// address.";
  }
  return "";
}

export function colorOf({ color }) {
  const code = ContextualIdentityService.getContainerColorCode(color);
  // Gray has no fixed color in Firefox, it follows the text.
  return code.startsWith("#") ? code : "#8f8f9d";
}

export function iconOf({ icon }) {
  return ContextualIdentityService.getContainerIconURL(icon);
}

export async function listContainers() {
  if (!(await IOUtils.exists(ROOT))) return [];
  const containers = await Promise.all(
    (await IOUtils.getChildren(ROOT)).map(async (path) => {
      try {
        const data = await IOUtils.readJSON(PathUtils.join(path, "container.json"));
        const container = { ...DEFAULTS, ...data, path };
        if (isValid(container)) return container;
      } catch {
        // Not a container (.DS_Store, or a creation that failed halfway).
      }
      return null;
    })
  );
  return containers.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveContainer(container) {
  if (!isValid(container)) throw new Error("Invalid container");
  const { path, ...data } = container;
  const file = PathUtils.join(path, "container.json");
  await IOUtils.writeJSON(file, data, { tmpPath: `${file}.tmp` });
}

export async function createContainer(data) {
  const id = Services.uuid.generateUUID().toString().slice(1, -1);
  const container = { ...DEFAULTS, ...data, path: PathUtils.join(ROOT, id) };
  if (!isValid(container)) throw new Error("Invalid container");
  await IOUtils.makeDirectory(container.path);
  await saveContainer(container);
  return container;
}

export function isRunning({ path }) {
  if (starting.has(path)) return true;
  try {
    // Containers ignore this message, and it throws when nobody receives it.
    SelectableProfileService.sendCommandLine(path, ["--profiles-updated"], false);
    return true;
  } catch {
    return false;
  }
}

export async function deleteContainer(container) {
  if (PathUtils.parent(container.path) !== ROOT) throw new Error("Not a container");
  if (isRunning(container)) throw new Error("Quit this container first, then delete it.");
  await IOUtils.remove(container.path, { recursive: true });
}

// The outline and the badge, drawn by the container's own window.
function buildChromeCss(container) {
  const color = colorOf(container);
  const top = container.badge === "top";
  return `/* Written by the Containers mod each time this container is opened. */
body::before,
body::after {
  content: "" !important;
  position: fixed !important;
  pointer-events: none !important;
  z-index: 2147483647 !important;
}

body::before {
  inset: 0 !important;
  border: ${container.outline}px solid ${color} !important;
  @media (-moz-platform: macos) {
    border-radius: 10px !important;
  }
}

body::after {
  ${container.badge === "hidden" ? "display: none !important;" : ""}
  right: 0 !important;
  ${top ? "top" : "bottom"}: 0 !important;
  width: 30px !important;
  height: 30px !important;
  border-radius: ${top ? "0 10px" : "10px 0"} !important;
  background: url("${iconOf(container)}") center / 16px no-repeat ${color} !important;
  -moz-context-properties: fill !important;
  fill: #15141a !important;
}

:root[inDOMFullscreen] body::before,
:root[inDOMFullscreen] body::after {
  display: none !important;
}
`;
}

// Replaces Zen's error page when the proxy is down. Nothing is sent directly in
// that case: see the prefs below.
function buildContentCss(container) {
  const { type, host, port } = container.proxy;
  if (type === "system") return "";
  const color = colorOf(container);
  const page = (error, title, text) => `
@-moz-document url-prefix("about:neterror?e=${error}") {
  body > * {
    display: none !important;
  }

  body {
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    justify-content: center !important;
    gap: 16px !important;
    min-height: 100vh !important;
    margin: 0 !important;
    padding: 32px !important;
    box-sizing: border-box !important;
    text-align: center !important;
  }

  body::before {
    content: "${title}" !important;
    padding-top: 88px !important;
    background: url("${iconOf(container)}") top center / 64px no-repeat !important;
    -moz-context-properties: fill !important;
    fill: ${color} !important;
    font-size: 28px !important;
    font-weight: 600 !important;
  }

  body::after {
    content: "${text}" !important;
    max-width: 520px !important;
    font-size: 16px !important;
    line-height: 1.5 !important;
    white-space: pre-line !important;
  }
}
`;
  const end = `Proxy: ${host}:${port}\\a Check it, then reload this page.`;
  return `/* Written by the Containers mod each time this container is opened. */
${["proxyConnectFailure", "proxyResolveFailure"]
  .map((error) =>
    page(
      error,
      "The proxy is down",
      `Everything is blocked: this page was not loaded, and nothing was sent without the proxy.\\a ${end}`
    )
  )
  .join("")}${page(
    "netTimeout",
    "No answer through the proxy",
    `The proxy or the site stopped responding. Nothing was sent without the proxy.\\a ${end}`
  )}`;
}

function buildPrefs(container) {
  const { type, host, port } = container.proxy;
  const prefs = {
    "toolkit.legacyUserProfileCustomizations.stylesheets": true,
    "browser.shell.checkDefaultBrowser": false,
    "zen.welcome-screen.seen": true,
  };

  if (type !== "system") {
    Object.assign(prefs, {
      "network.proxy.type": 1,
      "network.proxy.no_proxies_on": "",
      // Never fall back to a direct connection, even if the proxy is down.
      "network.proxy.failover_direct": false,
      "network.proxy.allow_bypass": false,
      // Seconds before the error page when the proxy stays silent (Zen: 90).
      "network.http.connection-timeout": 30,
      // The proxy resolves names: keep Zen from asking the local network.
      "network.trr.mode": 5,
      "network.dns.disablePrefetch": true,
      "network.dns.native_https_query": false,
      "network.captive-portal-service.enabled": false,
      "network.connectivity-service.enabled": false,
      // WebRTC would otherwise reveal the real IP address.
      "media.peerconnection.ice.proxy_only": true,
    });
  } else if (container.dns) {
    Object.assign(prefs, {
      // 3: no fallback to the system's DNS.
      "network.trr.mode": 3,
      "network.trr.uri": container.dns,
      "network.trr.custom_uri": container.dns,
    });
  }
  if (type === "http") {
    Object.assign(prefs, {
      "network.proxy.share_proxy_settings": true,
      "network.proxy.http": host,
      "network.proxy.http_port": port,
      "network.proxy.ssl": host,
      "network.proxy.ssl_port": port,
    });
  }
  if (type === "socks5") {
    Object.assign(prefs, {
      "network.proxy.socks": host,
      "network.proxy.socks_port": port,
      "network.proxy.socks_version": 5,
      "network.proxy.socks_remote_dns": true,
      "network.proxy.socks5_remote_dns": true,
    });
  }

  if (container.blockWebrtc) prefs["media.peerconnection.enabled"] = false;
  if (container.resistFingerprinting) prefs["privacy.resistFingerprinting"] = true;
  if (container.httpsOnly) prefs["dom.security.https_only_mode"] = true;
  if (container.clearOnQuit) {
    Object.assign(prefs, {
      "privacy.sanitize.sanitizeOnShutdown": true,
      "privacy.clearOnShutdown_v2.cookiesAndStorage": true,
      "privacy.clearOnShutdown_v2.cache": true,
      "privacy.clearOnShutdown_v2.browsingHistoryAndDownloads": true,
      "privacy.clearOnShutdown_v2.formdata": true,
      "privacy.clearOnShutdown_v2.siteSettings": true,
    });
  }
  return prefs;
}

async function writePrefs(container) {
  const userJs = PathUtils.join(container.path, "user.js");
  const prefsJs = PathUtils.join(container.path, "prefs.js");

  // Zen copies user.js into prefs.js, so a setting turned off here would stay on.
  // Remove what the last launch wrote, and keep what was set in the container.
  if ((await IOUtils.exists(userJs)) && (await IOUtils.exists(prefsJs))) {
    const names = (text) => text.match(/^user_pref\("[^"]+"/)?.[0];
    const written = new Set((await IOUtils.readUTF8(userJs)).split("\n").map(names));
    written.delete(undefined);
    const kept = (await IOUtils.readUTF8(prefsJs))
      .split("\n")
      .filter((line) => !written.has(names(line)));
    await IOUtils.writeUTF8(prefsJs, kept.join("\n"), { tmpPath: `${prefsJs}.tmp` });
  }

  const lines = Object.entries(buildPrefs(container)).map(
    ([name, value]) => `user_pref("${name}", ${JSON.stringify(value)});\n`
  );
  await IOUtils.writeUTF8(
    userJs,
    `// Written by the Containers mod each time this container is opened.\n${lines.join("")}`
  );
}

export async function openContainer(container) {
  const { path } = container;
  // Opening it again while it starts would show "Zen is already running".
  if (starting.has(path)) return;
  if (!isRunning(container)) {
    const problem = problemOf(container);
    if (problem) throw new Error(problem);

    starting.add(path);
    setTimeout(() => starting.delete(path), 5000);

    // On every launch, so containers also get the updates of this mod.
    const chromeDir = PathUtils.join(path, "chrome");
    await IOUtils.makeDirectory(chromeDir);
    await writePrefs(container);
    await IOUtils.writeUTF8(
      PathUtils.join(chromeDir, "userChrome.css"),
      buildChromeCss(container)
    );
    await IOUtils.writeUTF8(
      PathUtils.join(chromeDir, "userContent.css"),
      buildContentCss(container)
    );
  }
  // Brings the container to the front if it is already running.
  SelectableProfileService.launchInstance({ path });
}
