# MermaidDraw agent tools

## VS Code skill

Install the MermaidDraw VSIX and enter `/mermaid-draw` in Copilot Chat. Give the agent the file, the heading of the Mermaid block if needed, and the change to make. For example, ask it to rename `Start` to `ReceiveOrder` in **Receive the order** and preserve the visible label and canvas layout.

VS Code discovers the bundled `SKILL.md` through the extension's `chatSkills` contribution. The skill explains MermaidDraw's `%%` comments and walks the agent through updating node declarations, relationship endpoints, native `style` targets, `%% layout` and `%% arrow` owners, and canvas-only bindings. The agent edits the Mermaid or Markdown file using its usual editing tools. Review the source diff and check the canvas in **Diagnostics**. [Skill instructions](../packages/mermaid_draw_vscode/skills/mermaid-draw/SKILL.md) · [VS Code contribution point](https://code.visualstudio.com/api/references/contribution-points#contributes.chatSkills)

## WebMCP in the browser

WebMCP is experimental. Use a compatible browser with a WebMCP-capable agent or testing client. For local testing, enable **WebMCP for testing** in Chrome or Edge, restart the browser, and run `pnpm dev` from the repository root. Open the local URL Vite prints. A hosted deployment can use its browser's origin trial. The browser must expose `document.modelContext.registerTool()` before the editor shows the **WebMCP** control. [Chrome setup](https://developer.chrome.com/docs/ai/webmcp#local-webmcp) · [Edge setup](https://learn.microsoft.com/microsoft-edge/web-ai/webmcp)

1. Open a file and expand **WebMCP** above the diagram tabs.
2. Select **Enable WebMCP** to let an agent list and switch diagram tabs. For diagnostics or a rename preview, select the diagram tab yourself and choose **Share active diagram**. Use the diagram ID shown next to the shared title in tool calls. IDs may differ from tab positions. Switching tabs keeps the existing share until you change it.
3. Ask the agent to read diagnostics or preview a flowchart node ID rename. It can use the IDs you give it. Review the changed lines under **WebMCP** and choose **Apply rename** or **Dismiss preview**.
4. Use **Download** to save the edited file. **Stop sharing diagram** revokes diagram details. **Disable WebMCP** or opening another file revokes all MermaidDraw tools for the session.

| Tool | Inputs | Result |
| --- | --- | --- |
| `mermaid_draw_list_diagrams` | None | Tab titles, session-local diagram IDs, editability, selection, and share status. |
| `mermaid_draw_select_diagram` | `diagramId` | Switches to the requested tab. An unapplied source draft blocks the switch. |
| `mermaid_draw_get_diagnostics` | `diagramId` | Validation status and any canvas error for the shared diagram. |
| `mermaid_draw_preview_node_rename` | `diagramId`, `oldId`, `newId` | Prepares a preview for the shared flowchart and returns changed line numbers. Applying it requires the editor button. |

## How a rename works

The web editor registers tools in the current tab and binds them to the open document's state. Tool calls can see diagram tab titles once enabled. A shared diagram's diagnostics may include excerpts from its source. MermaidDraw sends no network request for these tools. Your browser agent may process the returned data through its own service.

A rename walks the supported flowchart syntax and changes the node's ID wherever it serves as an identifier. It preserves explicit labels and adds an explicit label when a bare endpoint previously got its visible name from its ID. It retargets node styles, saved positions, arrow routes, and canvas-only arrow or line bindings. Subgraph renames and other diagram types are outside the preview tool's scope.

MermaidDraw checks for ID conflicts and validates the proposed source through the same flowchart conversion used by the canvas. The preview shows the affected lines and summarizes embedded canvas bindings without displaying the JSON payload. If the source changes while a preview is pending, the user must request a fresh preview before applying. Applying the rename replaces the affected Mermaid block through the normal document editor and clears its share. For Markdown, the surrounding prose and other diagrams stay intact. [Web editor](../packages/mermaid_draw_web/src/DocumentEditor.vue) · [Flowchart scene validation](../packages/mermaid_draw_web/src/flowchartScene.ts)
