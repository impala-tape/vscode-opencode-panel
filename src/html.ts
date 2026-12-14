/**
 * Builds the webview document: a single locked-down iframe pointing at the
 * OpenCode web app. The parent page has no scripts at all.
 */

import { originOf } from "./urls";

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * @param iframeSrc fully qualified URL (with auth_token) of the OpenCode web app
 * @param title     iframe title for accessibility
 */
export function webviewHtml(iframeSrc: string, title: string): string {
  const origin = originOf(iframeSrc);
  const csp = `default-src 'none'; style-src 'unsafe-inline'; frame-src ${origin};`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escapeAttr(csp)}">
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
  iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; }
</style>
</head>
<body>
<iframe src="${escapeAttr(iframeSrc)}" title="${escapeAttr(title)}" allow="clipboard-read; clipboard-write; fullscreen; autoplay"></iframe>
</body>
</html>
`;
}
