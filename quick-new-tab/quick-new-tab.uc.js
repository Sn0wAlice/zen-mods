// ==UserScript==
// @name     Quick New Tab
// @include  main
// ==/UserScript==

(() => {
  const ID = "sn0walice-quick-new-tab";
  const MENU_ID = `${ID}-menu`;
  const ANCHOR_ID = "zen-site-data-icon-button";
  const READY = "browser-delayed-startup-finished";

  const { PlacesUtils } = ChromeUtils.importESModule(
    "resource://gre/modules/PlacesUtils.sys.mjs"
  );

  // Sine can load a script twice in the same window: drop the older copy first.
  const INSTANCE = "__sn0walice_quickNewTab";
  window[INSTANCE]?.();

  let observing = false;
  let menuRequest = 0;

  // --- Left click: new tab ---

  function openNewTab() {
    // Not cmd_newNavigatorTab: Zen can turn that one into its floating search bar.
    gBrowser.selectedTab = gBrowser.addTrustedTab(window.BROWSER_NEW_TAB_URL);
  }

  // --- Right click: bookmarks menu ---

  function createItem(tag, label) {
    const item = document.createXULElement(tag);
    item.setAttribute("label", label);
    return item;
  }

  function createBookmark({ title, uri }) {
    const item = createItem("menuitem", title || uri);
    item.className = "menuitem-iconic bookmark-item";
    item.setAttribute("image", `page-icon:${uri}`);
    item.setAttribute("tooltiptext", uri);
    item.addEventListener("command", (e) => {
      // Cmd/Ctrl+click opens in the background and Shift+click in a new window.
      const where = BrowserUtils.whereToOpenLink(e);
      openTrustedLinkIn(uri, where === "current" ? "tab" : where);
    });
    return item;
  }

  function createPopup() {
    const popup = document.createXULElement("menupopup");
    // Otherwise macOS may draw its own system menu and skip chrome.css.
    popup.setAttribute("nonnative", "true");
    return popup;
  }

  function createFolder(folder) {
    const menu = createItem("menu", folder.title || "Folder");
    menu.className = "menu-iconic bookmark-item";
    menu.setAttribute("container", "true");
    const popup = createPopup();
    // Filled on first open, so a big library doesn't slow the menu down.
    popup.addEventListener("popupshowing", (e) => {
      if (e.target === popup && !popup.hasChildNodes()) fill(popup, createNodes(folder));
    });
    menu.append(popup);
    return menu;
  }

  function createNodes(folder) {
    const nodes = [];
    for (const child of folder?.children ?? []) {
      if (child.type === PlacesUtils.TYPE_X_MOZ_PLACE_CONTAINER) {
        nodes.push(createFolder(child));
      } else if (child.type === PlacesUtils.TYPE_X_MOZ_PLACE_SEPARATOR) {
        nodes.push(document.createXULElement("menuseparator"));
      } else if (child.uri && !/^(javascript|place):/i.test(child.uri)) {
        // Bookmarklets and saved searches can't simply be opened in a new tab.
        nodes.push(createBookmark(child));
      }
    }
    return nodes;
  }

  function fill(popup, nodes) {
    if (!nodes.length) {
      const empty = createItem("menuitem", "No bookmarks");
      empty.setAttribute("disabled", "true");
      nodes = [empty];
    }
    popup.append(...nodes);
  }

  // The bookmarks bar is listed directly, the other places are folders below it.
  function createRootNodes(bar, others) {
    const nodes = createNodes(bar);
    const filled = others.filter((folder) => createNodes(folder).length);
    // With nothing else to show, one lone folder would only add a click.
    if (!nodes.length && filled.length === 1) return createNodes(filled[0]);
    if (nodes.length && filled.length) {
      nodes.push(document.createXULElement("menuseparator"));
    }
    return [...nodes, ...filled.map(createFolder)];
  }

  async function openMenu(button) {
    const request = ++menuRequest;
    const { toolbarGuid, menuGuid, unfiledGuid, mobileGuid } = PlacesUtils.bookmarks;
    const [bar, ...others] = await Promise.all(
      [
        ["Bookmarks bar", toolbarGuid],
        ["Bookmarks menu", menuGuid],
        ["Other bookmarks", unfiledGuid],
        ["Mobile bookmarks", mobileGuid],
      ].map(async ([title, guid]) => ({
        ...(await PlacesUtils.promiseBookmarksTree(guid)),
        title,
      }))
    );
    // Clicked again or unloaded while the bookmarks were being read.
    if (request !== menuRequest || !button.isConnected) return;

    document.getElementById(MENU_ID)?.remove();
    const popup = createPopup();
    popup.id = MENU_ID;
    fill(popup, createRootNodes(bar, others));
    popup.addEventListener("popuphidden", (e) => {
      if (e.target !== popup) return;
      button.removeAttribute("open");
      // Later, because the clicked item's command runs after the menu closes.
      setTimeout(() => popup.remove(), 0);
    });
    document.getElementById("mainPopupSet").append(popup);

    // Keeps the button visible while the mouse is over the menu.
    button.setAttribute("open", "true");
    popup.openPopup(button, "after_start", 0, 6);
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
    button.setAttribute("tooltiptext", "New tab (right-click for bookmarks)");
    button.setAttribute("aria-label", "New tab");
    button.append(document.createXULElement("image"));

    button.addEventListener("click", (e) => {
      // On macOS, Ctrl+click is a right click.
      if (e.button !== 0 || (e.ctrlKey && AppConstants.platform === "macosx")) return;
      e.stopPropagation();
      openNewTab();
    });
    button.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openMenu(button).catch((err) => console.error("[Quick New Tab]", err));
    });

    anchor.after(button);
    return true;
  }

  function onReady(subject) {
    if (subject !== window) return;
    stopObserving();
    if (!addButton()) console.error(`[Quick New Tab] #${ANCHOR_ID} not found`);
  }

  function stopObserving() {
    if (observing) Services.obs.removeObserver(onReady, READY);
    observing = false;
  }

  function destroy() {
    stopObserving();
    menuRequest++;
    document.getElementById(MENU_ID)?.remove();
    document.getElementById(ID)?.remove();
    delete window[INSTANCE];
  }

  window[INSTANCE] = destroy;
  window.addUnloadListener?.(destroy);

  // In a window that is still starting, Zen may not have built its icon yet.
  if (!addButton()) {
    Services.obs.addObserver(onReady, READY);
    observing = true;
    window.addEventListener("unload", stopObserving, { once: true });
  }
})();
