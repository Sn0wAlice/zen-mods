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
  siteOf,
  checkExit,
  listExtensions,
  chosenExtensions,
  chooseExtensions,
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
  const wrong = current.sites.filter((site) => !siteOf(site));
  $("sites-problem").textContent = wrong.length ? `Not a site: ${wrong.join(", ")}` : "";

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
  $("setup").hidden = true;
  $("setup-open").setAttribute("aria-pressed", "false");
  $("exit").textContent = "";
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
  $("sites").value = container.sites.join("\n");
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
$("sites").addEventListener("input", () =>
  update({
    sites: $("sites")
      .value.split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  })
);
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

$("duplicate").addEventListener(
  "click",
  run(async () => {
    // Only the settings. A site can't always open in two containers.
    const { path } = await createContainer({
      ...current,
      name: `${current.name} copy`,
      sites: [],
      disposable: false,
    });
    (await reload(path)).focus();
  })
);

$("check").addEventListener("click", async () => {
  const container = current;
  $("check").disabled = true;
  $("exit").textContent = "Checking…";
  let result;
  try {
    const { ip, country } = await checkExit(container);
    result = country ? `${ip} (${country})` : ip;
  } catch (err) {
    result = err.message;
  }
  $("check").disabled = false;
  if (current === container) $("exit").textContent = result;
});

$("setup-open").addEventListener(
  "click",
  run(async () => {
    const extensions = await listExtensions();
    const chosen = chosenExtensions();
    $("extensions").replaceChildren(
      ...extensions.map(({ id, name }) => {
        const box = document.createElement("moz-checkbox");
        box.label = name;
        box.value = id;
        box.checked = chosen.includes(id);
        return box;
      })
    );
    if (!extensions.length) $("extensions").textContent = "This Zen has no extensions to copy.";
    select(null);
    $("empty").hidden = true;
    $("setup").hidden = false;
    $("setup-open").setAttribute("aria-pressed", "true");
  })
);
$("extensions").addEventListener("change", () =>
  chooseExtensions(
    [...$("extensions").children].filter((box) => box.checked).map((box) => box.value)
  )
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
  if (!document.hidden && $("setup").hidden) reload(current?.path).catch(reportError);
});
window.addEventListener("focus", renderRunning);

reload().catch(reportError);
