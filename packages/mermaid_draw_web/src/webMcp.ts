type Tool = {
  name: string;
  description: string;
  inputSchema: object;
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean };
  execute: (input: Record<string, unknown>, options?: { signal: AbortSignal }) => Promise<unknown>;
};

type ModelContext = { registerTool: (tool: Tool, options: { signal: AbortSignal }) => Promise<void> };

type EditorTools = {
  listDiagrams: () => unknown;
  selectDiagram: (id: number) => unknown;
  getDiagnostics: (id: number) => unknown;
  previewNodeRename: (id: number, before: string, after: string, signal?: AbortSignal) => Promise<unknown>;
};

export function getWebMcpContext(document: Document): ModelContext | undefined {
  const context = (document as Document & { modelContext?: ModelContext }).modelContext;
  if (typeof context?.registerTool === 'function') return context;
}

const diagramId = { type: 'integer', minimum: 1, description: 'Diagram ID returned by mermaid_draw_list_diagrams.' };
const nodeId = { type: 'string', pattern: '^[A-Za-z][\\w-]*$' };

/** Register tab-scoped tools for one opt-in session. Aborting revokes every registration. */
export async function registerEditorTools(context: ModelContext, editor: EditorTools, session: AbortSignal) {
  function register(
    name: string, description: string, properties: Record<string, object>, run: Tool['execute'], readOnlyHint = true,
  ) {
    return context.registerTool({
      name, description,
      inputSchema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
      annotations: { readOnlyHint, untrustedContentHint: true },
      async execute(input, options) {
        if (session.aborted || options?.signal?.aborted) return { error: 'WebMCP tool call cancelled.' };
        if ('diagramId' in properties && (!Number.isSafeInteger(input?.diagramId) || Number(input.diagramId) < 1)) {
          return { error: 'Pass a diagram ID from mermaid_draw_list_diagrams.' };
        }
        try {
          const result = await run(input, options);
          return session.aborted || options?.signal?.aborted ? { error: 'WebMCP tool call cancelled.' } : result;
        } catch (error) {
          return { error: error instanceof Error ? error.message : 'MermaidDraw could not complete the tool call.' };
        }
      },
    }, { signal: session });
  }

  await Promise.all([
    register('mermaid_draw_list_diagrams', 'List diagram tabs and their IDs in the open MermaidDraw document.', {},
      async () => editor.listDiagrams()),
    register('mermaid_draw_select_diagram', 'Switch to a MermaidDraw diagram tab.', { diagramId },
      async (input) => editor.selectDiagram(input.diagramId as number), false),
    register('mermaid_draw_get_diagnostics', 'Read canvas validation status and errors for the diagram the user shared.', { diagramId },
      async (input) => editor.getDiagnostics(input.diagramId as number)),
    register('mermaid_draw_preview_node_rename', 'Show a flowchart node ID rename for user review without applying it. The user must share the flowchart first.',
      { diagramId, oldId: nodeId, newId: nodeId }, async (input, options) => {
        if (typeof input.oldId !== 'string' || typeof input.newId !== 'string') {
          return { error: 'Pass the existing and proposed node IDs as strings.' };
        }
        return editor.previewNodeRename(input.diagramId as number, input.oldId, input.newId, options?.signal);
      }, false),
  ]);
}
