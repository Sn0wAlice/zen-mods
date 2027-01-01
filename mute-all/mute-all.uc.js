// ==UserScript==
// @name     Mute All
// @include  main
// ==/UserScript==

(() => {
  // Sine can load a script twice in the same window: drop the older copy first.
  const INSTANCE = "__sn0walice_muteAll";
  window[INSTANCE]?.();

  // Tabs muted by this mod, so we never unmute one the user muted by hand.
  let mutedByUs = new Set();

  function toggle() {
    const noisy = [...gBrowser.tabs].filter((t) => t.soundPlaying && !t.muted);

    if (noisy.length) {
      for (const tab of noisy) {
        tab.toggleMuteAudio();
        mutedByUs.add(tab);
      }
      return;
    }

    for (const tab of mutedByUs) {
      if (tab.isConnected && tab.muted) tab.toggleMuteAudio();
    }
    mutedByUs = new Set();
  }

  function onKeydown(e) {
    // e.code would be wrong on AZERTY. On macOS, Option changes e.key, so check both.
    const isM = e.key.toLowerCase() === "m" || e.keyCode === KeyEvent.DOM_VK_M;
    if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.repeat || !isM) return;
    e.preventDefault();
    e.stopPropagation();
    toggle();
  }

  function destroy() {
    window.removeEventListener("keydown", onKeydown, true);
    delete window[INSTANCE];
  }

  window.addEventListener("keydown", onKeydown, true);
  window[INSTANCE] = destroy;
  window.addUnloadListener?.(destroy);
})();
