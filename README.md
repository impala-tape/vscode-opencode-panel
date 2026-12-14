# OpenCode Panel for VS Code

[![ci](https://github.com/impala-tape/vscode-opencode-panel/actions/workflows/ci.yml/badge.svg)](https://github.com/impala-tape/vscode-opencode-panel/actions/workflows/ci.yml)

The official [OpenCode](https://opencode.ai) app — the same web UI the OpenCode
desktop app is built on — embedded in a VS Code panel, opened straight in your
workspace folder.

[Русская версия README](README.ru.md)

![OpenCode web UI inside VS Code](docs/screenshot.jpg)

## Why

Most editor integrations for coding agents rebuild the agent UI from scratch:
their own chat renderer, their own session list, their own permission dialogs,
their own protocol client. That is a second product to maintain, and it always
lags behind the real app.

This extension does the opposite: **it embeds OpenCode itself**. The web app
served by `opencode serve` (the very same one the OpenCode desktop app wraps)
is rendered inside a VS Code webview. There is no custom chat UI, no protocol
re-implementation and no patching of OpenCode — so when OpenCode updates, the
panel updates with it, on the same day.

## Features

- **Opens in the right folder, immediately.** The panel resolves (or creates) a
  session for the workspace directory and deep-links the web UI to it. You land
  in your project, not in a server picker.
- **Everything OpenCode already knows.** Sessions, history, providers, models,
  agents, skills, permissions, plugins and **MCP servers** all come from your
  existing OpenCode config (`~/.config/opencode`, project `opencode.jsonc`).
  Nothing is duplicated or re-declared by the extension.
- **Shares state with the desktop app and the TUI.** By default the panel
  connects to the same background service (`opencode service`) that the OpenCode
  desktop app and `opencode` TUI use. Start a session in VS Code — it appears in
  the desktop app, and vice versa, live.
- **Two placements.** Editor tab (a real window next to your code, drag it to a
  second monitor) or the side bar view. The side bar view can be dragged into
  the secondary side bar / auxiliary bar like any other VS Code view.
- **Zero UI of its own.** One iframe, locked down by CSP. The webview's own
  document contains no scripts at all; only the first-party OpenCode app inside
  the iframe runs code — its own, under its own CSP.

## Requirements

- VS Code 1.96 or newer.
- OpenCode v2 installed and configured (`opencode auth login`, providers, MCP…).
  The extension only *runs* the CLI you already have; it never bundles or
  modifies OpenCode.

## Install

Grab the `.vsix` from the [latest release](https://github.com/impala-tape/vscode-opencode-panel/releases)
and install it:

```sh
code --install-extension opencode-panel-0.1.0.vsix
```

or build it yourself:

```sh
git clone https://github.com/impala-tape/vscode-opencode-panel
cd vscode-opencode-panel
npm ci
npm run package          # produces opencode-panel-<version>.vsix
code --install-extension opencode-panel-*.vsix
```

## Usage

| Command | What it does |
| --- | --- |
| `OpenCode: Open Panel` | Opens the web UI in an editor tab, in the workspace folder (also the editor-title button and the status bar item) |
| `OpenCode: Open in Side Bar` | Opens the same UI in the OpenCode side bar view |
| `OpenCode: Open Project Home` | Opens the web UI home (all projects / session search) instead of the workspace session |
| `OpenCode: Refresh Panel` | Re-resolves the server/session and reloads the webview |
| `OpenCode: Restart Server` | Restarts the dedicated server, or `opencode service restart` in service mode |

Default keybinding: none — bind whatever you like to `opencodePanel.open`.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `opencodePanel.executable` | `opencode` | CLI name on PATH or absolute path |
| `opencodePanel.serverMode` | `auto` | `auto`: shared background service if it is already running, otherwise a private `opencode serve` for this window. `service`: always the shared service (started with `opencode service start` if needed). `dedicated`: always a private server rooted at the workspace folder, stopped when VS Code exits |
| `opencodePanel.defaultLocation` | `editor` | Where the panel opens on startup (`opencodePanel.openOnStartup`): `editor` tab or `sidebar` view |
| `opencodePanel.editorViewColumn` | `beside` | Column for the editor tab: `beside` or `active` |
| `opencodePanel.openLastSession` | `true` | Open the newest session of the workspace folder; when `false`, open the web UI home |
| `opencodePanel.dedicatedPort` | `0` | Port for the dedicated server (`0` = random free port) |
| `opencodePanel.openOnStartup` | `false` | Open the panel automatically when a folder is opened |

## How it works

OpenCode v2 is a server plus clients: the TUI, the desktop app and the web app
all speak the same HTTP API served by `opencode serve` / the background
service. The extension uses only public seams of that design:

1. **Find a server.** `opencode service status` reports the shared service URL;
   the password comes from `<config dir>/service.json`, with a one-time
   `opencode pair` link as a fallback. In `dedicated`/`auto`-fallback mode the
   extension spawns `opencode serve --port …` with `cwd` = workspace folder and
   reads the `server listening on …` / `server password …` lines from stdout.
2. **Pick a session.** `GET /api/session` (the same call the web UI makes) is
   filtered to the workspace directory; the newest match wins. If there is none,
   `POST /api/session {"location":{"directory": …}}` creates one — exactly the
   payload the web UI sends when you pick a project and hit send.
3. **Deep-link the UI.** The webview iframe loads
   `http://127.0.0.1:<port>/server/<serverKey>/session/<id>?auth_token=…`,
   where `serverKey` is the base64url of the server origin (the web UI's own
   routing scheme) and `auth_token` is the base64 `opencode:<password>` credential
   the web UI consumes on first load and immediately strips from the URL.
4. **Render.** The webview document is a single `<iframe>` under a
   `default-src 'none'` CSP that allows only that origin in `frame-src`. The
   OpenCode app inside is untouched, first-party, same-origin to itself: its
   SSE event stream, clipboard, themes and everything else work as designed.

In remote/SSH windows the server URL is passed through
`vscode.env.asExternalUri`, so VS Code tunnels the port to the client and the
iframe keeps working.

Because sessions, config and MCP servers live server-side, “being friends with
your MCP setup” is not a feature of this extension — it is simply OpenCode
doing what it always does.

## MCP servers

MCP is not something the extension handles: servers are declared in OpenCode's
config and connected by the OpenCode server itself, per directory, the moment a
session in that directory becomes active — identically for the TUI, the desktop
app and this panel.

Two v2 gotchas worth knowing:

- Servers live under `mcp.servers.<name>` in `opencode.json(c)`. The old
  top-level `mcp.<name>` layout is deprecated and silently ignored:

  ```json
  {
    "mcp": {
      "servers": {
        "my_server": { "type": "local", "command": ["my-mcp"], "enabled": true }
      }
    }
  }
  ```

- Connection is lazy: a server shows up as `connected` only once some session
  uses that directory. The panel always opens (or creates) a session for the
  workspace folder, so your MCP tools are live in the panel from the first
  message. Verify with `opencode mcp list` inside the project folder.

The integration test ships a tiny stdio MCP server
(`test/fixtures/mcp_echo_server.py`) and asserts it reaches `connected` through
the exact chain the panel uses.

## Security notes

- The panel talks to `127.0.0.1` only; the server password never leaves the
  machine and is used solely for the iframe's `auth_token` and API Basic auth.
- The webview document runs no scripts; the embedded app runs with its own
  first-party CSP.
- The extension starts at most one child process (`opencode serve`) in
  dedicated mode and kills it on window close. Service mode touches nothing:
  it reuses the daemon you already run.

## Development

```sh
npm ci
npm run check-types     # tsc --noEmit
npm test                # unit tests + end-to-end test against a real opencode serve
npm run watch           # esbuild watch
# F5 in VS Code, or:
code --extensionDevelopmentPath=$PWD /path/to/some/project
```

Test layout:

- `test/urls.test.ts`, `test/parsers.test.ts`, `test/html.test.ts` — pure logic:
  server keys, auth tokens, CLI output parsing, session picking, webview HTML/CSP.
- `test/server-manager.test.ts` — server discovery/startup state machine against
  a fake process runner (service running/stopped, pairing fallback, timeouts,
  early exit, restart, dispose).
- `test/integration.test.ts` — spawns a real `opencode serve` in a temp dir and
  verifies the whole chain: stdout parsing → API auth → session creation →
  deep-link URL serves the authenticated web app. Skips itself when no
  `opencode` binary is on PATH.

## Limitations

- Multi-root workspaces use the first folder.
- The side bar view is a normal VS Code view: you can drag it to the secondary
  side bar, but VS Code does not let extensions contribute there directly.
- If OpenCode ever moves its web UI routes or auth parameter behind a breaking
  change, the deep link in `src/urls.ts` is the single place to fix.

## License

MIT
