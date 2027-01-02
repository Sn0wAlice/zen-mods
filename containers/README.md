# Containers

Opens isolated Zen instances from a button in the address bar, next to the site settings icon.

- **Click the button**: lists your containers. Pick one to open it, or to bring it to the front if it is already running.
- **New container…**: choose a name, a color and an icon.
- **New disposable container**: opens an empty container, deleted with everything in it shortly after you quit it.
- **Right-click a link > Open Link in Container**: opens it in the container you pick, or in a disposable one.
- **Manage containers…**: opens the settings page in a tab. Change the name, color, icon, outline width and icon
  position, or delete a container. Changes are saved right away and show the next time the container starts.
- Each container window has an outline in its color and its icon in a corner.

Each container is a separate Zen profile running in its own process: its own cookies, logins, history,
passwords and extensions. Your usual Zen stays the one that opens by default.

Install with Sine:

```
https://github.com/Sn0wAlice/zen-mods/tree/main/containers
```

## Sites that always open in a container

In a container's settings, list sites such as `github.com`, one per line. When your main Zen is about to open one,
it goes to that container instead, before anything is sent to the site. Redirects count too.

- It works from your main Zen only, not from inside another container.
- Private windows and submitted forms are left alone.
- "Sign in with…" buttons break if they go through a listed site: the sign-in moves to the container.

## Extensions for new containers

**Manage containers… > Extensions** lists the extensions of your main Zen. The checked ones are copied, without their
settings, into each container you create from then on. **Duplicate** copies a container's settings, not its data.

## Advanced settings

Set for each container in **Manage containers…**:

- **Proxy** (HTTP or SOCKS5): all pages and DNS go through it, and WebRTC can't go around it. If the proxy is down,
  everything is blocked and a page says so. A container with an unfinished proxy refuses to open.
  **Check exit IP** asks cloudflare.com which address it sees through the proxy.
- **Encrypted DNS server**: only that server is used, without falling back to the system's DNS.
- **Block WebRTC**, **Resist fingerprinting**, **HTTPS only**, **Clear everything on quit**.

`localhost` addresses never go through the proxy. SOCKS5 proxies that need a password are not supported. For an HTTP
proxy with a password, Zen asks for it in the container.

## Good to know

- A new container starts without mods or bookmarks. The button is only in your main Zen.
- Containers separate accounts. Without a proxy they share your IP address, and they are never a sandbox against malware.
- Containers live in the `sn0walice-containers` folder, next to Zen's `Profiles` folder.
  Deleting one from the settings page erases its folder for good. Quit it first.
- Links clicked in other apps go to your main Zen if it was opened before the containers. If you restart it while a
  container is open, macOS may send them to the container instead.
- `user.js` and `chrome/userChrome.css` in that folder are rewritten each time you open the container from the button.
