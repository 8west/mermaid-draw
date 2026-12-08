import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import { parseMermaidToExcalidraw } from '@excalidraw/mermaid-to-excalidraw';
import { readCanvasExtras } from '@mermaid-draw/core/canvas-extras';
import { readFlowchart, restorePositions } from '@mermaid-draw/core/flowchart';

/** Prepare and validate the same flowchart scene for rendering and rename previews. */
export async function loadFlowchartScene(source: string) {
  const extras = readCanvasExtras(source);
  const diagram = readFlowchart(source);
  const parsed = diagram.nodeIds.size ? await parseMermaidToExcalidraw(extras.mermaid) : undefined;
  const converted = parsed ? convertToExcalidrawElements(parsed.elements, { regenerateIds: false }) : [];
  const scene = restorePositions(converted, diagram);
  const ids = new Set(scene.map(({ id }) => id));
  if ([...diagram.nodeIds].some((id) => !ids.has(id))) throw new Error('Converter did not preserve all Mermaid node IDs.');
  for (const element of extras.elements) {
    if (ids.has(element.id)) throw new Error(`Duplicate canvas element ID: ${element.id}.`);
    ids.add(element.id);
  }
  return { extras, diagram, converted, scene, files: { ...parsed?.files, ...extras.files } };
}
