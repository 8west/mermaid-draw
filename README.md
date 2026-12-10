<div align="center">
  <img src="./packages/mermaid_draw_web/src/assets/mermaid-pencil.svg" width="104" height="104" alt="MermaidDraw logo" />
  <h1 align="center" style="font-variant-caps: small-caps">MermaidDraw</h1>
</div>
<p align="center"><strong>Edit Mermaid diagrams without leaving Mermaid behind.</strong></p>
<p align="center">
  <a href="https://8west.github.io/mermaid-draw/" target="_blank" rel="noopener noreferrer"><strong>Try it in your browser</strong></a> &nbsp;·&nbsp;
  <a href="https://github.com/8west/mermaid-draw/releases/latest"><strong>VS Code extension</strong></a> &nbsp;·&nbsp;
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="#develop">Develop</a>
</p>

---

MermaidDraw pairs an Excalidraw canvas with editable Mermaid source. It runs entirely in your browser: no account, backend, or file uploads.

## Supported documents and diagrams

Open a standalone Mermaid file (`.mermaid`) or a Markdown document (`.md`, `.markdown`) with one tab per Mermaid code block. Each diagram tab shows its type beneath its name, including recognized read-only diagrams. The web and VS Code editors support the same canvas operations:

| Diagram | Canvas support |
| --- | --- |
| Flowchart | Move and resize nodes, change styling, and edit parallel relationships independently. Delete a subgraph outline to unwrap the group. |
| Sequence (partial) | Edit aliases, message and fragment labels, participant box titles, and single-line notes. Reorder messages inside their branch. Participant lifelines honor `create` and `destroy`, and message numbers follow `autonumber`. |
| Class (partial) | Draw rectangles for classes and arrows for associations. Edit and move nested namespaces and their classes. Delete classes or individual relationships. Edit class labels, members, relationship labels, and notes. Move and color class boxes while preserving UML operators and multiplicities. |
| State (partial) | Edit state and transition labels, move and color states, and style transition strokes. Add or delete states, transitions, and attached notes. Draw a dashed rectangle for a composite state and a dashed line inside it for a concurrent region. Drag existing states or connected selections into another composite or region, or out to the root. |
| Entity relationship (partial) | Edit entity aliases, attributes, and relationship labels. Style relationship strokes. Add, move, color, or delete entities; add or delete relationships. Draw a dashed rectangle for a subgraph. Drag an entity fully inside a subgraph to change its membership, or clear all subgraphs to move it to the root. Drag a subgraph's border to nest the whole group inside another subgraph. |
| Requirement (partial) | Edit declaration names and fields, move and color boxes, and edit or reconnect all seven relationship types. Double-click a title to rename it and update its relationships. Duplicate names are rejected. Draw a rectangle to add a requirement; new arrows default to `traces`. Change declaration kinds or create elements in source. |
| C4 (partial) | Edit labels, technology/type, descriptions, relationships, positions, and styling in Context, Container, Component, Dynamic, and Deployment diagrams. Draw rectangles for new elements, dashed rectangles for boundaries, and arrows for `Rel` relationships. Unsupported C4 calls remain read-only. |
| Quadrant chart (partial) | Rename points and drag their dots on the chart. Positions are written as native Mermaid `[x, y]` values. Edit chart headings and add points in source. |
| Block diagram (partial) | Draw rectangles to add blocks and arrows to connect them. Rename blocks and connection labels. Drop a block onto a sibling to swap their source order. Column spans, nested content, and link IDs travel with their declarations. |

Drag a quadrant dot to move it. Its coordinates stay between `0` and `1`. Double-click the point label to enter its group, then double-click again to edit the text. Edit axes and quadrant headings in **SOURCE**. [Quadrant chart example](tests/diagrams/quadrant.md#impact-and-effort)

In a block diagram, draw a rectangle to append a block to its grid. The rectangle's center decides which grid receives it. An arrow between two named blocks creates a Mermaid `-->` connection. Drop a block over a sibling to swap their order or drag a composite by its border to swap the whole group. Use **SOURCE** to change nesting or column counts. [Block diagram example](tests/diagrams/block.md#service-grid)

In a class diagram, draw a rectangle to create a named class and an arrow between classes to add a Mermaid `-->` association. Select a class or connection and press **Delete**. Deleting a class also removes its connections and attached notes. Use source to change a relationship's UML operator or multiplicities. [Class diagram example](tests/diagrams/class.md#create-and-connect-classes)

Select a namespace border to move the classes it contains. Double-click an explicit namespace title to change its display label. Draw a class inside a namespace to declare it there. Use source to add or restructure namespaces. [Namespace example](tests/diagrams/class.md#nested-namespaces)

Flowchart arrows with the same endpoints can carry separate routes and labels. MermaidDraw assigns native edge IDs to unnamed parallel arrows when a canvas edit first changes the source. **Reset styles** clears the saved routes and keeps edge IDs. Deleting just a subgraph outline keeps its descendants and their links. Links to the deleted outline are removed. [Parallel links example](tests/diagrams/flowchart.md#parallel-links-in-subgraphs)

For supported class, sequence, state, entity relationship, requirement, and C4 connectors, stroke color, width, pattern, opacity, and roughness are saved as Mermaid comments. These visual overrides do not change relationship or message semantics.

In state, entity relationship, and requirement diagrams, drag a connector's middle handle to add a bend. Bends are saved with the relationship and survive download and reopen. When both endpoints move together during State reparenting, its bends move with them. **Reset styles** restores automatic routing without changing the relationship.

State reparenting preserves source IDs, aliases, nested content, attached notes, and transition stroke formatting. Start/end transitions follow the moved state into its new scope. Ordinary transition endpoints must stay together in one region; invalid splits and duplicate source IDs are rejected without changing the source. A state partly crossing its current composite boundary stays in that composite; dropping fully outside moves it to the root. Empty concurrent regions remain editable after reset in horizontal and vertical layouts. New dashed separators split the last region, perpendicular to its flow, and retain their drawn position in layout comments. **Reset styles** clears those overrides without undoing reparenting or text edits.

State behavior remains partial; see the [support plan](.scratch/mermaiddraw-roadmap/diagram-type-support-plan.md#state-and-entity-relationship-diagrams) for tested coverage and limitations.

To add a State note, use **Text** beside a state at the same height and within its region. Inside a composite, hold **Alt** (Option on macOS) while clicking to place free text. MermaidDraw writes `note left of` or `note right of` and saves the canvas position. Edit the note's text, move it, or change its fill or outline. **Reset styles** clears the saved formatting and position while preserving the note text and attachment. [State note example](tests/diagrams/state.md#state-notes)

Draw an arrow between entities to add a relationship. Select its connector and use **Arrowheads** to change cardinality. **Circle (outline)** maps to zero or one and **Crow's foot (many)** maps to zero or more. Double-click the relationship label to edit it. **Reset styles** restores the connector's native appearance and keeps the edited label and cardinalities. [Entity relationship example](tests/diagrams/entity-relationship.md#relationship-creation-and-cardinality)

For an ER diagram, enlarge the destination subgraph if the whole entity box will not fit below its title. The entity keeps its ID, alias, and attributes; its relationships can cross subgraph boundaries. **Reset styles** restores automatic layout without undoing membership changes. Place text inside an entity to add an attribute.

Requirement connectors also support **Sharp**, **Curved**, and **Elbow**. Curved rounds an existing bend; a two-point connector is still straight. Elbow routes in right angles. Neither changes the Mermaid relationship type.

C4 descriptions wrap inside their nodes. Text in person ovals starts centered and can be aligned left, center, or right. Node styling includes fill and stroke colors and patterns, stroke width, roughness, opacity, rounded corners where available, and text color, font, and size. The styling panel stays open after color changes. **Reset styles** clears the canvas overrides while keeping diagram content.

Class notes support repeated moves, fill/stroke/text colors, fill pattern, stroke width/pattern, roughness, opacity, rounded corners, and font/alignment controls. Note formatting is stored in an adjacent `%% class-note` comment; reset preserves note text and class attachment. Resizing, rotation, note creation/deletion, and layer changes are not supported canvas operations.

See the [editing test matrix](.scratch/mermaiddraw-roadmap/diagram-type-support-plan.md#verified-editing-coverage) for browser-tested operations, mapping-only checks, and remaining gaps. A visible Excalidraw control is not evidence of Mermaid round-trip support.

Other diagram types and blocks with unsupported syntax are shown as read-only source and preserved.

## Features

- Save canvas layout and arrow routing in Mermaid comments; Mermaid-native styles stay in the source.
- Reset canvas formatting for supported diagrams without undoing content edits or reordering.
- Open Markdown files with multiple diagrams in separate tabs while preserving prose and unsupported diagram blocks.
- Use the standalone web editor offline, or edit the same files in VS Code with live synchronization to the text document.
- Use the experimental WebMCP tools to navigate the web editor and review flowchart node ID renames. In VS Code, use the bundled `/mermaid-draw` skill for metadata-aware source edits. See [Agent tools](docs/AgentTools.md).

Sequence diagrams show `loop`, `opt`, `alt`, `par`, `critical`, and `break` frames. Dash dividers mark `else`, `and`, and `option` branches. Double-click a condition, branch, or participant box title to edit it. Messages support bidirectional, crossed, asynchronous, half-arrow, and central connection syntax. Activation bars, lifeline boundaries, and message numbers follow the Mermaid source. Add or restructure fragments, participant boxes, and lifecycle directives in source. [Sequence example](tests/diagrams/sequence.md#critical-work-and-participant-lifetimes)

## Quick start

1. **Open** a `.mermaid`, `.md`, or `.markdown` file. In Markdown, each diagram has its own tab.
2. **Edit** a supported diagram on the canvas or change the full document in the **SOURCE** tab. Sequence colors and positions are saved in comments that other Mermaid renderers ignore. Class box colors are saved as native Mermaid `style` statements. **Reset styles** restores original formatting in flowcharts and clears saved colors and positions in sequence and class diagrams.
3. **Download** the updated file. Canvas edits replace only the edited Mermaid blocks; prose, other code fences, and unsupported diagram types are preserved.

The editor opens with a sample flowchart if you want to try it without a file.

## Develop

Use Node.js 24 LTS and pnpm 12.21.0. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open <http://127.0.0.1:5173/>.

If Vite reports that a new workspace package export is missing, restart `pnpm dev`, then reload the browser to clear Vite's cached package exports.

If port 5173 is already in use, stop the existing dev server or run `pnpm --filter mermaid-draw-web dev --port 5174` and open <http://127.0.0.1:5174/>.

## Test and build

Open the test document for the diagram type you want to check:
[flowchart](tests/diagrams/flowchart.md), [sequence](tests/diagrams/sequence.md), [class](tests/diagrams/class.md), [state](tests/diagrams/state.md), [entity relationship](tests/diagrams/entity-relationship.md), [requirement](tests/diagrams/requirement.md), or [C4](tests/diagrams/c4.md).

The first diagram matches the linked Mermaid documentation. Each feature heading becomes a tab; later tabs cover other official examples or project-specific editing cases. The unit tests open every block, and the browser tests use these same documents for edits, downloads, and reopening.

```sh
pnpm test
pnpm build
```

The production build type-checks the web app and writes `packages/mermaid_draw_web/dist/index.html`. It embeds scripts, styles, icons, and fonts. Open it directly in a modern browser to use it offline.

After building, run the Playwright smoke suite:

```sh
pnpm exec playwright install chromium
pnpm test:smoke
```

The suite covers offline editing and export, VS Code text synchronization, and diagram-specific editing. C4 browser tests check that consecutive color changes keep the styling panel open and that node styles survive download, reopen, and reset. On machines where Chromium startup times out under parallel load, run `node --test --test-concurrency=1 "tests/browser/*.smoke.ts"`. See the [monorepo guide](./docs/MonoRepo.md) for package responsibilities.

## VS Code extension

Download the latest [MermaidDraw VSIX from GitHub Releases](https://github.com/8west/mermaid-draw/releases/latest).

### Install and use

1. Download `mermaid-draw.vsix` from the latest release.
2. In VS Code, run **Extensions: Install from VSIX...** and select the downloaded file.
3. Open a `.mermaid`, `.md`, or `.markdown` file. Choose **Open in MermaidDraw** from the editor title menu, Explorer context menu, or Command Palette.
4. Edit supported diagrams on the canvas. For Markdown, use the diagram tabs to switch between diagrams.
5. Use **Open Source Text** in the editor title menu to open the document in the regular text editor. Text and canvas edits stay synchronized.

The extension uses the VS Code text document as the source of truth and supports the same diagrams as the web editor. Use **Diagnostics** to see a diagram's status.

To build an installable package from source:

```sh
pnpm vscode:package
```

Then run **Extensions: Install from VSIX…** with `packages/mermaid_draw_vscode/dist/mermaid-draw.vsix`.
