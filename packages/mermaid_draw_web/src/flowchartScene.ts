import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import { parseMermaidToExcalidraw } from '@excalidraw/mermaid-to-excalidraw';
import { readCanvasExtras } from '@mermaid-draw/core/canvas-extras';
import { readFlowchart, restorePositions, stabilizeFlowchartEdges } from '@mermaid-draw/core/flowchart';

/** Prepare and validate the same flowchart scene for rendering and rename previews. */
export async function loadFlowchartScene(source: string) {
  const extras = readCanvasExtras(source);
  const diagram = readFlowchart(source);
  const editingSource = stabilizeFlowchartEdges(diagram);
  const editingDiagram = editingSource === diagram.source ? diagram : readFlowchart(editingSource);
  const mermaid = editingSource === source ? extras.mermaid : readCanvasExtras(editingSource).mermaid;
  const parsed = diagram.nodeIds.size ? await parseMermaidToExcalidraw(mermaid) : undefined;
  const pending = new Map<string, typeof editingDiagram.relationships>();
  for (const edge of editingDiagram.relationships) {
    const pair = `${edge.start} ${edge.end}`;
    const entries = pending.get(pair);
    if (entries) entries.push(edge);
    else pending.set(pair, [edge]);
  }
  const sourceEdges = new Map<string, (typeof editingDiagram.relationships)[number]>();
  const skeletons = parsed?.elements.map((element) => {
    if (element.type !== 'arrow' || !element.start?.id || !element.end?.id) return element;
    const candidates = pending.get(`${element.start.id} ${element.end.id}`);
    if (!candidates?.length) return element;
    const labelIndex = candidates.findIndex(({ label }) => label === (element.label?.text ?? ''));
    const [edge] = candidates.splice(Math.max(0, labelIndex), 1);
    sourceEdges.set(edge.key, edge);
    return { ...element, id: edge.key };
  }) ?? [];
  const converted = convertToExcalidrawElements(skeletons, { regenerateIds: false });
  const scene = restorePositions(converted, editingDiagram);
  const ids = new Set(scene.map(({ id }) => id));
  if ([...diagram.nodeIds].some((id) => !ids.has(id))) throw new Error('Converter did not preserve all Mermaid node IDs.');
  for (const element of extras.elements) {
    if (ids.has(element.id)) throw new Error(`Duplicate canvas element ID: ${element.id}.`);
    ids.add(element.id);
  }
  return { extras, diagram, editingSource, sourceEdges, converted, scene, files: { ...parsed?.files, ...extras.files } };
}
