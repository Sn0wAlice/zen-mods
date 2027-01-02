// ==UserScript==
// @name     Containers
// @include  main
// ==/UserScript==

(() => {
  const ID = "sn0walice-containers";
  const MENU_ID = `${ID}-menu`;
  const PANEL_ID = `${ID}-panel`;
  const LINK_ID = `${ID}-link`;
  const ANCHOR_ID = "zen-site-data-icon-button";
  const READY = "browser-delayed-startup-finished";

  const BASE = `chrome://sine/content/${ID}`;

  const {
    attach,
    detach,
    listContainers,
    knownContainers,
    createContainer,
    createDisposable,
    openContainer,
    isWebLink,
  } = ChromeUtils.importESModule(`${BASE}/containers.sys.mjs`);

  // Sine can load a script twice in the same window: drop the older copy first.
  const INSTANCE = "__sn0walice_containers";
  window[INSTANCE]?.();

  let observing = false;
  let menuRequest = 0;

  function openSettings() {
    switchToTabHavingURI(`${BASE}/settings.html`, true, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
  }

  function reportError(err) {
    console.error("[Containers]", err);
    Services.prompt.alert(window, "Containers", `Something went wrong: ${err.message}`);
  }

  // --- Menu ---

  function createItem(label, onCommand) {
    const item = document.createXULElement("menuitem");
    item.setAttribute("label", label);
    item.addEventListener("command", onCommand);
    return item;
  }

  // One item per container, then a separator if there are any.
  function createContainerItems(containers, url) {
    const items = containers.map((container) => {
      const item = createItem(container.name, () =>
        openContainer(container, url).catch(reportError)
      );
      // Same classes and attribute as Firefox's own container menus.
      item.className = `menuitem-iconic identity-icon-${container.icon} identity-color-${container.color}`;
      item.setAttribute("data-usercontextid", "0");
      return item;
    });
    if (items.length) items.push(document.createXULElement("menuseparator"));
    return items;
  }

  function openDisposable(url) {
    createDisposable()
      .then((container) => openContainer(container, url))
      .catch(reportError);
  }

  function showPopup(popup, button) {
    popup.addEventListener("popuphidden", (e) => {
      if (e.target !== popup) return;
      button.removeAttribute("open");
      // Later, because the clicked item's command runs after the menu closes.
      setTimeout(() => popup.remove(), 0);
    });
    document.getElementById("mainPopupSet").append(popup);
    button.setAttribute("open", "true");
    popup.openPopup(button, "after_start", 0, 6);
  }

  async function openMenu(button) {
    const request = ++menuRequest;
    const containers = await listContainers();
    // Clicked again or unloaded while the containers were being read.
    if (request !== menuRequest || !button.isConnected) return;

    document.getElementById(MENU_ID)?.remove();
    const popup = document.createXULElement("menupopup");
    popup.id = MENU_ID;
    // Otherwise macOS may draw its own system menu, without the icon colors.
    popup.setAttribute("nonnative", "true");

    popup.append(...createContainerItems(containers));
    popup.append(createItem("New container…", () => openPanel(button).catch(reportError)));
    popup.append(createItem("New disposable container", () => openDisposable()));
    popup.append(createItem("Manage containers…", openSettings));

    showPopup(popup, button);
  }

  // --- Right click on a link ---

  const pageMenu = document.getElementById("contentAreaContextMenu");

  function onPageMenu(e) {
    if (e.target !== pageMenu) return;
    const menu = document.getElementById(LINK_ID);
    const url = window.gContextMenu?.onLink ? window.gContextMenu.linkURL : "";
    menu.hidden = !isWebLink(url);
    menu.menupopup.replaceChildren(
      ...createContainerItems(knownContainers(), url),
      createItem("New disposable container", () => openDisposable(url))
    );
  }

  function addLinkMenu() {
    const menu = document.createXULElement("menu");
    menu.id = LINK_ID;
    menu.setAttribute("label", "Open Link in Container");
    menu.append(document.createXULElement("menupopup"));
    document.getElementById("context-openlinkintab").after(menu);
    pageMenu.addEventListener("popupshowing", onPageMenu);
  }

  // --- New container panel ---

  function createPanelButton(label, type) {
    const button = document.createElement("moz-button");
    button.setAttribute("label", label);
    button.setAttribute("type", type);
    return button;
  }

  async function openPanel(button) {
    const { ContainerEditor } = ChromeUtils.importESModule(
      "chrome://browser/content/usercontext/ContainerEditor.mjs",
      { global: "current" }
    );

    document.getElementById(PANEL_ID)?.remove();
    const panel = document.createXULElement("panel");
    panel.id = PANEL_ID;
    panel.setAttribute("type", "arrow");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "New container");

    const body = document.createXULElement("vbox");
    const footer = document.createElement("moz-button-group");
    const cancel = createPanelButton("Cancel", "default");
    const create = createPanelButton("Create", "primary");
    footer.append(cancel, create);
    // A panel lays its children out in a row: stack them in a single box.
    const content = document.createXULElement("vbox");
    content.append(body, footer);
    panel.append(content);

    // Firefox's own name / color / icon form. Never call its commit(): that
    // would create a regular Firefox container.
    const editor = new ContainerEditor(body);
    let busy = false;

    const submit = async () => {
      if (busy || !editor.isValid) return;
      busy = true;
      const data = new FormData(editor.form);
      panel.hidePopup();
      await openContainer(
        await createContainer({
          name: data.get("name").trim(),
          icon: data.get("icon"),
          color: data.get("color"),
        })
      );
    };

    showPopup(panel, button);
    editor.render();
    create.disabled = true;
    editor.form.addEventListener("input", () => (create.disabled = !editor.isValid));
    editor.form.addEventListener("submit", (e) => e.preventDefault());
    editor.form.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      submit().catch(reportError);
    });
    create.addEventListener("click", () => submit().catch(reportError));
    cancel.addEventListener("click", () => panel.hidePopup());
    panel.addEventListener("popupshown", () => editor.focus(), { once: true });
  }

  // --- Button ---

  function addButton() {
    const anchor = document.getElementById(ANCHOR_ID);
    if (!anchor) return false;

    const button = document.createXULElement("box");
    button.id = ID;
    button.className = "identity-box-button";
    button.setAttribute("role", "button");
    button.setAttribute("align", "center");
    button.setAttribute("tooltiptext", "Containers");
    button.setAttribute("aria-label", "Containers");
    button.setAttribute("aria-haspopup", "menu");
    button.append(document.createXULElement("image"));

    const open = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openMenu(button).catch(reportError);
    };
    button.addEventListener("click", (e) => e.button === 0 && open(e));
    button.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") open(e);
    });

    anchor.after(button);
    return true;
  }

  function onReady(subject) {
    if (subject !== window) return;
    stopObserving();
    if (!addButton()) console.error(`[Containers] #${ANCHOR_ID} not found`);
  }

  function stopObserving() {
    if (observing) Services.obs.removeObserver(onReady, READY);
    observing = false;
  }

  function destroy() {
    stopObserving();
    detach(window);
    menuRequest++;
    pageMenu.removeEventListener("popupshowing", onPageMenu);
    for (const id of [MENU_ID, PANEL_ID, LINK_ID, ID]) document.getElementById(id)?.remove();
    delete window[INSTANCE];
  }

  window[INSTANCE] = destroy;
  window.addUnloadListener?.(destroy);
  window.addEventListener("unload", () => detach(window), { once: true });

  attach(window).catch((err) => console.error("[Containers]", err));
  addLinkMenu();

  // In a window that is still starting, Zen may not have built its icon yet.
  if (!addButton()) {
    Services.obs.addObserver(onReady, READY);
    observing = true;
    window.addEventListener("unload", stopObserving, { once: true });
  }
})();
