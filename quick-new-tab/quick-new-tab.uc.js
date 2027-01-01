// ==UserScript==
// @name     Quick New Tab
// @include  main
// ==/UserScript==

(() => {
  const ID = "sn0walice-quick-new-tab";
  const ANCHOR_ID = "zen-site-data-icon-button";
  const READY = "browser-delayed-startup-finished";

  // Sine can load a script twice in the same window: drop the older copy first.
  const INSTANCE = "__sn0walice_quickNewTab";
  window[INSTANCE]?.();

  let observing = false;

  function addButton() {
    const anchor = document.getElementById(ANCHOR_ID);
    if (!anchor) return false;

    const button = document.createXULElement("box");
    button.id = ID;
    button.className = "identity-box-button";
    button.setAttribute("role", "button");
    button.setAttribute("align", "center");
    button.setAttribute("tooltiptext", "New tab");
    button.setAttribute("aria-label", "New tab");
    button.append(document.createXULElement("image"));
    button.addEventListener("click", (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      // Same command as Ctrl/Cmd+T, so it follows Zen's own new tab settings.
      document.getElementById("cmd_newNavigatorTab").doCommand();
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
