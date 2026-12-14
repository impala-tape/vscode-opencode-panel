# Changelog

## 0.1.0

First release.

- Embeds the official OpenCode v2 web app in a VS Code webview (editor tab or side bar).
- Connects to the shared OpenCode background service, or starts a private
  `opencode serve` rooted at the workspace folder (`opencodePanel.serverMode`).
- Opens the most recent session of the workspace folder, or creates one, so the
  panel always starts in the right project directory.
- Reuses everything OpenCode already knows: sessions, providers, agents,
  permissions, plugins and MCP servers — nothing is re-implemented.
- Commands: Open Panel, Open in Side Bar, Open Project Home, Refresh Panel, Restart Server.
- Unit tests for URL/token/parsing logic plus an end-to-end test against a real `opencode serve`.
