---
name: mermaid-draw
description: Edit MermaidDraw diagrams in .mermaid or Markdown files, preserve canvas metadata, and rename flowchart node IDs with their references. Use for MermaidDraw source edits that affect layout or diagram identity.
---

# MermaidDraw

Mermaid source defines the diagram. Native Mermaid syntax holds relationships, labels, and supported styles. MermaidDraw stores canvas-specific formatting and extra objects in `%%` comments inside the diagram. Preserve the comments and their ownership when editing source.

## Rename a flowchart node ID

1. Locate the exact `.mermaid` diagram or Markdown Mermaid fence. Confirm the old ID identifies a node and the new ID is valid and unused by nodes, subgraphs, and canvas-only element IDs. For a display-name change, edit the label inside `[...]` and keep the ID.
2. Update the old ID wherever it names that node in a declaration or relationship endpoint, including declarations inline with an edge. Keep existing labels and relationship operators. If the node is defined only by bare endpoints, give one occurrence an explicit label equal to the old ID so the visible label stays the same.
3. Update native style targets such as `style oldId ...`. In `%% layout oldId ...` update the owner ID. In `%% arrow fromId toId ...` update the matching endpoint while keeping endpoint order. Keep the saved coordinates, arrow points, and style values.
4. In a `%% excalidraw` JSON comment, update `startBinding.elementId` and `endBinding.elementId` on canvas-only arrows or lines when they point to the renamed node. Keep the canvas-only objects' own IDs, labels, and embedded files.
5. Review the diff for stale references to the old ID in the affected diagram. Ignore matching text in labels or ordinary comments. Preserve neighboring fences and Markdown. Open the canvas and check **Diagnostics**, or report if you could only verify the source.

For other diagram types, follow that diagram's Mermaid syntax. Positional comments such as `%% sequence-layout`, `%% class-layout`, `%% graph-layout`, and `%% c4-layout` may belong to a nearby statement. Keep each comment with its owner and retain MermaidDraw's JSON payloads.
