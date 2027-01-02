# Containers

Opens isolated Zen instances from a button in the address bar, next to the site settings icon.

- **Click the button**: lists your containers. Pick one to open it, or to bring it to the front if it is already running.
- **New container…**: choose a name, a color and an icon.
- **Manage containers…**: opens the settings page in a tab. Change the name, color, icon, outline width and icon
  position, or delete a container. Changes are saved right away and show the next time the container starts.
- Each container window has an outline in its color and its icon in a corner.

Each container is a separate Zen profile running in its own process: its own cookies, logins, history,
passwords and extensions. Your usual Zen stays the one that opens by default.

Install with Sine:

```
https://github.com/Sn0wAlice/zen-mods/tree/main/containers
```

## Good to know

- A new container starts empty: no extensions, mods or bookmarks. The button is only in your main Zen.
- Containers separate accounts. They don't hide your IP address and are not a sandbox against malware.
- Containers live in the `sn0walice-containers` folder, next to Zen's `Profiles` folder.
  Deleting one from the settings page erases its folder for good. Quit it first.
- `user.js` and `chrome/userChrome.css` in that folder are rewritten each time you open the container from the button.
