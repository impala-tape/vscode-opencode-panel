/**
 * OpenCode Panel — embeds the official OpenCode web app in VS Code.
 *
 * The extension is deliberately thin: it locates (or starts) an OpenCode server,
 * asks its HTTP API for a session in the workspace folder, and renders the
 * server's own web UI inside a webview iframe. No UI of its own, no protocol
 * re-implementation, no patches to OpenCode — updates to OpenCode flow straight
 * through because the embedded app *is* OpenCode.
 */

import * as vscode from "vscode";
import * as fs from "node:fs";
import * as os from "node:os";
import { OpencodeApi, type SessionSummary } from "./api";
import { webviewHtml } from "./html";
import { pickSession } from "./parsers";
import { NodeRunner } from "./runner";
import { ServerManager, type ServerInfo, type ServerMode } from "./server";
import { homeUrl, originOf, sessionUrl } from "./urls";

const PANEL_TYPE = "opencodePanel";
const VIEW_ID = "opencodePanelView";

interface Target {
  iframeSrc: string;
  label: string;
  server: ServerInfo;
}

class Controller {
  private readonly manager: ServerManager;
  private panel: vscode.WebviewPanel | undefined;
  private sidebarView: vscode.WebviewView | undefined;
  private status: vscode.StatusBarItem;
  private lastTarget: Target | undefined;
  private lastHome = false;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.manager = new ServerManager({
      runner: new NodeRunner(),
      readText: (path) => {
        try {
          return fs.readFileSync(path, "utf8");
        } catch {
          return undefined;
        }
      },
      env: process.env,
      homeDir: os.homedir(),
      log: (message) => this.output.appendLine(message),
    });
    this.output = vscode.window.createOutputChannel("OpenCode Panel", { log: true });
    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 40);
    this.status.command = "opencodePanel.open";
    this.status.text = "$(comment-discussion) OpenCode";
    this.status.tooltip = "Open the OpenCode panel for this workspace";
    this.status.show();
    context.subscriptions.push(this.status, this.output, { dispose: () => this.manager.dispose() });
  }

  private readonly output: vscode.OutputChannel;

  private config() {
    return vscode.workspace.getConfiguration("opencodePanel");
  }

  private workspaceDir(): string {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) throw new Error("Open a folder first: OpenCode needs a project directory.");
    return folder.uri.fsPath;
  }

  /** Resolves server + session and builds the iframe URL for the webview. */
  async resolveTarget(home: boolean): Promise<Target> {
    const cfg = this.config();
    const dir = this.workspaceDir();
    const server = await this.manager.ensure({
      workspaceDir: dir,
      mode: cfg.get<ServerMode>("serverMode", "auto"),
      executable: cfg.get<string>("executable", "opencode"),
      dedicatedPort: cfg.get<number>("dedicatedPort", 0),
    });

    // In remote windows the webview runs on the client: let VS Code tunnel the port.
    const external = await vscode.env.asExternalUri(vscode.Uri.parse(`${server.url}/`));
    const origin = originOf(external.toString());

    let iframeSrc: string;
    let label: string;
    if (home || !cfg.get<boolean>("openLastSession", true)) {
      iframeSrc = homeUrl(origin, server.password);
      label = "OpenCode";
    } else {
      const api = new OpencodeApi(origin, server.password);
      let session: SessionSummary | undefined;
      try {
        session = pickSession(await api.listSessions(), dir);
        if (!session) session = await api.createSession(dir);
      } catch (err) {
        this.output.appendLine(`session lookup failed, opening home: ${String(err)}`);
      }
      if (session) {
        iframeSrc = sessionUrl(origin, session.id, server.password);
        label = session.title?.trim() || dir.split("/").pop() || "OpenCode";
      } else {
        iframeSrc = homeUrl(origin, server.password);
        label = "OpenCode";
      }
    }

    this.lastTarget = { iframeSrc, label, server };
    this.status.text = `$(comment-discussion) OpenCode: ${dir.split("/").pop() || dir}`;
    this.status.tooltip = `${server.kind === "service" ? "shared service" : "dedicated server"} at ${server.url}\n${dir}`;
    return this.lastTarget;
  }

  async openEditor(home: boolean): Promise<void> {
    try {
      const target = await this.resolveTarget(home);
      this.lastHome = home;
      const column =
        this.config().get<string>("editorViewColumn", "beside") === "active"
          ? vscode.ViewColumn.Active
          : vscode.ViewColumn.Beside;
      if (this.panel) {
        this.panel.webview.html = webviewHtml(target.iframeSrc, target.label);
        this.panel.title = `OpenCode: ${target.label}`;
        this.panel.reveal(column, true);
        return;
      }
      this.panel = vscode.window.createWebviewPanel(PANEL_TYPE, `OpenCode: ${target.label}`, column, {
        // scripts must be enabled for the iframed OpenCode app to run; the parent
        // document itself stays script-free and locked down by its CSP
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [],
      });
      this.panel.webview.html = webviewHtml(target.iframeSrc, target.label);
      this.panel.onDidDispose(() => {
        this.panel = undefined;
      });
      // make sure the fresh panel actually takes focus (startup race with Welcome tab)
      this.panel.reveal(column, false);
      const panel = this.panel;
      setTimeout(() => panel.reveal(column, false), 500);
    } catch (err) {
      void vscode.window.showErrorMessage(`OpenCode Panel: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Focusing the view makes VS Code call resolveWebviewView, which renders it. */
  async openSidebar(): Promise<void> {
    await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
  }

  async renderSidebar(view: vscode.WebviewView): Promise<void> {
    this.sidebarView = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [] };
    try {
      const target = await this.resolveTarget(false);
      this.lastHome = false;
      view.webview.html = webviewHtml(target.iframeSrc, target.label);
    } catch (err) {
      view.webview.html = errorHtml(err);
      void vscode.window.showErrorMessage(`OpenCode Panel: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async refresh(): Promise<void> {
    try {
      if (this.panel) {
        const target = await this.resolveTarget(this.lastHome);
        this.panel.webview.html = webviewHtml(target.iframeSrc, target.label);
      }
      if (this.sidebarView) await this.renderSidebar(this.sidebarView);
    } catch (err) {
      void vscode.window.showErrorMessage(`OpenCode Panel: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async restartServer(): Promise<void> {
    try {
      const cfg = this.config();
      await this.manager.restart({
        workspaceDir: this.workspaceDir(),
        mode: cfg.get<ServerMode>("serverMode", "auto"),
        executable: cfg.get<string>("executable", "opencode"),
        dedicatedPort: cfg.get<number>("dedicatedPort", 0),
      });
      await this.refresh();
    } catch (err) {
      void vscode.window.showErrorMessage(`OpenCode Panel: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

class SidebarProvider implements vscode.WebviewViewProvider {
  constructor(private readonly controller: Controller) {}

  resolveWebviewView(view: vscode.WebviewView): void | Thenable<void> {
    return this.controller.renderSidebar(view);
  }
}

function errorHtml(err: unknown): string {
  const message = (err instanceof Error ? err.message : String(err)).replace(/</g, "&lt;");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 16px; line-height: 1.5; }
  code { font-family: var(--vscode-editor-font-family); }
</style>
</head>
<body>
<h3>OpenCode Panel could not connect</h3>
<p>${message}</p>
<p>Check that the <code>opencode</code> CLI is installed and that <code>opencodePanel.executable</code> points at it.</p>
</body>
</html>
`;
}

export function activate(context: vscode.ExtensionContext): void {
  const controller = new Controller(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(VIEW_ID, new SidebarProvider(controller), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand("opencodePanel.open", () => controller.openEditor(false)),
    vscode.commands.registerCommand("opencodePanel.openHome", () => controller.openEditor(true)),
    vscode.commands.registerCommand("opencodePanel.openSidebar", () => controller.openSidebar()),
    vscode.commands.registerCommand("opencodePanel.refresh", () => controller.refresh()),
    vscode.commands.registerCommand("opencodePanel.restartServer", () => controller.restartServer()),
  );

  if (vscode.workspace.getConfiguration("opencodePanel").get<boolean>("openOnStartup", false)) {
    const location = vscode.workspace.getConfiguration("opencodePanel").get<string>("defaultLocation", "editor");
    void (location === "sidebar" ? controller.openSidebar() : controller.openEditor(false));
  }
}

export function deactivate(): void {
  /* dedicated server is killed via the Controller disposal registered in activate */
}
