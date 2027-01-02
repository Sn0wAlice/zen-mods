# zen-mods

My mods for [Zen Browser](https://zen-browser.app), installed with [Sine](https://github.com/CosmoCreeper/Sine).

| Mod | What it does | Install URL |
| --- | --- | --- |
| [Containers](containers) | Open isolated Zen instances, each with its own color, icon, proxy and sites | `https://github.com/Sn0wAlice/zen-mods/tree/main/containers` |
| [Mute All](mute-all) | Mute / unmute all noisy tabs with a shortcut | `https://github.com/Sn0wAlice/zen-mods/tree/main/mute-all` |
| [Quick New Tab](quick-new-tab) | `+` button in the address bar: click for a new tab, right-click for bookmarks | `https://github.com/Sn0wAlice/zen-mods/tree/main/quick-new-tab` |

## Install

1. Install Sine.
2. In Zen, open **Settings > Sine Mods** and allow JS from unofficial sources (needed for JavaScript mods).
3. Paste the mod's install URL in the GitHub repo field. Use the folder URL, not the repo URL.

## Add a mod

One folder per mod, each with its own `theme.json`. Bump `version` and `updatedAt` on each release.

Keep the root `theme.json`: Sine only handles subfolder mods properly when the repo has more than one.
