import type { Edit, Skeleton } from './mappedDiagram.ts';

type Bounds = { x: number; y: number; width: number; height: number };
type Range = { start: number; end: number };
type Replacement = Range & { text: string };
type Cell = Range & { id: string; name?: string; label?: string; span: number; grid?: Grid };
type Link = Range & { id: string; from: string; to: string; operator: string; label?: string };
type Grid = { cells: Cell[]; links: Link[]; columns?: number; closing?: number };
type GridLayout = { width: number; height: number; cells: { cell: Cell; bounds: Bounds; nested?: GridLayout }[] };

const namePattern = '[A-Za-z_][A-Za-z_0-9]*';
const cellPattern = new RegExp(`(${namePattern})(?:\\["([^"\\r\\n]+)"\\])?(?::([1-9]\\d*))?(?=\\s|$)`, 'y');
const compositePattern = new RegExp(`^block(?::(${namePattern})(?:\\["([^"\\r\\n]+)"\\])?(?::([1-9]\\d*))?)?$`);
const linkPattern = new RegExp(`^(${namePattern})\\s*(?:--\\s*"([^"\\r\\n]+)"\\s*)?(<-->|-->|---|-\\.->|==>)\\s*(${namePattern})$`);
const reserved = /^(?:block|columns|end|root|default|style|class|classDef|linkStyle|interpolate|accTitle|accDescr)$/;
const safeLabel = (label: string) => Boolean(label.trim()) && !/["`<>\r\n]/.test(label);
const grid = (): Grid => ({ cells: [], links: [] });
const labelOf = (id: string, text?: string, verticalAlign = 'middle') =>
  text ? { id: `${id}:label`, text, fontSize: 16, fontFamily: 3, verticalAlign } : undefined;
const gap = 28;
const inset = 18;

function parseBlocks(lines: string[], header: number) {
  const root = grid();
  const parents: Cell[] = [];
  const names = new Set<string>();
  const links: Link[] = [];
  let offset = 0;
  for (const [index, raw] of lines.entries()) {
    const body = raw.trim();
    const lineStart = offset;
    const start = lineStart + raw.length - raw.trimStart().length;
    const end = start + body.length;
    offset += raw.length + 1;
    if (index <= header || !body || (body.startsWith('%%') && !body.startsWith('%%{'))) continue;
    const scope = parents.at(-1)?.grid ?? root;
    if (body === 'end') {
      const parent = parents.pop();
      if (!parent || !scope.cells.length) return;
      parent.end = end;
      scope.closing = lineStart;
      continue;
    }
    const columns = body.match(/^columns\s+(auto|[1-9]\d*)$/);
    if (columns) {
      if (scope.columns !== undefined || scope.cells.length) return;
      scope.columns = columns[1] === 'auto' ? 0 : Number(columns[1]);
      if (!Number.isSafeInteger(scope.columns)) return;
      continue;
    }
    const connection = body.match(linkPattern);
    if (connection) {
      const [, from, label, operator, to] = connection;
      if (from === to || (label !== undefined && (!safeLabel(label) || operator !== '-->'))) return;
      const link = { id: `block-link:${start}`, from, to, label, operator, start, end };
      scope.links.push(link);
      links.push(link);
      continue;
    }
    const composite = body.match(compositePattern);
    if (composite) {
      const [, name, label, width] = composite;
      const span = Number(width ?? 1);
      if (!Number.isSafeInteger(span) || (label !== undefined && !safeLabel(label)) ||
        (name && (reserved.test(name) || name === 'space' || names.has(name)))) return;
      if (name) names.add(name);
      const cell = { id: name ? `block:${name}` : `block-group:${start}`, name, label, span, start, end, grid: grid() };
      scope.cells.push(cell);
      parents.push(cell);
      continue;
    }
    // The native grammar permits multiple adjacent declarations on one line.
    let cursor = 0;
    while (cursor < body.length) {
      cellPattern.lastIndex = cursor;
      const token = cellPattern.exec(body);
      if (!token) return;
      const [rawCell, name, label, width] = token;
      const span = Number(width ?? 1);
      const spacer = name === 'space';
      if (!Number.isSafeInteger(span) || (label !== undefined && (!safeLabel(label) || spacer)) ||
        (!spacer && (reserved.test(name) || names.has(name)))) return;
      scope.cells.push({ id: spacer ? `block-space:${start + cursor}` : `block:${name}`,
        name: spacer ? undefined : name, label, span, start: start + cursor, end: start + cursor + rawCell.length });
      if (!spacer) names.add(name);
      cursor = cellPattern.lastIndex;
      while (/\s/.test(body[cursor] ?? '')) cursor++;
    }
  }
  if (parents.length || links.some(({ from, to }) => !names.has(from) || !names.has(to))) return;
  return { root, links, names };
}

function layoutGrid(grid: Grid): GridLayout {
  if (!grid.cells.length) return { width: 0, height: 0, cells: [] };
  const rows: { col: number; span: number; height: number; cell: Cell; nested?: GridLayout }[][] = [[]];
  const columns = grid.columns || Infinity;
  let column = 0;
  let track = 140;
  for (const cell of grid.cells) {
    if (column === columns) {
      rows.push([]);
      column = 0;
    }
    // Mermaid caps the occupied columns at the end of the current row.
    const span = Math.min(cell.span, columns - column);
    const nested = cell.grid && layoutGrid(cell.grid);
    const header = cell.label ? 26 : 0;
    const width = Math.max((cell.label ?? cell.name ?? '').length * 9 + 24, (nested?.width ?? 0) + inset * 2);
    const height = nested ? nested.height + inset * 2 + header : 56;
    rows.at(-1)!.push({ col: column, span, height, cell, nested });
    track = Math.max(track, Math.ceil(width / span));
    column += span;
  }

  const cells: GridLayout['cells'] = [];
  let y = 0;
  let width = 0;
  for (const row of rows) {
    const height = Math.max(...row.map((entry) => entry.height));
    for (const { col, span, cell, nested } of row) {
      const bounds = { x: col * (track + gap), y, width: span * (track + gap) - gap, height };
      cells.push({ cell, bounds, nested });
      width = Math.max(width, bounds.x + bounds.width);
    }
    y += height + gap;
  }
  return { width, height: y - gap, cells };
}

function connect(link: Link, from: Bounds, to: Bounds): Skeleton {
  const halfX = (box: Bounds) => box.x + box.width / 2;
  const halfY = (box: Bounds) => box.y + box.height / 2;
  const dx = halfX(to) - halfX(from) || (halfY(to) === halfY(from) ? 1 : 0);
  const dy = halfY(to) - halfY(from);
  const edge = (box: Bounds) => Math.min(box.width / 2 / Math.abs(dx), box.height / 2 / Math.abs(dy));
  const start = edge(from);
  const end = edge(to);
  const x = halfX(from) + dx * start;
  const y = halfY(from) + dy * start;
  const points: [number, number][] = [[0, 0], [halfX(to) - dx * end - x, halfY(to) - dy * end - y]];
  return { type: 'arrow', id: link.id, x, y, points, roughness: 0, strokeWidth: link.operator === '==>' ? 3 : 2,
    strokeStyle: link.operator === '-.->' ? 'dotted' : 'solid', roundness: null,
    startArrowhead: link.operator === '<-->' ? 'arrow' : null, endArrowhead: link.operator === '---' ? null : 'arrow',
    start: { id: `block:${link.from}` }, end: { id: `block:${link.to}` },
    label: labelOf(link.id, link.label) };
}

function replaced(source: string, range: Range, replacements: Replacement[]) {
  let result = '';
  let cursor = range.start;
  for (const replacement of replacements.sort((a, b) => a.start - b.start)) {
    result += source.slice(cursor, replacement.start) + replacement.text;
    cursor = replacement.end;
  }
  return result + source.slice(cursor, range.end);
}

/** Keep grid order in native block declarations and use IDs to retain links through a swap. */
export function readBlockDiagram(source: string, lines: string[], header: number) {
  const parsed = parseBlocks(lines, header);
  if (!parsed) return;
  const { root, links, names } = parsed;
  const cells = new Map<string, Bounds>();
  const nodes = new Map<string, { name: string; scope: Grid }>();
  const nestedGrids: { scope: Grid; bounds: Bounds }[] = [];
  const elements: Skeleton[] = [];
  function draw(scope: Grid, layout: GridLayout, x: number, y: number) {
    for (const { cell, bounds, nested } of layout.cells) {
      if (!nested && !cell.name) continue;
      const box = { ...bounds, x: x + bounds.x, y: y + bounds.y };
      cells.set(cell.id, box);
      if (cell.name) nodes.set(cell.id, { name: cell.name, scope });
      const text = cell.label ?? (nested ? undefined : cell.name);
      elements.push({ type: 'rectangle', id: cell.id, ...box, roughness: 0, strokeWidth: 2,
        strokeStyle: nested ? 'dashed' : 'solid', strokeColor: nested ? '#495057' : '#364fc7',
        backgroundColor: nested ? 'transparent' : '#edf2ff', fillStyle: 'solid',
        label: labelOf(cell.id, text, nested ? 'top' : 'middle') });
      if (nested && cell.grid) {
        draw(cell.grid, nested, box.x + inset, box.y + inset + (text ? 26 : 0));
        nestedGrids.push({ scope: cell.grid, bounds: box });
      }
    }
  }
  draw(root, layoutGrid(root), 0, 0);
  for (const link of links) elements.push(connect(link, cells.get(`block:${link.from}`)!, cells.get(`block:${link.to}`)!));

  function moveTo(text: string, from: Cell, to: Cell) {
    if (!from.grid) return text;
    const lineStart = source.lastIndexOf('\n', to.start - 1) + 1;
    const prefix = source.slice(lineStart, to.start);
    const indent = prefix.match(/^[ \t]*/)?.[0] ?? '';
    const lineEnd = source.indexOf('\n', to.end);
    const suffix = source.slice(to.end, lineEnd < 0 ? undefined : lineEnd);
    // A composite opener and its closing `end` need their own lines even when the old slot was inline.
    return (prefix.trim() ? `\n${indent}` : '') + text + (suffix.trim() ? `\n${indent}` : '');
  }

  function rewriteGrid(grid: Grid, edit: Edit, additions: ReadonlyMap<Grid, string[]>): Replacement[] {
    const values = grid.cells.map((cell) => {
      const before = cell.label ?? (cell.grid ? undefined : cell.name);
      const name = before === undefined ? undefined : edit.label(cell.id, before, safeLabel);
      const edits = cell.grid ? rewriteGrid(cell.grid, edit, additions) : [];
      if (name !== before) {
        const labelStart = cell.start + (cell.grid ? 'block:'.length : 0) + cell.name!.length;
        const labelEnd = labelStart + (cell.label === undefined ? 0 : cell.label.length + 4);
        edits.push({ start: labelStart, end: labelEnd, text: `["${name}"]` });
      }
      return replaced(source, cell, edits);
    });
    const moved = grid.cells.flatMap((cell, index) => {
      const { id } = cell;
      if (!cells.has(id)) return [];
      const dx = edit.movement(id, 'x');
      const dy = edit.movement(id, 'y');
      return dx || dy ? [{ index, dx, dy }] : [];
    });
    if (moved.length === 1) {
      const [{ index, dx, dy }] = moved;
      const { x, y, width, height } = cells.get(grid.cells[index].id)!;
      const dropX = x + width / 2 + dx;
      const dropY = y + height / 2 + dy;
      const target = grid.cells.findIndex(({ id }, at) => {
        const bounds = cells.get(id);
        return at !== index && bounds && dropX >= bounds.x && dropX <= bounds.x + bounds.width &&
          dropY >= bounds.y && dropY <= bounds.y + bounds.height;
      });
      if (target >= 0) {
        [values[index], values[target]] = [moveTo(values[target], grid.cells[target], grid.cells[index]),
          moveTo(values[index], grid.cells[index], grid.cells[target])];
      }
    }
    const changes = grid.cells.map(({ start, end }, index) => ({ start, end, text: values[index] }));
    for (const { id, label, start, end } of grid.links) {
      if (label === undefined) continue;
      const name = edit.label(id, label, safeLabel);
      if (name !== label) changes.push({ start, end, text: source.slice(start, end).replace(/"[^"]*"/, () => `"${name}"`) });
    }
    const statements = additions.get(grid);
    if (statements?.length) {
      const start = grid.closing ?? source.length;
      const first = grid.cells[0]?.start;
      const indent = first === undefined ? '    ' : source.slice(source.lastIndexOf('\n', first - 1) + 1, first);
      const body = statements.map((statement) => indent + statement).join('\n');
      const leading = start > 0 && source[start - 1] !== '\n' ? '\n' : '';
      const trailing = grid.closing !== undefined || source.endsWith('\n') ? '\n' : '';
      changes.push({ start, end: start, text: leading + body + trailing });
    }
    return changes;
  }

  return { elements, rewrite(edit: Edit) {
    const additions = new Map<Grid, string[]>();
    const linkedNodes = new Map(nodes);
    function add(scope: Grid, statement: string) {
      const statements = additions.get(scope);
      if (statements) statements.push(statement);
      else additions.set(scope, [statement]);
    }
    let number = 1;
    for (const { id, type, x, y, width = 0, height = 0 } of edit.created) {
      if (type !== 'rectangle') continue;
      const centerX = x + width / 2;
      const centerY = y + height / 2;
      const parent = nestedGrids.find(({ bounds }) => centerX >= bounds.x && centerX <= bounds.x + bounds.width &&
        centerY >= bounds.y && centerY <= bounds.y + bounds.height);
      const scope = parent?.scope ?? root;
      while (names.has(`Block${number}`)) number++;
      const name = `Block${number++}`;
      linkedNodes.set(id, { name, scope });
      add(scope, name);
    }
    for (const { type, startBinding, endBinding } of edit.created) {
      if (type !== 'arrow') continue;
      const from = startBinding && linkedNodes.get(startBinding.elementId);
      const to = endBinding && linkedNodes.get(endBinding.elementId);
      if (!from || !to || from === to) throw new Error('Draw the connection between two different named blocks.');
      add(from.scope === to.scope ? from.scope : root, `${from.name} --> ${to.name}`);
    }
    return replaced(source, { start: 0, end: source.length }, rewriteGrid(root, edit, additions));
  } };
}
