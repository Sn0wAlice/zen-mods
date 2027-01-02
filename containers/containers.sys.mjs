// Shared by the address bar button and the settings page.
// Zen caches this file: after changing it, restart Zen.

import { ContextualIdentityService } from "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs";
import { SelectableProfileService } from "resource:///modules/profiles/SelectableProfileService.sys.mjs";
import { AddonManager } from "resource://gre/modules/AddonManager.sys.mjs";
import { NetUtil } from "resource://gre/modules/NetUtil.sys.mjs";
import { clearTimeout, setTimeout } from "resource://gre/modules/Timer.sys.mjs";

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
  sites: [],
  disposable: false,
};
const PROXIES = ["system", "http", "socks5"];
const SWITCHES = ["blockWebrtc", "resistFingerprinting", "httpsOnly", "clearOnQuit"];
export const OUTLINES = [2, 3, 6];
export const BADGES = ["bottom", "top", "hidden"];

// Extensions copied into each new container, as a JSON list of ids.
const EXTENSIONS_PREF = "sn0walice.containers.extensions";
const TRACE_URL = "https://www.cloudflare.com/cdn-cgi/trace";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Path of each container being started, with a promise for when it answers.
const starting = new Map();
// Last known list, for the code that can't wait for the disk.
let known = [];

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
    Array.isArray(container.sites) &&
    container.sites.every((site) => typeof site === "string") &&
    typeof container.disposable === "boolean" &&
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
  if (!(await IOUtils.exists(ROOT))) return (known = []);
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
  known = containers.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  return known;
}

export const knownContainers = () => known;

export async function saveContainer(container) {
  if (!isValid(container)) throw new Error("Invalid container");
  const { path, ...data } = container;
  const file = PathUtils.join(path, "container.json");
  await IOUtils.writeJSON(file, data, { tmpPath: `${file}.tmp` });
  await listContainers();
}

export async function createContainer(data) {
  const id = Services.uuid.generateUUID().toString().slice(1, -1);
  const container = { ...DEFAULTS, ...data, path: PathUtils.join(ROOT, id) };
  if (!isValid(container)) throw new Error("Invalid container");
  await IOUtils.makeDirectory(container.path);
  await copyExtensions(container);
  await saveContainer(container);
  return container;
}

export function createDisposable() {
  const colors = ContextualIdentityService.containerColors;
  return createContainer({
    name: "Disposable",
    icon: "chill",
    color: colors[Math.floor(Math.random() * colors.length)],
    disposable: true,
  });
}

// --- Extensions of new containers ---

const extensionFile = (profile, id) => PathUtils.join(profile, "extensions", `${id}.xpi`);

export function chosenExtensions() {
  try {
    const ids = JSON.parse(Services.prefs.getStringPref(EXTENSIONS_PREF, "[]"));
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}

export function chooseExtensions(ids) {
  Services.prefs.setStringPref(EXTENSIONS_PREF, JSON.stringify(ids));
}

// The extensions of the main Zen that can be copied.
export async function listExtensions() {
  const addons = await AddonManager.getAddonsByTypes(["extension"]);
  const found = await Promise.all(
    addons.map(async ({ id, name, isBuiltin, isSystem }) =>
      !isBuiltin && !isSystem && (await IOUtils.exists(extensionFile(PathUtils.profileDir, id)))
        ? { id, name }
        : null
    )
  );
  return found.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

async function copyExtensions({ path }) {
  const wanted = chosenExtensions();
  const extensions = (await listExtensions()).filter(({ id }) => wanted.includes(id));
  if (!extensions.length) return;
  await IOUtils.makeDirectory(PathUtils.join(path, "extensions"));
  for (const { id } of extensions) {
    await IOUtils.copy(extensionFile(PathUtils.profileDir, id), extensionFile(path, id));
  }
}

// --- State ---

function answers({ path }) {
  try {
    // Containers ignore this message, and it throws when nobody receives it.
    SelectableProfileService.sendCommandLine(path, ["--profiles-updated"], false);
    return true;
  } catch {
    return false;
  }
}

export function isRunning(container) {
  return starting.has(container.path) || answers(container);
}

export async function deleteContainer(container) {
  if (PathUtils.parent(container.path) !== ROOT) throw new Error("Not a container");
  if (isRunning(container)) throw new Error("Quit this container first, then delete it.");
  await IOUtils.remove(container.path, { recursive: true });
  await listContainers();
}

async function deleteWhenClosed(container) {
  // Several checks in a row: it may be busy, or still writing its files.
  for (let silent = 0; silent < 3; ) {
    await sleep(5000);
    silent = isRunning(container) ? 0 : silent + 1;
  }
  await deleteContainer(container);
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
    // Turns on the extensions copied when the container was created.
    "extensions.autoDisableScopes": 0,
  };

  if (type !== "system") {
    Object.assign(prefs, {
      "network.proxy.type": 1,
      "network.proxy.no_proxies_on": "",
      // Never fall back to a direct connection, even if the proxy is down.
      "network.proxy.failover_direct": false,
      "network.proxy.allow_bypass": false,
      // Zen tries twice: the error page shows after about 30 s if the proxy stays silent.
      "network.http.connection-timeout": 15,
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

async function prepare(container) {
  // On every launch, so containers also get the updates of this mod.
  const chromeDir = PathUtils.join(container.path, "chrome");
  await IOUtils.makeDirectory(chromeDir);
  await writePrefs(container);

  // Links sent here open as tabs. Zen would put each one in a small window.
  const routing = PathUtils.join(container.path, "zen-space-routing.jsonlz4");
  if (!(await IOUtils.exists(routing))) {
    const data = { routes: [], defaultRouteExternal: "most-recent-space" };
    await IOUtils.writeJSON(routing, data, { compress: true });
  }

  await IOUtils.writeUTF8(
    PathUtils.join(chromeDir, "userChrome.css"),
    buildChromeCss(container)
  );
  await IOUtils.writeUTF8(
    PathUtils.join(chromeDir, "userContent.css"),
    buildContentCss(container)
  );
}

export const isWebLink = (url) => /^https?:$/.test(URL.parse(url)?.protocol);

// Opens the container, or brings it to the front if it is already running.
export async function openContainer(container, url) {
  const { path } = container;
  if (url && !isWebLink(url)) throw new Error("Only web links can be opened in a container.");
  const urls = url ? [url] : [];

  // Starting it twice would show "Zen is already running".
  if (starting.has(path)) {
    if (!url) return;
    await starting.get(path);
  }
  if (answers(container)) {
    SelectableProfileService.launchInstance({ path }, urls);
    return;
  }

  const problem = problemOf(container);
  if (problem) throw new Error(problem);

  const { promise, resolve } = Promise.withResolvers();
  starting.set(path, promise);
  const done = () => {
    starting.delete(path);
    resolve();
  };
  try {
    await prepare(container);
    SelectableProfileService.launchInstance({ path }, urls);
  } catch (err) {
    done();
    throw err;
  }

  (async () => {
    for (let tries = 0; tries < 60 && !answers(container); tries++) await sleep(250);
    const started = answers(container);
    // It answers a little before its window is there to receive more links.
    await sleep(1500);
    done();
    // If it never answered, it is deleted the next time Zen starts.
    if (container.disposable && started) await deleteWhenClosed(container);
  })().catch(console.error);
}

// --- Sites that always open in their container ---

// "https://www.github.com/x" and "*.github.com" both give "github.com".
export function siteOf(text) {
  const host = URL.parse(text.includes("://") ? text : `https://${text.replace(/^\*\./, "")}`)?.hostname;
  return host?.includes(".") ? host.replace(/^www\./, "") : null;
}

function containerFor(host) {
  let best = null;
  let length = 0;
  for (const container of known) {
    for (const site of container.sites.map(siteOf)) {
      // The most precise rule wins: docs.github.com before github.com.
      if (site && site.length > length && (host === site || host.endsWith(`.${site}`))) {
        best = container;
        length = site.length;
      }
    }
  }
  return best;
}

// The first comes before anything is sent, the second also covers redirects.
const ROUTER_TOPICS = ["http-on-opening-request", "http-on-modify-request"];

const router = {
  observe(channel) {
    if (!(channel instanceof Ci.nsIHttpChannel)) return;
    // Already sent to a container: see ROUTER_TOPICS.
    if (!Components.isSuccessCode(channel.status)) return;
    const { loadInfo } = channel;
    // Forms (POST) stay here: their data can't be sent to another Zen.
    if (
      loadInfo.externalContentPolicyType !== Ci.nsIContentPolicy.TYPE_DOCUMENT ||
      loadInfo.originAttributes.privateBrowsingId ||
      channel.requestMethod !== "GET"
    ) {
      return;
    }
    const container = containerFor(channel.URI.host);
    const browser = container && loadInfo.targetBrowsingContext?.top.embedderElement;
    const win = browser?.ownerDocument.defaultView;
    const tab = win?.gBrowser?.getTabForBrowser(browser);
    if (!tab) return;

    channel.cancel(Cr.NS_BINDING_ABORTED);
    openContainer(container, channel.URI.spec).catch((err) => {
      console.error("[Containers]", err);
      Services.prompt.alert(win, "Containers", `${container.name}: ${err.message}`);
    });
    setTimeout(() => {
      // A tab opened just for this link has nothing to show.
      const empty = browser.currentURI?.spec === "about:blank" && !browser.canGoBack;
      if (empty && !tab.pinned && tab.isConnected && win.gBrowser.tabs.length > 1) {
        win.gBrowser.removeTab(tab);
      }
    }, 0);
  },
};

// --- Windows using the mod ---

const windows = new Set();
let cleaned = false;

export async function attach(win) {
  if (!windows.size) {
    for (const topic of ROUTER_TOPICS) Services.obs.addObserver(router, topic);
  }
  windows.add(win);
  const containers = await listContainers();
  if (cleaned) return;
  cleaned = true;
  // Disposable containers closed after the main Zen.
  for (const container of containers.filter((c) => c.disposable)) {
    deleteWhenClosed(container).catch(console.error);
  }
}

export function detach(win) {
  if (windows.delete(win) && !windows.size) {
    for (const topic of ROUTER_TOPICS) Services.obs.removeObserver(router, topic);
  }
}

// --- Exit IP ---

// Asks Cloudflare which address it sees, through the container's proxy.
export async function checkExit(container) {
  const { type, host, port } = container.proxy;
  const problem = problemOf(container);
  if (problem) throw new Error(problem);

  let channel = NetUtil.newChannel({ uri: TRACE_URL, loadUsingSystemPrincipal: true });
  if (type !== "system") {
    const proxyInfo = Cc["@mozilla.org/network/protocol-proxy-service;1"]
      .getService(Ci.nsIProtocolProxyService)
      .newProxyInfo(
        type === "http" ? "http" : "socks",
        host,
        port,
        "",
        "",
        Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST,
        0,
        null
      );
    channel = Services.io
      .getProtocolHandler("https")
      .QueryInterface(Ci.nsIProxiedProtocolHandler)
      .newProxiedChannel(channel.URI, proxyInfo, 0, null, channel.loadInfo);
  }
  channel.loadFlags |=
    Ci.nsIRequest.LOAD_ANONYMOUS |
    Ci.nsIRequest.LOAD_BYPASS_CACHE |
    Ci.nsIRequest.INHIBIT_CACHING;

  const timer = setTimeout(() => channel.cancel(Cr.NS_ERROR_NET_TIMEOUT), 15000);
  const text = await new Promise((resolve, reject) => {
    NetUtil.asyncFetch(channel, (stream, status) => {
      if (!Components.isSuccessCode(status)) {
        reject(new Error(type === "system" ? "No connection." : "The proxy doesn't answer."));
        return;
      }
      resolve(NetUtil.readInputStreamToString(stream, stream.available()));
    });
  }).finally(() => clearTimeout(timer));

  // Never show an address that was reached without the proxy.
  const used = channel.QueryInterface(Ci.nsIProxiedChannel).proxyInfo;
  if (type !== "system" && (used?.host !== host || used?.port !== port)) {
    throw new Error("The proxy doesn't answer.");
  }
  const ip = text.match(/^ip=(.+)$/m)?.[1];
  if (!ip) throw new Error("The proxy refused the connection.");
  return { ip, country: text.match(/^loc=(.+)$/m)?.[1] ?? "" };
}
