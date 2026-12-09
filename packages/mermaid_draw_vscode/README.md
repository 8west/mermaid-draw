# MermaidDraw for VS Code

Edit Mermaid diagrams on an Excalidraw canvas without leaving the editor.

## Use

- Open a `.mermaid`, `.md`, or `.markdown` file and select **Open in MermaidDraw** (the MermaidDraw logo) in the editor title bar, Explorer context menu, or Command Palette. You can also use **Reopen Editor With… → Diagram Canvas**.
- A `.mermaid` file shows one canvas. A Markdown file shows a tab per Mermaid diagram.
- Canvas edits update the text document immediately; save, undo, and redo work as usual. Edits to the text, from any editor, redraw the canvas.
- **MermaidDraw: Open Source Text** opens the text beside the canvas.

## Agent skill

Run `/mermaid-draw` in Copilot Chat to use the skill bundled with the extension. Name the file, the diagram heading if the file has several Mermaid blocks, and the old and new node IDs. For example, ask it to rename `Start` to `ReceiveOrder` in the **Receive the order** flowchart while preserving the label and canvas layout.

The skill guides the agent through editing relationship endpoints, style targets, layout comments, and canvas-only bindings in the source. It uses the agent's usual editing tools. Review the diff and open **Diagnostics** in MermaidDraw to check the result.

## Supported diagram types

| Diagram | Canvas support |
| --- | --- |
| Flowchart | Move and resize nodes, edit labels and relationships, and change node styling. |
| Sequence (partial) | Edit aliases, `->>`, `-->>`, `->`, and `-->` message labels, single-line notes, and labels on `loop`, `alt`, and `else`. Change colors and save drag positions. Dragging past another row changes source order within its section. Participant reordering requires all participants to be explicitly declared. Activations (`activate`/`deactivate`, `+`/`-`) draw read-only bars and follow their message. |
| Class (partial) | Edit class labels, existing members, relationship labels, and standalone or class-attached notes. Move class boxes and change fill, outline, and text colors. Relationships follow class moves; their operators and multiplicities are preserved. |
| State (partial) | Edit state and transition labels, move and color states, and style transition strokes. Add or delete states and transitions. Draw dashed rectangles for composite states and perpendicular dashed lines to split their last concurrent region. Drag existing states or connected selections between composites/regions or out to the root; aliases, notes and scoped start/end transitions follow. Ordinary transitions must stay within one region. Empty regions remain editable after reset; bends follow together-moved endpoints; partial overlap with the current composite does not re-parent to root. Reset keeps reparenting and text edits. |
| Entity relationship (partial) | Edit entity aliases, attributes, and relationship labels. Style relationship strokes. Move and color entities, and add or delete entities and relationships. Draw dashed rectangles for nested subgraphs. Drop the whole entity box inside a subgraph or outside all subgraphs to change its membership. Drag a subgraph's border to move the whole group into another subgraph. Reset keeps membership, edited relationship labels, and cardinalities. |
| Requirement (partial) | Edit declaration names, fields, and typed relationships. Renaming a title updates its relationship references and rejects duplicate names. Move, color, or delete boxes. Draw rectangles for new requirements and arrows for `traces` links. Choose Sharp, Curved, or Elbow for connectors. Create elements and change declaration kinds in source. |
| C4 (partial) | Edit element fields, relationships, positions, and styling in all five legacy C4 diagram kinds. Draw rectangles for elements, dashed rectangles for boundaries, and arrows for `Rel` relationships. |
| Quadrant chart (partial) | Double-click a point label to enter its group, then double-click again to rename it. Drag a dot to update its Mermaid `[x, y]` coordinates between `0` and `1`. Edit chart headings and add points in source. |
| Block diagram (partial) | Rename rectangular blocks and existing connection labels. Drop a block onto a sibling to swap their source order. Drag a composite by its border to swap the whole group. Spans, nested content, and links stay with their declarations. |

Use **Open Source Text** to add blocks and connections, change the grid, or move blocks between composites. The canvas supports rectangular blocks, spacers, composites, and basic links.

For supported class, sequence, state, entity relationship, requirement, and C4 connectors, stroke color, width, pattern, opacity, and roughness are saved as Mermaid comments without changing the connector's meaning.

Sequence `loop` and `alt` frames can nest. Dashed `else` dividers keep rows in their original branches during canvas reordering. Use **Open Source Text** to change the fragment structure.

State editing remains partial; see the [support plan](https://github.com/8west/mermaid-draw/blob/master/.scratch/mermaiddraw-roadmap/diagram-type-support-plan.md#state-and-entity-relationship-diagrams) for tested coverage and limitations.

Use **Text** to add a State note beside a state at the same height and within its region. Inside a composite, hold **Alt** (Option on macOS) while clicking. The note uses native `note left of` or `note right of` syntax. Edit or delete it on the canvas. **Reset styles** preserves its text and attachment.

C4 descriptions wrap inside their nodes. Person ovals default to centered text with editable alignment. Node fill, stroke, opacity, corners where available, and text styling survive save and reopen. The styling panel stays open after color changes.

Class notes support moves, fill/stroke/text colors, fill patterns, stroke width/pattern, roughness, opacity, rounded corners, and font/alignment controls. Formatting uses adjacent `%% class-note` comments. Resizing, rotation, note creation/deletion, and layer changes remain unsupported. See the [editing test matrix](https://github.com/8west/mermaid-draw/blob/master/.scratch/mermaiddraw-roadmap/diagram-type-support-plan.md#verified-editing-coverage) for verification limits.

**Reset styles** clears saved canvas formatting for supported diagrams while preserving text edits and diagram structure. Sequence and C4 save canvas-only appearance in Mermaid comments.

Other diagram types and blocks with unsupported syntax are shown as read-only source and preserved.

## Develop

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm vscode:package
```

`pnpm vscode:package` writes `packages/mermaid_draw_vscode/dist/mermaid-draw.vsix`. Install it with **Extensions: Install from VSIX…**, or run VS Code with `--extensionDevelopmentPath=packages/mermaid_draw_vscode` after building.
