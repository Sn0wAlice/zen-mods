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

const DEFAULTS = { outline: 3, badge: "bottom" };
export const OUTLINES = [2, 3, 6];
export const BADGES = ["bottom", "top", "hidden"];

const starting = new Set();

function isValid({ name, icon, color, outline, badge }) {
  return (
    typeof name === "string" &&
    !!name.trim() &&
    !!ContextualIdentityService.getContainerIconURL(icon) &&
    !!ContextualIdentityService.getContainerColorCode(color) &&
    OUTLINES.includes(outline) &&
    BADGES.includes(badge)
  );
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

const USER_JS = `// Written by the Containers mod each time this container is opened.
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("zen.welcome-screen.seen", true);
`;

export async function openContainer(container) {
  const { path } = container;
  // Opening it again while it starts would show "Zen is already running".
  if (starting.has(path)) return;
  starting.add(path);
  setTimeout(() => starting.delete(path), 5000);

  // On every launch, so containers also get the updates of this mod.
  const chromeDir = PathUtils.join(path, "chrome");
  await IOUtils.makeDirectory(chromeDir);
  await IOUtils.writeUTF8(PathUtils.join(path, "user.js"), USER_JS);
  await IOUtils.writeUTF8(
    PathUtils.join(chromeDir, "userChrome.css"),
    buildChromeCss(container)
  );
  // Brings the container to the front if it is already running.
  SelectableProfileService.launchInstance({ path });
}
