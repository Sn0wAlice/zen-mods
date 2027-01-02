import { ContainerEditor } from "chrome://browser/content/usercontext/ContainerEditor.mjs";

const {
  colorOf,
  iconOf,
  listContainers,
  saveContainer,
  createContainer,
  deleteContainer,
  openContainer,
  isRunning,
  problemOf,
} = ChromeUtils.importESModule(
  "chrome://sine/content/sn0walice-containers/containers.sys.mjs"
);

const SWITCHES = ["blockWebrtc", "resistFingerprinting", "httpsOnly", "clearOnQuit"];

const $ = (id) => document.getElementById(id);

let containers = [];
let current = null;
// Saves run one after the other, so the last change always wins.
let saving = Promise.resolve();

function reportError(err) {
  console.error("[Containers]", err);
  Services.prompt.alert(window, "Containers", err.message);
}

const run = (action) => () => action().catch(reportError);

function paint(element, container) {
  element.style.setProperty("--color", colorOf(container));
  element.style.setProperty("--icon", `url("${iconOf(container)}")`);
}

function renderList() {
  $("list").replaceChildren(
    ...containers.map((container) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.path = container.path;
      button.setAttribute("aria-current", String(container === current));
      const icon = document.createElement("span");
      icon.className = "icon";
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = container.name;
      button.append(icon, name);
      paint(button, container);
      button.addEventListener("click", () => select(container));
      const item = document.createElement("li");
      item.append(button);
      return item;
    })
  );
}

// What depends on the container's values, without touching the form.
function renderCurrent() {
  $("title").textContent = current.name;
  paint($("preview"), current);
  $("preview").style.setProperty("--outline", `${current.outline}px`);
  $("preview").dataset.badge = current.badge;

  const proxied = current.proxy.type !== "system";
  $("proxy-host").hidden = $("proxy-port").hidden = !proxied;
  $("dns").disabled = proxied;
  $("problem").textContent = problemOf(current);

  const row = [...$("list").querySelectorAll("button")].find(
    (button) => button.dataset.path === current.path
  );
  row.querySelector(".name").textContent = current.name;
  paint(row, current);
}

function renderRunning() {
  if (!current) return;
  const running = isRunning(current);
  $("running").textContent = running
    ? "Open right now. Changes will show the next time you start it."
    : "";
  $("open").textContent = running ? "Show" : "Open";
  $("delete").disabled = running;
  $("delete").title = running ? "Quit this container first" : "";
}

function update(changes) {
  Object.assign(current, changes);
  renderCurrent();
  const snapshot = { ...current };
  saving = saving.then(() => saveContainer(snapshot)).catch(reportError);
}

function select(container) {
  current = container;
  $("empty").hidden = !!container;
  $("details").hidden = !container;
  renderList();
  if (!container) return;

  // Firefox's own name / color / icon form. Never call its commit(): that
  // would create a regular Firefox container.
  $("editor").replaceChildren();
  const editor = new ContainerEditor($("editor"), { identity: container });
  editor.render();
  editor.form.addEventListener("submit", (e) => e.preventDefault());
  editor.form.addEventListener("input", () => {
    // After the pickers have passed their new value to the form.
    setTimeout(() => {
      if (current !== container) return;
      const data = new FormData(editor.form);
      update({
        // An empty name is not saved: the last good one stays.
        name: data.get("name").trim() || container.name,
        color: data.get("color"),
        icon: data.get("icon"),
      });
    }, 0);
  });

  for (const key of ["outline", "badge"]) {
    for (const input of $(key).querySelectorAll("input")) {
      input.checked = input.value === String(container[key]);
    }
  }
  $("proxy-type").value = container.proxy.type;
  $("proxy-host").value = container.proxy.host;
  $("proxy-port").value = container.proxy.port || "";
  $("dns").value = container.dns;
  for (const key of SWITCHES) $(key).pressed = container[key];
  renderCurrent();
  renderRunning();
  return editor;
}

async function reload(path) {
  await saving;
  containers = await listContainers();
  return select(containers.find((c) => c.path === path) ?? containers[0] ?? null);
}

$("outline").addEventListener("change", (e) => update({ outline: Number(e.target.value) }));
$("badge").addEventListener("change", (e) => update({ badge: e.target.value }));

for (const id of ["proxy-type", "proxy-host", "proxy-port"]) {
  $(id).addEventListener("input", () =>
    update({
      proxy: {
        type: $("proxy-type").value,
        host: $("proxy-host").value.trim(),
        port: Math.trunc(Number($("proxy-port").value)) || 0,
      },
    })
  );
}
$("dns").addEventListener("input", () => update({ dns: $("dns").value.trim() }));
for (const key of SWITCHES) {
  $(key).addEventListener("toggle", () => update({ [key]: $(key).pressed }));
}

$("new").addEventListener(
  "click",
  run(async () => {
    const { path } = await createContainer({
      name: "New container",
      icon: "fingerprint",
      color: "blue",
    });
    (await reload(path)).focus();
  })
);

$("open").addEventListener(
  "click",
  run(async () => {
    await saving;
    await openContainer(current);
    renderRunning();
  })
);

$("delete").addEventListener(
  "click",
  run(async () => {
    const { prompt } = Services;
    const container = current;
    const choice = prompt.confirmEx(
      window,
      "Delete container",
      `Delete “${container.name}” and everything in it? This can't be undone.`,
      prompt.BUTTON_POS_0 * prompt.BUTTON_TITLE_IS_STRING +
        prompt.BUTTON_POS_1 * prompt.BUTTON_TITLE_CANCEL +
        prompt.BUTTON_POS_1_DEFAULT,
      "Delete",
      null,
      null,
      null,
      {}
    );
    if (choice !== 0) return;
    await saving;
    await deleteContainer(container);
    await reload();
  })
);

// Containers can be created from the button, or quit, while this tab is hidden.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) reload(current?.path).catch(reportError);
});
window.addEventListener("focus", renderRunning);

reload().catch(reportError);
