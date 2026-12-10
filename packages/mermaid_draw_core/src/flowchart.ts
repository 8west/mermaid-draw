import type { ExcalidrawElement, ExcalidrawLinearElement } from '@excalidraw/excalidraw/element/types';

type Point = [number, number];
export const ARCHITECT_ROUGHNESS = 0;

type Appearance = Partial<Pick<ExcalidrawElement, 'fillStyle' | 'strokeStyle' | 'opacity'>>;
type Head = NonNullable<ExcalidrawLinearElement['startArrowhead']>;
type Position = { x: number; y: number; width?: number; height?: number; roundness?: ExcalidrawElement['roundness']; roughness?: number; appearance?: Appearance };
type ArrowLayout = {
  points: { x: number; y: number }[]; start: boolean; end: boolean; stroke: string; width: number; roughness?: number;
  appearance?: Appearance; startArrowhead?: Head; endArrowhead?: Head;
};
type NodeStyle = Partial<Pick<ExcalidrawElement, 'strokeColor' | 'backgroundColor' | 'strokeWidth'>>;
type Relationship = { start: string; end: string; label: string; id?: string; key: string; line: number;
  routeLine?: number; route?: ArrowLayout; scope?: string };
type Diagram = {
  nodeIds: Set<string>;
  subgraphIds: Set<string>;
  positions: Map<string, Position>;
  arrows: Map<string, ArrowLayout>;
  relationships: Relationship[];
  subgraphs: Map<string, { start: number; end: number; direction?: number; parent?: string }>;
  membership: Map<string, string | undefined>;
  styles: Map<string, NodeStyle>;
  source: string;
  repairs: string[];
};

const endpoint = String.raw`([A-Za-z][\w-]*)(?:\[([^\[\]]+)\])?`;
const edge = new RegExp(String.raw`^(\s*)${endpoint}\s*(?:[A-Za-z][\w-]*@\s*)?(<-->|-->|---)(?:\s*\|([^|\r\n]+)\|)?\s*${endpoint}\s*$`, 'd');
const declaration = new RegExp(String.raw`^\s*${endpoint}\s*$`);
const layout = /^\s*%% layout ([A-Za-z][\w-]*)\s+(.+)$/;
const arrowLayout = /^\s*%% arrow ([A-Za-z][\w-]*) ([A-Za-z][\w-]*) (.+)$/;
const idArrowLayout = /^\s*%% arrow ([A-Za-z][\w-]*) (\{.+\})\s*$/;
const styleLine = /^\s*style ([A-Za-z][\w-]*) (.+?)\s*$/;
const editorFormattingComment = /^\s*%%\s*(?:layout|arrow|excalidraw)(?:\s|$)/;
const subgraphHeader = /^\s*subgraph\s+(?:([A-Za-z][\w-]*)(?:\s*\[[^\]\r\n]+\])?|[^\[\]\r\n]+)\s*$/;
const subgraphDirection = /^\s*direction\s+(?:TB|TD|BT|RL|LR)\s*$/;
const subgraphEnd = /^\s*end\s*$/;
const color = /^(?:#[\da-f]{3,8}|[a-z]+)$/i;
const reservedNodeIds = new Set([
  'end', 'graph', 'flowchart', 'subgraph', 'direction', 'style', 'class', 'classdef',
  'linkstyle', 'click', 'call', 'callback', 'href', 'interpolate', 'default', 'acctitle', 'accdescr',
  'lr', 'rl', 'tb', 'td', 'bt',
]);

/** Reset editor formatting while retaining Mermaid styles from the loaded source. */
export function resetCanvasFormatting(source: string, originalSource: string): string {
  const sourceLines = source.split('\n');
  const currentStyles = sourceLines.filter((line) => styleLine.test(line));
  const originalStyles = originalSource.split('\n').filter((line) => styleLine.test(line));
  const stylesChanged = currentStyles.length !== originalStyles.length
    || currentStyles.some((line, index) => line !== originalStyles[index]);
  const lines = sourceLines.filter((line) => !editorFormattingComment.test(line) && !(stylesChanged && styleLine.test(line)));
  if (stylesChanged) {
    const insertAt = lines.at(-1) === '' ? lines.length - 1 : lines.length;
    lines.splice(insertAt, 0, ...originalStyles);
  }
  return lines.join('\n');
}

/** Generate a short Mermaid ID without using the editor's internal element ID. */
export function chooseNodeId(label: string, usedIds: ReadonlySet<string>): string {
  const slug = label.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40).replace(/_+$/g, '');
  const base = !slug ? 'node' : /^[a-z]/.test(slug) && !reservedNodeIds.has(slug) ? slug : `node_${slug}`;
  let id = base;
  for (let suffix = 2; usedIds.has(id); suffix++) id = `${base}_${suffix}`;
  return id;
}

/** Rename an untouched placeholder before it can have source-authored relationships. */
export function renameNewNode(source: string, before: string, after: string): string {
  if (before === after) return source;
  return source.split('\n').map((line, index) => {
    if (index === 0) return line;
    if (line.match(declaration)?.[1] === before) {
      const start = line.length - line.trimStart().length;
      return line.slice(0, start) + after + line.slice(start + before.length);
    }
    if (line.match(layout)?.[1] === before || line.match(styleLine)?.[1] === before) {
      return line.replace(/^(\s*(?:%% layout|style)\s+)\S+/, `$1${after}`);
    }
    return line;
  }).join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isOptionalRoughness(value: unknown): value is number | undefined {
  return value === undefined || value === 0 || value === 1 || value === 2;
}

const fillStyles = ['solid', 'hachure', 'cross-hatch', 'zigzag'] as const;
const strokeStyles = ['solid', 'dashed', 'dotted'] as const;
const heads: readonly Head[] = ['arrow', 'bar', 'dot', 'circle', 'circle_outline', 'triangle', 'triangle_outline',
  'diamond', 'diamond_outline', 'crowfoot_one', 'crowfoot_many', 'crowfoot_one_or_many'];

function isOptionalChoice<T extends string>(value: unknown, choices: readonly T[]): value is T | undefined {
  return value === undefined || choices.some((choice) => choice === value);
}

function isAppearance(value: unknown): value is Appearance | undefined {
  return value === undefined || (isRecord(value)
    && isOptionalChoice(value.fillStyle, fillStyles)
    && isOptionalChoice(value.strokeStyle, strokeStyles)
    && (value.opacity === undefined || (isFiniteNumber(value.opacity) && value.opacity >= 0 && value.opacity <= 100)));
}

/** Return only non-default appearance; exclude all other fields even for full canvas elements. */
export function appearanceOverrides({ fillStyle, strokeStyle, opacity }: Appearance): Appearance | undefined {
  const overrides: Appearance = {
    ...(fillStyle !== undefined && fillStyle !== 'solid' ? { fillStyle } : {}),
    ...(strokeStyle !== undefined && strokeStyle !== 'solid' ? { strokeStyle } : {}),
    ...(opacity !== undefined && opacity !== 100 ? { opacity } : {}),
  };
  return Object.keys(overrides).length ? overrides : undefined;
}

function readPosition(payload: string, line: number): Position {
  let value: unknown;
  if (payload.trimStart().startsWith('{')) {
    try { value = JSON.parse(payload); } catch { throw new Error(`Invalid layout JSON at line ${line}.`); }
  } else {
    // Keep older POC files readable; any subsequent canvas edit writes JSON.
    const parts = payload.trim().split(/\s+/);
    if (parts.length === 2 || parts.length === 4) {
      const [x, y, width, height] = parts.map(Number);
      value = { x, y, width, height };
    }
  }
  if (!isRecord(value) || !isFiniteNumber(value.x) || !isFiniteNumber(value.y)
    || (value.width !== undefined && (!isFiniteNumber(value.width) || value.width <= 0))
    || (value.height !== undefined && (!isFiniteNumber(value.height) || value.height <= 0))) {
    throw new Error(`Invalid node layout at line ${line}. Expected numeric x and y, and optional positive width and height.`);
  }
  const roundness = value.roundness === null ? null
    : isRecord(value.roundness) && value.roundness.type === 3 ? { type: 3 as const } : undefined;
  if (!isOptionalRoughness(value.roughness)) throw new Error(`Invalid node roughness at line ${line}.`);
  if (value.v !== undefined && value.v !== 1) throw new Error(`Unsupported node layout version at line ${line}.`);
  if (!isAppearance(value.appearance)) throw new Error(`Invalid node appearance at line ${line}.`);
  return { x: value.x, y: value.y, width: value.width, height: value.height, roundness, roughness: value.roughness,
    appearance: appearanceOverrides(value.appearance ?? {}) };
}

function isArrowLayout(value: unknown): value is ArrowLayout {
  if (!isRecord(value)) return false;
  const { points, start, end, stroke, width, roughness } = value;
  return typeof start === 'boolean' && typeof end === 'boolean'
    && typeof stroke === 'string' && color.test(stroke) && typeof width === 'number' && width > 0 && Number.isFinite(width)
    && isOptionalRoughness(roughness)
    && (value.v === undefined || value.v === 1) && isAppearance(value.appearance)
    && isOptionalChoice(value.startArrowhead, heads) && isOptionalChoice(value.endArrowhead, heads)
    && Array.isArray(points) && points.length >= 2 && points.every(
      (point) => isRecord(point) && isFiniteNumber(point.x) && isFiniteNumber(point.y),
    );
}

function nativeEdgeId(line: string, match: RegExpMatchArray) {
  return line.slice(match.indices![2][1], match.indices![4][0]).match(/([A-Za-z][\w-]*)@\s*$/)?.[1];
}

/** Give implicit parallel edges native identities when a canvas edit first writes the source. */
export function stabilizeFlowchartEdges(diagram: Diagram) {
  const counts = new Map<string, number>();
  const named = new Set([...diagram.nodeIds, ...diagram.relationships.flatMap(({ id }) => id ? [id] : [])]);
  for (const { start, end } of diagram.relationships) {
    const pair = `${start} ${end}`;
    counts.set(pair, (counts.get(pair) ?? 0) + 1);
  }
  const source = diagram.source.split('\n');
  let number = 1;
  for (const { start, end, id, line } of diagram.relationships) {
    if (id || counts.get(`${start} ${end}`) === 1) continue;
    while (named.has(`mermaidEdge${number}`)) number++;
    const name = `mermaidEdge${number++}`;
    const operator = source[line].match(edge)!.indices![4][0];
    source[line] = `${source[line].slice(0, operator)}${name}@${source[line].slice(operator)}`;
  }
  return source.join('\n');
}

/** Validate editable flowchart syntax while preserving supported Mermaid structure. */
export function readFlowchart(source: string): Diagram {
  return parseFlowchart(source, true);
}

function parseFlowchart(source: string, validateRoutes: boolean): Diagram {
  const lines = source.split('\n');
  if (!/^(?:flowchart|graph)\s+(LR|RL|TB|TD|BT)\s*$/.test(lines[0].trim())) {
    throw new Error('Start with flowchart LR, RL, TB, TD, or BT.');
  }
  const nodeIds = new Set<string>();
  const subgraphIds = new Set<string>();
  const positions = new Map<string, Position>();
  const arrows = new Map<string, ArrowLayout>();
  const styles = new Map<string, NodeStyle>();
  const relationships: Relationship[] = [];
  const namedEdges = new Map<string, Relationship>();
  const pairs = new Map<string, Relationship[]>();
  const byLine = new Map<number, Relationship>();
  const subgraphs: Diagram['subgraphs'] = new Map();
  const membership: Diagram['membership'] = new Map();
  const scopes: string[] = [];
  const repairs: string[] = [];
  // Mermaid numbers all groups in closing order, including ones with explicit IDs.
  const groupIds = new Map<number, string>();
  const openings: number[] = [];
  for (const [index, line] of lines.entries()) {
    if (subgraphHeader.test(line)) openings.push(index);
    else if (subgraphEnd.test(line)) {
      const start = openings.pop();
      if (start === undefined) throw new Error(`Unexpected subgraph end at line ${index + 1}.`);
      const explicit = lines[start].match(subgraphHeader)![1];
      groupIds.set(start, explicit ?? `subGraph${groupIds.size}`);
    }
  }
  if (openings.length) throw new Error(`Unclosed flowchart subgraph at line ${openings.at(-1)! + 1}.`);
  const register = (id: string) => {
    nodeIds.add(id);
    if (!membership.has(id)) membership.set(id, scopes.at(-1));
  };
  for (const [index, line] of lines.entries()) {
    if (index === 0) continue;
    const connection = line.match(edge);
    if (connection) {
      const start = connection[2];
      const end = connection[6];
      const id = nativeEdgeId(line, connection);
      if (id && namedEdges.has(id)) throw new Error(`Duplicate edge ID ${id} at line ${index + 1}.`);
      const relationship = { start, end, label: connection[5] ?? '', id, scope: scopes.at(-1),
        key: id ? `flow-edge:${id}` : `flow-edge:line:${index}`, line: index };
      relationships.push(relationship);
      byLine.set(index, relationship);
      if (id) namedEdges.set(id, relationship);
      const pair = `${start} ${end}`;
      const existing = pairs.get(pair);
      if (existing) existing.push(relationship);
      else pairs.set(pair, [relationship]);
      register(start);
      register(end);
    } else {
      const id = groupIds.get(index);
      if (id) {
        if (subgraphIds.has(id)) throw new Error(`Duplicate subgraph ID ${id} at line ${index + 1}.`);
        subgraphs.set(id, { start: index, end: -1, parent: scopes.at(-1) });
        register(id);
        scopes.push(id);
        subgraphIds.add(id);
      } else if (subgraphEnd.test(line)) {
        const scope = scopes.pop();
        if (!scope) throw new Error(`Unexpected subgraph end at line ${index + 1}.`);
        subgraphs.get(scope)!.end = index;
        continue;
      } else if (subgraphDirection.test(line)) {
        const scope = scopes.at(-1);
        if (!scope) throw new Error(`Subgraph direction outside a subgraph at line ${index + 1}.`);
        const group = subgraphs.get(scope)!;
        if (group.direction !== undefined) throw new Error(`Duplicate subgraph direction at line ${index + 1}.`);
        group.direction = index;
        continue;
      }
      const node = line.match(declaration);
      if (node && (node[2] || !reservedNodeIds.has(node[1].toLowerCase()))) register(node[1]);
    }
  }
  if (scopes.length) throw new Error(`Unclosed flowchart subgraph ${scopes.at(-1)}.`);
  const legacyKeys = new Map<string, number>();
  for (const { start, end } of relationships) {
    const key = `${start}_${end}`;
    legacyKeys.set(key, (legacyKeys.get(key) ?? 0) + 1);
  }
  for (const [index, line] of lines.entries()) {
    if (index === 0) continue;
    const lineNumber = index + 1;
    const position = line.match(layout);
    const route = line.match(arrowLayout);
    const idRoute = line.match(idArrowLayout);
    const style = line.match(styleLine);
    const connection = line.match(edge);
    const node = line.match(declaration);
    if (position) {
      const [, target, payload] = position;
      const owner = lines[index - 1].match(declaration);
      const id = nodeIds.has(target) ? target : owner?.[2] ? owner[1] : undefined;
      if (!id) throw new Error(`Node layout at line ${lineNumber} references missing node ${target}.`);
      if (positions.has(id)) throw new Error(`Duplicate node layout for ${id} at line ${lineNumber}.`);
      positions.set(id, readPosition(payload, lineNumber));
      if (id !== target) {
        lines[index] = line.replace(/^(\s*%% layout )\S+/, `$1${id}`);
        repairs.push(`line ${lineNumber}: ${target} -> ${id}`);
      }
    } else if (line.trimStart().startsWith('%% layout')) {
      throw new Error(`Invalid layout at line ${lineNumber}. Expected: %% layout ID {"x":0,"y":0}.`);
    } else if (idRoute || route) {
      const oldStart = route?.[1];
      const oldEnd = route?.[2];
      const json = idRoute?.[2] ?? route![3];
      const adjacent = byLine.get(index - 1);
      const matches = pairs.get(`${oldStart} ${oldEnd}`) ?? [];
      const owner = idRoute ? namedEdges.get(idRoute[1]) : adjacent && (matches.includes(adjacent) || !matches.length)
        ? adjacent : matches.length === 1 ? matches[0] : undefined;
      if (!owner) throw new Error(`Arrow layout at line ${lineNumber} has a missing or ambiguous relationship.`);
      const { start, end } = owner;
      if (owner.routeLine !== undefined) throw new Error(`Duplicate arrow layout for ${start} -> ${end} at line ${lineNumber}.`);
      owner.routeLine = index;
      if (validateRoutes) {
        let value: unknown;
        try { value = JSON.parse(json); } catch { throw new Error(`Invalid arrow JSON at line ${lineNumber}.`); }
        if (!isArrowLayout(value)) throw new Error(`Invalid or unsupported arrow layout at line ${lineNumber}.`);
        owner.route = value;
        if (legacyKeys.get(`${start}_${end}`) === 1) arrows.set(`${start}_${end}`, value);
      }
      if (!idRoute && !matches.length) {
        lines[index] = line.replace(/^(\s*%% arrow )\S+ \S+/, `$1${start} ${end}`);
        repairs.push(`line ${lineNumber}: ${oldStart} -> ${oldEnd} is now ${start} -> ${end}`);
      }
    } else if (line.trimStart().startsWith('%% arrow ')) {
      throw new Error(`Invalid arrow layout at line ${lineNumber}.`);
    } else if (style) {
      const [, id, properties] = style;
      if (!nodeIds.has(id)) throw new Error(`Style at line ${lineNumber} references missing node ${id}.`);
      const values = { ...styles.get(id) };
      for (const property of properties.split(',')) {
        const [name, rawValue] = property.split(':').map((part) => part.trim());
        const value = rawValue?.replace(/;$/, '');
        if (value && name === 'stroke' && color.test(value)) values.strokeColor = value;
        else if (value && name === 'fill' && color.test(value)) values.backgroundColor = value;
        else if (value && name === 'stroke-width' && /^\d+(?:\.\d+)?px$/.test(value) && parseFloat(value) > 0) {
          values.strokeWidth = parseFloat(value);
        } else throw new Error(`Unsupported node style at line ${lineNumber}: ${property}.`);
      }
      styles.set(id, values);
    } else if (subgraphHeader.test(line) || subgraphDirection.test(line) || subgraphEnd.test(line)) {
      continue;
    } else if (!connection && !(node && nodeIds.has(node[1])) && line.trim() && !line.trimStart().startsWith('%%')) {
      throw new Error(`Unsupported syntax at line ${lineNumber}. Use A[Label] or A[Label] --> B[Label].`);
    }
  }
  return { nodeIds, subgraphIds, positions, arrows, styles, relationships, subgraphs, membership, source: lines.join('\n'), repairs };
}

/** Rename source references within the editable flowchart subset, keeping visible labels. */
export function renameFlowchartNode(source: string, before: string, after: string): string {
  const diagram = readFlowchart(source);
  if (diagram.repairs.length) throw new Error('Apply the layout repairs before renaming a node.');
  if (!diagram.nodeIds.has(before) || diagram.subgraphIds.has(before)) {
    throw new Error(`No flowchart node with ID ${before}.`);
  }
  if (!/^[A-Za-z][\w-]*$/.test(after) || reservedNodeIds.has(after.toLowerCase())) {
    throw new Error('Use a node ID starting with a letter, followed by letters, digits, underscores, or hyphens.');
  }
  if (diagram.nodeIds.has(after)) throw new Error(`The ID ${after} is already in use.`);

  const [header, ...lines] = source.split('\n');
  let needsLabel = !lines.some((line) => {
    const node = line.match(declaration);
    const connection = line.match(edge);
    return (node?.[1] === before && node[2] !== undefined)
      || (connection?.[2] === before && connection[3] !== undefined)
      || (connection?.[6] === before && connection[7] !== undefined);
  });
  const renamed = lines.map((line) => {
    const connection = line.match(edge);
    if (connection?.indices && (connection[2] === before || connection[6] === before)) {
      let updated = line;
      for (const endpointIndex of [6, 2]) {
        if (connection[endpointIndex] !== before) continue;
        const [start, end] = connection.indices[endpointIndex];
        const label = needsLabel ? `[${before}]` : '';
        needsLabel = false;
        // Separate a right endpoint beginning with o or x from Mermaid's edge markers.
        const gap = endpointIndex === 6 && /^[ox]/.test(after) && line[start - 1] === '-' ? ' ' : '';
        updated = updated.slice(0, start) + gap + after + label + updated.slice(end);
      }
      return updated;
    }
    if (line.match(declaration)?.[1] === before) {
      const start = line.length - line.trimStart().length;
      return line.slice(0, start) + after + line.slice(start + before.length);
    }
    if (line.match(layout)?.[1] === before || line.match(styleLine)?.[1] === before) {
      return line.replace(/^(\s*(?:%% layout|style)\s+)\S+/, `$1${after}`);
    }
    if (arrowLayout.test(line)) {
      return line.replace(/^(\s*%% arrow )(\S+) (\S+)/, (_, prefix, start, end) =>
        `${prefix}${start === before ? after : start} ${end === before ? after : end}`);
    }
    return line;
  });
  const result = [header, ...renamed].join('\n');
  readFlowchart(result);
  return result;
}

/** Keep surviving endpoints as standalone nodes when deleting an inline edge. */
export function removeNodes(source: string, deleted: ReadonlySet<string>): string {
  const diagram = readFlowchart(source);
  const removed = new Set<number>();
  const survivingHeaders = new Map<number, string>();
  const unwrapsGroup = [...deleted].some((id) => diagram.subgraphIds.has(id));
  const lines = source.split('\n');
  for (const [id, { start, end, direction }] of diagram.subgraphs) {
    if (deleted.has(id)) {
      removed.add(start);
      removed.add(end);
      if (direction !== undefined) removed.add(direction);
    } else if (unwrapsGroup && !lines[start].match(subgraphHeader)?.[1]) {
      // Removing a group changes Mermaid's implicit closing-order IDs. Keep saved targets stable.
      survivingHeaders.set(start, lines[start].replace(/^(\s*subgraph\s+)(.+?)\s*$/, (_, prefix, title) => `${prefix}${id} [${title}]`));
    }
  }
  for (const relationship of diagram.relationships) {
    if ((deleted.has(relationship.start) || deleted.has(relationship.end)) && relationship.routeLine !== undefined) {
      removed.add(relationship.routeLine);
    }
  }
  return lines.flatMap((line, index) => {
    if (removed.has(index)) return [];
    const header = survivingHeaders.get(index);
    if (header) return [header];
    const connection = line.match(edge);
    if (connection) {
      const [, indent, start, startLabel, , , end, endLabel] = connection;
      if (!deleted.has(start) && !deleted.has(end)) return [line];
      return [[start, startLabel], [end, endLabel]]
        .filter(([id]) => !deleted.has(id) && !diagram.subgraphIds.has(id))
        .map(([id, label]) => `${indent}${id}[${label ?? id}]`);
    }
    const id = line.match(layout)?.[1] ?? line.match(styleLine)?.[1] ?? line.match(declaration)?.[1];
    return id && deleted.has(id) ? [] : [line];
  }).join('\n');
}

function findRelationship(diagram: Diagram, [start, end]: readonly [string, string], id?: string) {
  const matches = diagram.relationships.filter((edge) => id ? edge.id === id : edge.start === start && edge.end === end);
  if (matches.length <= 1) return matches[0];
  const unnamed = matches.filter((edge) => !edge.id);
  if (unnamed.length === 1) return unnamed[0];
  throw new Error('Choose a specific Mermaid edge ID for parallel relationships.');
}

/** Remove one directed relationship and its layout without deleting either endpoint. */
export function removeRelationship(source: string, endpoints: readonly [string, string], id?: string): string {
  const lines = source.split('\n');
  const diagram = readFlowchart(source);
  const relationship = findRelationship(diagram, endpoints, id);
  if (!relationship) return source;
  const { start, end, scope } = relationship;
  const retained = new Set([...diagram.subgraphIds, ...lines.flatMap((line, index) => {
    const connection = line.match(edge);
    if (connection) return index === relationship.line ? [] : [connection[2], connection[6]];
    const node = line.match(declaration);
    return node ? [node[1]] : [];
  })]);
  return lines.flatMap((line, index) => {
    if (index === relationship.routeLine) return [];
    if (index !== relationship.line) return [line];
    const connection = line.match(edge)!;
    const [, indent, , fromLabel, , , , toLabel] = connection;
    return [...new Map([[start, fromLabel], [end, toLabel]])].flatMap(([id, label]) => {
      if (diagram.subgraphIds.has(id)) return [];
      if (label !== undefined) return [`${indent}${id}[${label}]`];
      // An earlier unscoped reference to the node does not replace its membership in this group.
      if (scope && diagram.membership.get(id) === scope && !diagram.relationships.some((peer) =>
        peer !== relationship && peer.scope === scope && (peer.start === id || peer.end === id))) {
        const group = diagram.subgraphs.get(scope)!;
        const declared = lines.slice(group.start + 1, group.end).some((candidate) => candidate.match(declaration)?.[1] === id);
        if (!declared) return [`${indent}${id}`];
      }
      return retained.has(id) ? [] : [`${indent}${id}[${id}]`];
    });
  }).join('\n');
}

function writeDirective(source: string, match: (line: string) => boolean, directive: (previous: string) => string): string {
  const lines = source.split('\n');
  let at = lines.length - 1;
  while (at >= 0 && !match(lines[at])) at--;
  if (at >= 0) lines[at] = directive(lines[at]);
  else lines.splice(lines.at(-1) === '' ? lines.length - 1 : lines.length, 0, directive(''));
  return lines.join('\n');
}

export function writePosition(source: string, id: string, { x, y, width, height, roundness, roughness, appearance }: Position): string {
  return writeDirective(source, (line) => line.match(layout)?.[1] === id, (previous) => {
    const payload = previous.match(layout)?.[2]?.trimStart();
    const extra = payload?.startsWith('{') ? JSON.parse(payload) : {};
    return `    %% layout ${id} ${JSON.stringify({
      ...extra, v: 1, x, y, width, height, appearance: appearanceOverrides(appearance ?? {}),
      ...(roundness === undefined ? {} : { roundness }),
      ...(roughness === undefined ? {} : { roughness }),
    })}`;
  });
}

export function writeNodeStyle(source: string, id: string, style: NodeStyle): string {
  const { strokeColor, backgroundColor, strokeWidth } = style;
  const properties = [
    strokeColor && `stroke:${strokeColor}`,
    backgroundColor && `fill:${backgroundColor}`,
    strokeWidth && `stroke-width:${strokeWidth}px`,
  ].filter(Boolean);
  return writeDirective(source, (line) => line.match(styleLine)?.[1] === id, () => `    style ${id} ${properties.join(',')}`);
}

export function getArrowLayout(arrow: ExcalidrawLinearElement, start: string, end: string): ArrowLayout {
  return {
    points: arrow.points.map(([x, y]) => ({ x: arrow.x + x, y: arrow.y + y })),
    start: arrow.startBinding?.elementId === start,
    end: arrow.endBinding?.elementId === end,
    stroke: arrow.strokeColor,
    width: arrow.strokeWidth,
    roughness: arrow.roughness,
    appearance: appearanceOverrides(arrow),
    startArrowhead: arrow.startArrowhead && arrow.startArrowhead !== 'arrow' ? arrow.startArrowhead : undefined,
    endArrowhead: arrow.endArrowhead && arrow.endArrowhead !== 'arrow' ? arrow.endArrowhead : undefined,
  };
}

export function getRelationshipSyntax(
  start: string, end: string, startHead: boolean, endHead: boolean, route: ArrowLayout,
): { endpoints: [string, string]; operator: '-->' | '<-->' | '---'; route: ArrowLayout } {
  if (startHead && !endHead) {
    return {
      endpoints: [end, start], operator: '-->',
      route: { ...route, points: [...route.points].reverse(), start: route.end, end: route.start,
        startArrowhead: route.endArrowhead, endArrowhead: route.startArrowhead },
    };
  }
  return {
    endpoints: [start, end], operator: startHead ? '<-->' : endHead ? '-->' : '---', route,
  };
}

export function writeArrow(source: string, start: string, end: string, route: ArrowLayout, id?: string): string {
  const owner = findRelationship(parseFlowchart(source, false), [start, end], id);
  if (!owner) throw new Error(`Missing relationship ${start} -> ${end}.`);
  const lines = source.split('\n');
  const previous = owner.routeLine === undefined ? '' : lines[owner.routeLine];
  const payload = previous.match(idArrowLayout)?.[2] ?? previous.match(arrowLayout)?.[3];
  const statement = `    %% arrow ${owner.id ?? `${start} ${end}`} ${JSON.stringify({
      ...(payload ? JSON.parse(payload) : {}), ...route, v: 1, appearance: appearanceOverrides(route.appearance ?? {}),
      startArrowhead: route.startArrowhead === 'arrow' ? undefined : route.startArrowhead,
      endArrowhead: route.endArrowhead === 'arrow' ? undefined : route.endArrowhead,
  })}`;
  if (owner.routeLine === undefined) lines.splice(lines.at(-1) === '' ? lines.length - 1 : lines.length, 0, statement);
  else lines[owner.routeLine] = statement;
  return lines.join('\n');
}

/** Reversal swaps native Mermaid endpoints while keeping their node declarations attached. */
export function writeRelationship(
  source: string,
  before: readonly [string, string],
  after: readonly [string, string],
  operator: '-->' | '<-->' | '---',
  label: string,
  id?: string,
): string {
  if (label && (!isSimpleLabel(label) || label.includes('|'))) {
    throw new Error('Arrow labels must be plain text on one line without a pipe.');
  }
  const [start, end] = before;
  const reversed = start !== after[0];
  const lines = source.split('\n');
  const owner = findRelationship(parseFlowchart(source, false), before, id);
  if (!owner) return source;
  if (reversed && !owner.id && lines.some((line) => {
    const match = line.match(edge);
    return match?.[2] === end && match[6] === start;
  })) throw new Error('Reversing this arrow would duplicate an existing Mermaid relationship.');

  return lines.flatMap((line, index) => {
    if (index === owner.line) {
      const match = line.match(edge)!;
      const [, indent, , fromLabel, , , , toLabel] = match;
      const from = fromLabel === undefined ? start : `${start}[${fromLabel}]`;
      const to = toLabel === undefined ? end : `${end}[${toLabel}]`;
      return [`${indent}${reversed ? to : from} ${owner.id ? `${owner.id}@` : ''}${operator}${label ? `|${label}|` : ''} ${reversed ? from : to}`];
    }
    if (reversed && !owner.id && index === owner.routeLine) return [];
    if (reversed && owner.id && index === owner.routeLine) {
      const payload = line.match(arrowLayout)?.[3];
      if (payload) return [line.replace(/^(\s*%% arrow )\S+ \S+ .+$/, (_, prefix) => `${prefix}${owner.id} ${payload}`)];
    }
    return [line];
  }).join('\n');
}

/** Update the node label without changing its ID or touching other nodes. */
export function isSimpleLabel(text: string): boolean {
  return Boolean(text.trim()) && !/[\r\n[\]"`<>&#]/.test(text);
}

export function writeLabel(source: string, id: string, text: string): string {
  if (!isSimpleLabel(text)) {
    throw new Error('Canvas labels must be nonempty plain text on one line for this POC.');
  }
  const lines = source.split('\n');
  let written = false;
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (line.trimStart().startsWith('%%')) continue;
    const connection = line.match(edge);
    if (connection) {
      const [, indent, start, startLabel, , , end, endLabel] = connection;
      if (start === id && startLabel !== undefined) {
        lines[index] = `${indent}${id}[${text}]${line.slice(indent.length + id.length + startLabel.length + 2)}`;
        written = true;
      } else if (end === id && endLabel !== undefined) {
        const endOfNode = line.trimEnd().length;
        const startOfNode = endOfNode - id.length - endLabel.length - 2;
        lines[index] = `${line.slice(0, startOfNode)}${id}[${text}]${line.slice(endOfNode)}`;
        written = true;
      }
    } else if (line.match(declaration)?.[1] === id) {
      const start = line.length - line.trimStart().length;
      lines[index] = `${line.slice(0, start)}${id}[${text}]${line.slice(line.trimEnd().length)}`;
      written = true;
    }
  }
  if (!written) lines.splice(lines.at(-1) === '' ? lines.length - 1 : lines.length, 0, `    ${id}[${text}]`);
  return lines.join('\n');
}

/** Excalidraw's point editor requires the first local point to be exactly [0, 0]. */
export function normalizeArrowPoints(points: readonly Point[]) {
  const [[x, y]] = points;
  const xs = points.map(([px]) => px);
  const ys = points.map(([, py]) => py);
  return {
    x, y,
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
    points: points.map(([px, py]) => [px - x, py - y] as ExcalidrawLinearElement['points'][number]),
  };
}

/** Restore node bounds and arrow paths without changing Mermaid relationships. */
export function restorePositions(elements: readonly ExcalidrawElement[], diagram: Diagram): ExcalidrawElement[] {
  const deltas = new Map<string, Position>();
  const routes = new Map(diagram.relationships.map(({ key, route }) => [key, route]));
  const subgraphTitles = new Map([...diagram.subgraphIds].map((id) => [`${id}__title`, id]));
  for (const element of elements) {
    const position = diagram.positions.get(element.id);
    if (position && diagram.nodeIds.has(element.id)) {
      deltas.set(element.id, { x: position.x - element.x, y: position.y - element.y });
    }
  }
  const zero = { x: 0, y: 0 };
  return elements.map((element) => {
    if (element.type === 'arrow') {
      const saved = routes.get(element.id) ?? diagram.arrows.get(element.id);
      if (saved) {
        return {
          ...element, ...normalizeArrowPoints(saved.points.map(({ x, y }) => [x, y])),
          startBinding: saved.start ? element.startBinding : null,
          endBinding: saved.end ? element.endBinding : null,
          strokeColor: saved.stroke, strokeWidth: saved.width, ...appearanceOverrides(saved.appearance ?? {}),
          startArrowhead: element.startArrowhead ? saved.startArrowhead ?? element.startArrowhead : element.startArrowhead,
          endArrowhead: element.endArrowhead ? saved.endArrowhead ?? element.endArrowhead : element.endArrowhead,
          roughness: saved.roughness ?? ARCHITECT_ROUGHNESS,
        };
      }
      const start = element.startBinding && deltas.get(element.startBinding.elementId);
      const end = element.endBinding && deltas.get(element.endBinding.elementId);
      const from = start || zero;
      const to = end || zero;
      const points = element.points.map(([x, y], index): Point => {
        const t = index / Math.max(1, element.points.length - 1);
        return [element.x + x + from.x + (to.x - from.x) * t, element.y + y + from.y + (to.y - from.y) * t];
      });
      return { ...element, ...normalizeArrowPoints(points), roughness: ARCHITECT_ROUGHNESS };
    }
    const nodeId = element.type === 'text' ? element.containerId : element.id;
    if (!nodeId) return element;
    const position = diagram.positions.get(nodeId);
    const subgraphId = subgraphTitles.get(nodeId);
    const subgraphPosition = subgraphId ? diagram.positions.get(subgraphId) : undefined;
    const delta = deltas.get(nodeId) ?? (subgraphId ? deltas.get(subgraphId) : undefined);
    if (element.type === 'text') {
      const container = elements.find(({ id }) => id === nodeId);
      return {
        ...element,
        x: element.x + (delta ? delta.x : 0) + (container && position?.width !== undefined ? (position.width - container.width) / 2 : 0),
        y: element.y + (delta ? delta.y : 0) + (container && position?.height !== undefined ? (position.height - container.height) / 2 : 0),
      };
    }
    return {
      ...element, ...diagram.styles.get(nodeId), ...(position?.appearance ?? subgraphPosition?.appearance),
      width: position?.width ?? element.width,
      height: position?.height ?? element.height,
      x: position?.x ?? element.x + (subgraphId ? delta?.x ?? 0 : 0),
      y: position?.y ?? element.y + (subgraphId ? delta?.y ?? 0 : 0),
      roundness: position?.roundness === undefined
        ? subgraphPosition?.roundness === undefined ? element.roundness : subgraphPosition.roundness
        : position.roundness,
      roughness: position?.roughness ?? subgraphPosition?.roughness ?? ARCHITECT_ROUGHNESS,
    };
  });
}
