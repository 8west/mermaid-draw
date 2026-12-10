import type { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type { Arrowhead, ExcalidrawElement, ExcalidrawTextElement } from '@excalidraw/excalidraw/element/types';
import { readBlockDiagram } from './blockDiagram.ts';
import { readC4Diagram } from './c4Diagram.ts';
import { readGraphDiagram } from './graphDiagram.ts';
import { readQuadrantDiagram } from './quadrantDiagram.ts';
import { changedConnectorStyle, isConnectorStyle, readConnectorStyle, writeConnectorStyle, type ConnectorAppearance, type ConnectorStyle } from './connectorStyle.ts';

export type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number];
type Point = { x: number; y: number };
type Colors = { strokeColor?: string; backgroundColor?: string };
type CanvasElement = Point & Colors & ConnectorAppearance & {
  id: string; originalText?: string; isDeleted?: boolean; fillStyle?: string; roundness?: ExcalidrawElement['roundness'];
  fontSize?: number; fontFamily?: number; textAlign?: string; verticalAlign?: string;
  type?: ExcalidrawElement['type']; width?: number; height?: number;
  startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null;
  points?: readonly (readonly [number, number])[];
};
type DiagramColors = { fill?: string; stroke?: string; color?: string };
type Statement = { line: number; id: string; text: string };
type Participant = Statement & { actor: boolean; box?: number; createdBy?: string; destroyedBy?: string };
type Activation = { line: number; kind: 'activate' | 'deactivate'; id: string };
type SequenceRow = Statement & { from: string; to: string; operator: string; note?: string; activations?: Activation[];
  number?: number; lifecycle?: boolean; centralFrom?: boolean; centralTo?: boolean };
type TimedSequenceRow = SequenceRow & { defaultY: number };
type SequenceRegion = { rows: TimedSequenceRow[]; minY: number; maxY: number };
type FragmentMarker = Statement & { kind: 'loop' | 'alt' | 'else' | 'opt' | 'par' | 'and' | 'critical' | 'option' | 'break'; y: number };
type SequenceFragment = { start: FragmentMarker; dividers: FragmentMarker[]; endY: number; depth: number };
type ClassBox = Statement & { members: Statement[]; closingLine?: number; namespace?: string };
type ClassNamespace = { path: string; name: string; title: string; parent?: string; line?: number; end?: number };
type Relationship = SequenceRow & { left?: string; right?: string };
type FillStyle = 'solid' | 'hachure' | 'cross-hatch' | 'zigzag';
type NoteTextStyle = Partial<Pick<ExcalidrawTextElement, 'fontSize' | 'fontFamily' | 'textAlign' | 'verticalAlign' | 'opacity'>>;
type NoteFormatting = {
  x?: number; y?: number; colors?: DiagramColors; appearance?: ConnectorStyle; fillStyle?: FillStyle;
  roundness?: { type: 3 } | null; text?: NoteTextStyle;
};
const noteTextKeys = ['fontSize', 'fontFamily', 'textAlign', 'verticalAlign', 'opacity'] as const;

function isNoteTextStyle(value: unknown): value is NoteTextStyle {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, value]) => {
      if (key === 'fontSize') return typeof value === 'number' && Number.isFinite(value) && value > 0;
      if (key === 'fontFamily') return [1, 2, 3, 5, 6, 7, 8].includes(value);
      if (key === 'textAlign') return value === 'left' || value === 'center' || value === 'right';
      if (key === 'verticalAlign') return value === 'top' || value === 'middle' || value === 'bottom';
      return key === 'opacity' && typeof value === 'number' && value >= 0 && value <= 100;
    });
}

function isFillStyle(value: unknown): value is FillStyle {
  return value === 'solid' || value === 'hachure' || value === 'cross-hatch' || value === 'zigzag';
}

function readNoteFormatting(line?: string): NoteFormatting | undefined {
  const payload = line?.trim().match(/^%% class-note (.+)$/)?.[1];
  if (payload === undefined) return;
  let value: unknown;
  try { value = JSON.parse(payload); } catch { throw new Error('Invalid class note formatting JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid class note formatting.');
  const formatting: NoteFormatting = {};
  for (const [key, property] of Object.entries(value)) {
    if ((key === 'x' || key === 'y') && typeof property === 'number' && Number.isSafeInteger(property)) {
      formatting[key] = property;
    } else if (key === 'colors' && property && typeof property === 'object' && !Array.isArray(property)) {
      const colors = readColors(Object.entries(property).map(([key, value]) => `${key}:${value}`).join(','));
      if (!colors) throw new Error('Invalid class note colors.');
      formatting.colors = colors;
    } else if (key === 'appearance' && isConnectorStyle(property)) formatting.appearance = property;
    else if (key === 'fillStyle' && isFillStyle(property)) formatting.fillStyle = property;
    else if (key === 'roundness' && (property === null || (typeof property === 'object' && property.type === 3))) {
      formatting.roundness = property === null ? null : { type: 3 };
    } else if (key === 'text' && isNoteTextStyle(property)) formatting.text = property;
    else throw new Error(`Invalid class note formatting property: ${key}.`);
  }
  return formatting;
}

const identifier = '[A-Za-z_][\\w-]*';
const participantPattern = new RegExp(`^(participant|actor)\\s+(${identifier})(?:\\s+as\\s+(.+))?$`);
const sequenceOperators = ['<<-->>', '<<->>', '-->>', '->>', '-->', '->', '--x', '-x', '--)', '-)',
  '--|\\', '-|\\', '--|/', '-|/', '/|--', '/|-', '\\|--', '\\|-', '--\\\\', '-\\\\',
  '--//', '-//', '//--', '//-', '\\\\--', '\\\\-'];
const messagePattern = new RegExp(`^(${identifier}?)[ \\t]*(\\(\\))?[ \\t]*(${sequenceOperators.map((op) => op.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')).join('|')})(\\(\\))?([+-]?)[ \\t]*(${identifier})[ \\t]*:[ \\t]*(.+)$`);
const activationPattern = new RegExp(`^(activate|deactivate)\\s+(${identifier})$`);
const notePattern = new RegExp(`^Note\\s+(left of|right of|over)\\s+(${identifier})(?:\\s*,\\s*(${identifier}))?\\s*:\\s*(.+)$`, 'i');
const fragmentPattern = /^(loop|alt|else|opt|par|and|critical|option|break)(?:[ \t]+(.+))?$/;
const fragmentParent = new Map([['else', 'alt'], ['and', 'par'], ['option', 'critical']]);
// Match the native box parser for CSS named colors even when reading the source outside a browser.
const sequenceBoxColors = new Set(`
  aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood
  cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson currentcolor cyan darkblue darkcyan
  darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred
  darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue
  dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green
  greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon
  lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon
  lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta
  maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen
  mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab
  orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhippuff peachpuff peru pink
  plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell
  sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato transparent
  turquoise violet wheat white whitesmoke yellow yellowgreen`.trim().split(/\s+/));
const classPattern = new RegExp(`^class\\s+(${identifier})(?:\\["([^"\\]]+)"\\])?\\s*(\\{)?$`);
const namespacePattern = new RegExp(`^namespace\\s+(${identifier}(?:\\.${identifier})*)(?:\\s*\\["([^"\\]]+)"\\])?\\s*\\{$`);
const classNotePattern = new RegExp(`^note\\s+(?:for\\s+(${identifier})\\s+)?"([^"]+)"$`);
const memberPattern = /^[+#~$()\w \t.,[\]<>?:-]+$/;
const relationPattern = new RegExp(`^(${identifier}?)(?:\\s+"([^"]+)")?\\s*(<\\|--|--\\|>|<\\|\\.\\.|\\.\\.\\|>|\\*--|--\\*|o--|--o|<--|-->|<\\.\\.|\\.\\.>|--|\\.\\.)\\s*(?:"([^"]+)"\\s*)?(${identifier})(?:\\s*:\\s*(.+))?$`);
const inlineMemberPattern = new RegExp(`^(${identifier})\\s*:\\s*(.+)$`);
const positionPattern = new RegExp(`^%% class-layout (${identifier}) (-?\\d+) (-?\\d+)$`);
const classStylePattern = new RegExp(`^style\\s+(${identifier})\\s+(.+)$`);
const sequenceLayoutPattern = /^%% sequence-layout (row|participant [\w-]+) (-?\d+) (-?\d+)$/;
const sequenceStylePattern = /^%% sequence-style (row|participant [\w-]+) (.+)$/;
const colorPattern = /^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|[a-z]+)$/i;

function isColorProperty(key: string): key is keyof DiagramColors {
  return key === 'fill' || key === 'stroke' || key === 'color';
}

function readColors(properties: string) {
  const colors: DiagramColors = {};
  for (const property of properties.split(',')) {
    const [key, value, extra] = property.split(':').map((part) => part.trim());
    if (!isColorProperty(key) || !value || extra !== undefined || !colorPattern.test(value)) return undefined;
    colors[key] = value;
  }
  return colors;
}

function writeColors(colors: DiagramColors) {
  return Object.entries(colors).map(([key, value]) => `${key}:${value}`).join(',');
}

export function diagramHeader(lines: readonly string[]): number {
  const end = lines[0]?.trim() === '---' ? lines.findIndex((line, i) => i > 0 && line.trim() === '---') : 0;
  return lines.findIndex((line, i) => (end <= 0 || i > end) && line.trim() && !line.trimStart().startsWith('%%'));
}

function simpleText(text: string) {
  return Boolean(text.trim()) && !/[\n\r;#%<>"`]/.test(text);
}

const classNoteText = (text: string) => Boolean(text.trim()) && !/[\r"<>]/.test(text);

function memberText(text: string) {
  return memberPattern.test(text) && !/<<|>>/.test(text);
}

const shapeStyle = { roughness: 0, strokeWidth: 2 } as const;
const textWidth = (text: string) => Math.ceil(text.length * 10);
const group = (id: string) => [`group:${id}`];

function text(id: string, value: string, x: number, y: number, groupId: string) {
  return { type: 'text' as const, id, x, y, text: value, fontSize: 16, fontFamily: 3 as const, groupIds: group(groupId) };
}

function box(id: string, x: number, y: number, width: number, height: number, strokeStyle: 'solid' | 'dashed' = 'solid') {
  return { type: 'rectangle' as const, id, x, y, width, height, groupIds: group(id), strokeStyle, ...shapeStyle };
}

function sequenceLabel(id: string, text: string) {
  return { id: `${id}:label`, text, fontSize: 16, fontFamily: 3 as const };
}

function segment(id: string, start: Point, end: Point, options: {
  heads?: [Arrowhead | null, Arrowhead | null]; dashed?: boolean; groupId?: string; locked?: boolean;
  bend?: [number, number][];
  bindings?: { start: { id: string }; end: { id: string } };
  label?: ReturnType<typeof sequenceLabel>;
} = {}): Skeleton {
  const points: [number, number][] = [[0, 0], ...options.bend ?? [], [end.x - start.x, end.y - start.y]];
  return {
    type: options.heads ? 'arrow' : 'line', id, ...start, points, roundness: null,
    ...(!options.heads && { width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) }),
    startArrowhead: options.heads?.[0] ?? null, endArrowhead: options.heads?.[1] ?? null,
    strokeStyle: options.dashed ? 'dashed' : 'solid', locked: options.locked,
    groupIds: options.groupId ? group(options.groupId) : [], ...shapeStyle, ...options.bindings, label: options.label,
  };
}

export type Edit = {
  label(id: string, before: string, validate?: (value: string) => boolean, optional?: boolean): string;
  coordinate(id: string, axis: keyof Point): number;
  movement(id: string, axis: keyof Point): number;
  changedColor(id: string, property: keyof Colors): string | undefined;
  connectorStyle(id: string, saved?: ConnectorStyle): ConnectorStyle | undefined;
  fillStyle(id: string): FillStyle | undefined;
  noteTextStyle(id: string, saved?: NoteTextStyle): NoteTextStyle | undefined;
  roundness(id: string): NoteFormatting['roundness'];
  removed(id: string): boolean;
  created: readonly CanvasElement[];
};

function mapping(source: string, elements: Skeleton[], rewrite: (edit: Edit) => string) {
  return {
    elements,
    /** Translate a completed canvas gesture against the rendered baseline, not converter-generated text IDs. */
    update(before: readonly CanvasElement[], after: readonly CanvasElement[]): string {
      const base = new Map(before.map((element) => [element.id, element]));
      const live = new Map(after.filter(({ isDeleted }) => !isDeleted).map((element) => [element.id, element]));
      const updated = rewrite({
        label(id, value, validate = simpleText, optional = false) {
          const label = live.get(`${id}:label`)?.originalText?.trim() ?? (optional ? '' : value);
          if (label !== value && !(optional && !label) && !validate(label)) {
            throw new Error('This label cannot be written as a single supported Mermaid statement.');
          }
          return label;
        },
        coordinate(id, axis) {
          return live.get(id)?.[axis] ?? base.get(id)?.[axis] ?? 0;
        },
        movement(id, axis) {
          const before = base.get(id)?.[axis];
          const after = live.get(id)?.[axis];
          return before === undefined || after === undefined ? 0 : Math.round(after - before);
        },
        changedColor(id, property) {
          const value = live.get(id)?.[property];
          if (value === undefined || value === base.get(id)?.[property]) return;
          if (!colorPattern.test(value)) throw new Error('Use a hex color or a named color.');
          return value;
        },
        connectorStyle: (id, saved) => changedConnectorStyle(base.get(id), live.get(id), saved),
        fillStyle(id) {
          const value = live.get(id)?.fillStyle;
          if (value === undefined || value === base.get(id)?.fillStyle) return;
          if (!isFillStyle(value)) throw new Error('Unsupported fill style.');
          return value;
        },
        noteTextStyle(id, saved) {
          const before = base.get(`${id}:label`);
          const after = live.get(`${id}:label`);
          const changed = Object.fromEntries(noteTextKeys.flatMap((key) =>
            after?.[key] !== undefined && after[key] !== before?.[key] ? [[key, after[key]]] : []));
          if (!Object.keys(changed).length) return;
          if (!isNoteTextStyle(changed)) throw new Error('Unsupported note text style.');
          return { ...saved, ...changed };
        },
        roundness(id) {
          const value = live.get(id)?.roundness;
          if (value === undefined || value?.type === base.get(id)?.roundness?.type) return;
          if (value !== null && value.type !== 3) throw new Error('Unsupported note corner style.');
          return value === null ? null : { type: 3 };
        },
        removed: (id) => !live.has(id),
        created: [...live.values()].filter(({ id }) => !base.has(id)),
      });
      if (updated !== source && !readMappedDiagram(updated)) throw new Error('This edit would leave the supported Mermaid syntax.');
      return updated;
    },
  };
}

function readSequence(source: string, lines: string[], header: number) {
  const people = new Map<string, Participant>();
  const boxes = new Map<number, { title: string; color?: string }>();
  const rows: TimedSequenceRow[] = [];
  const positions = new Map<string, Point & { line: number }>();
  const styles = new Map<string, { line: number; colors: DiagramColors }>();
  const connectors = new Map<string, { line: number; style: ConnectorStyle }>();
  const fragments: SequenceFragment[] = [];
  const fragmentStack: Omit<SequenceFragment, 'endY'>[] = [];
  let region: SequenceRegion = { rows: [], minY: -Infinity, maxY: Infinity };
  const regions = [region];
  let nextY = 100;
  let attached: string | undefined;
  let participantBox: number | undefined;
  let lifecycle: { kind: 'create' | 'destroy'; target: string } | undefined;
  let numbering = false;
  let messageNumber = 1;
  let numberStep = 1;
  const splitRows = (padding = 0) => {
    region.maxY = nextY - 25;
    nextY += padding;
    region = { rows: [], minY: nextY - 20, maxY: Infinity };
    regions.push(region);
  };
  const implicit = (id: string) => {
    if (!people.has(id)) people.set(id, { id, line: -1, text: id, actor: false });
  };
  const addRow = (row: SequenceRow) => {
    const timed = { ...row, defaultY: nextY };
    nextY += 70;
    rows.push(timed);
    region.rows.push(timed);
  };
  for (let line = header + 1; line < lines.length; line++) {
    const body = lines[line].trim();
    const layout = body.match(sequenceLayoutPattern);
    const style = body.match(sequenceStylePattern);
    const connector = readConnectorStyle(body);
    if (connector && attached === rows.at(-1)?.id && attached && !rows.at(-1)?.note && !connectors.has(attached)) {
      connectors.set(attached, { line, style: connector });
      continue;
    }
    if (layout || style) {
      const target = (layout ?? style)![1];
      if (!attached || (target === 'row' ? !attached.startsWith('row:') : attached !== target.replace(' ', ':'))) return undefined;
      if (layout) {
        const x = Number(layout[2]);
        const y = Number(layout[3]);
        if (positions.has(attached) || !Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return undefined;
        positions.set(attached, { line, x, y });
      } else if (style) {
        const colors = readColors(style[2]);
        if (!colors || styles.has(attached)) return undefined;
        styles.set(attached, { line, colors });
      }
      continue;
    }
    attached = undefined;
    if (!body || body.startsWith('%%')) continue;
    const message = body.match(messagePattern);
    if (lifecycle && !message) return undefined;
    const number = body.match(/^autonumber(?:\s+(off|\d+(?:\.\d{1,2})?|\.\d{1,2})(?:\s+(\d+(?:\.\d{1,2})?|\.\d{1,2}))?)?$/);
    if (number) {
      if (participantBox !== undefined || (number[2] && number[1] === 'off')) return undefined;
      numbering = number[1] !== 'off';
      if (numbering && number[1]) {
        messageNumber = Number(number[1]) || messageNumber;
        numberStep = Number(number[2] ?? 1) || numberStep;
      }
      if (!Number.isFinite(messageNumber) || !Number.isFinite(numberStep)) return undefined;
      if (region.rows.length) splitRows();
      continue;
    }
    const boxMarker = body.match(/^box(?:[ \t]+(.+))?$/);
    if (boxMarker) {
      if (participantBox !== undefined || rows.length || fragmentStack.length) return undefined;
      const contents = boxMarker[1] ?? '';
      const colorLabel = contents.match(/^((?:rgba?|hsla?)\s*\([^)]*\)|[a-z]+)(?:\s+(.*))?$/i);
      const candidate = colorLabel?.[1];
      const isColor = candidate && (candidate.includes('(') || sequenceBoxColors.has(candidate.toLowerCase()));
      boxes.set(line, { title: isColor ? colorLabel?.[2] ?? '' : contents, color: isColor ? candidate : undefined });
      participantBox = line;
      continue;
    }
    if (body === 'end' && participantBox !== undefined) {
      participantBox = undefined;
      continue;
    }
    const create = body.startsWith('create ') && body.slice(7).match(participantPattern);
    const destroy = body.match(new RegExp(`^destroy\\s+(${identifier})$`));
    if (create || destroy) {
      if (participantBox !== undefined) return undefined;
      const target = create ? create[2] : destroy![1];
      if (create) {
        if (people.has(target) || (create[3] && !simpleText(create[3]))) return undefined;
        people.set(target, { line, id: target, text: create[3] ?? target, actor: create[1] === 'actor' });
        attached = `participant:${target}`;
      }
      lifecycle = { kind: create ? 'create' : 'destroy', target };
      splitRows();
      continue;
    }
    const fragment = body.match(fragmentPattern);
    if (fragment || body === 'end') {
      if (participantBox !== undefined) return undefined;
      const owner = fragmentStack.at(-1);
      const y = nextY - 14;
      if (fragment) {
        const kind = fragment[1] as FragmentMarker['kind'];
        const text = fragment[2] ?? '';
        if (text && !simpleText(text)) return undefined;
        const marker = { line, id: `fragment:${line}`, kind, text, y };
        const parent = fragmentParent.get(kind);
        if (parent) {
          if (!owner || owner.start.kind !== parent) return undefined;
          owner.dividers.push(marker);
        } else {
          fragmentStack.push({ start: marker, dividers: [], depth: fragmentStack.length });
        }
      } else {
        if (!owner) return undefined;
        fragments.push({ ...owner, endY: y });
        fragmentStack.pop();
      }
      // Structural markers reserve space and divide the rows into independent reorderable runs.
      nextY += 70;
      region.maxY = y - 48;
      region = { rows: [], minY: y + 54, maxY: Infinity };
      regions.push(region);
      continue;
    }
    const activation = body.match(activationPattern);
    if (activation) {
      const last = region.rows.at(-1);
      if (!last) return undefined;
      implicit(activation[2]);
      (last.activations ??= []).push({ line, kind: activation[1] as Activation['kind'], id: activation[2] });
      continue;
    }
    const person = body.match(participantPattern);
    if (person && !rows.length && !fragmentStack.length && !people.has(person[2]) && (!person[3] || simpleText(person[3]))) {
      const [, kind, id, alias] = person;
      people.set(id, { line, id, text: alias ?? id, actor: kind === 'actor', box: participantBox });
      attached = `participant:${id}`;
      continue;
    }
    const note = body.match(notePattern);
    if (participantBox !== undefined) return undefined;
    if (message && simpleText(message[7])) {
      const [, from, centralFrom, operator, centralTo, marker, to, text] = message;
      implicit(from);
      implicit(to);
      const row: SequenceRow = { line, id: `row:${line}`, from, to, operator, text, centralFrom: Boolean(centralFrom), centralTo: Boolean(centralTo) };
      if (people.get(from)?.destroyedBy || people.get(to)?.destroyedBy) return undefined;
      if (numbering) row.number = messageNumber;
      // Mermaid increments the counter on hidden messages too. `off` only hides the labels.
      messageNumber = Math.round((messageNumber + numberStep) * 100) / 100;
      if (lifecycle) {
        const { target, kind } = lifecycle;
        if (target !== to && (kind === 'create' || target !== from)) return undefined;
        people.get(target)![kind === 'create' ? 'createdBy' : 'destroyedBy'] = row.id;
        row.lifecycle = true;
        lifecycle = undefined;
      }
      if (marker) row.activations = [{ line, kind: marker === '+' ? 'activate' : 'deactivate', id: marker === '+' ? to : from }];
      addRow(row);
    } else if (note && simpleText(note[4]) && (!note[3] || note[1].toLowerCase() === 'over')) {
      const [, direction, from, to = from, text] = note;
      implicit(from);
      implicit(to);
      if (people.get(from)?.destroyedBy || people.get(to)?.destroyedBy) return undefined;
      addRow({ line, id: `row:${line}`, from, to, operator: '', note: direction.toLowerCase(), text });
    } else return undefined;
    attached = `row:${line}`;
    // Keep the associated message in its source slot, including any following explicit activations.
    if (region.rows.length > 1 && region.rows[0].lifecycle) {
      const following = region.rows.pop()!;
      const split = following.defaultY;
      region.maxY = split - 25;
      region = { rows: [following], minY: split - 20, maxY: Infinity };
      regions.push(region);
    }
  }
  if (fragmentStack.length || lifecycle || participantBox !== undefined) return undefined;
  const participants = [...people.values()];
  const gap = Math.max(220, ...participants.map(({ text }) => textWidth(text) + 60), ...rows.map(({ text }) => textWidth(text) + 50));
  const widthOf = (name: string) => Math.max(136, textWidth(name) + 24);
  const defaultPersonX = (index: number, name: string) => 100 + index * gap - widthOf(name) / 2;
  const peopleGeometry = new Map(participants.map(({ id, text }, index) => {
    const { x, y } = positions.get(`participant:${id}`) ?? { x: defaultPersonX(index, text), y: 0 };
    return [id, { x, y, center: x + widthOf(text) / 2 }];
  }));
  const appearance = (id: string, value: string) => {
    const colors = styles.get(id)?.colors;
    return {
      ...(colors?.stroke && { strokeColor: colors.stroke }),
      ...(colors?.fill && { backgroundColor: colors.fill }),
      label: { ...sequenceLabel(id, value), ...(colors?.color && { strokeColor: colors.color }) },
    };
  };
  const rowPositions = new Map(regions.flatMap(({ rows, minY, maxY }) => rows.map(({ id, defaultY }) => {
    const saved = positions.get(id);
    return [id, { x: saved?.x ?? 0, y: saved && saved.y >= minY && saved.y <= maxY ? saved.y : defaultY }] as const;
  })));
  const elements: Skeleton[] = [];
  const bottom = Math.max(nextY + 20, ...[...rowPositions.values()].map(({ y }) => y + 90));
  const personY = (person: Participant) => person.createdBy
    ? rowPositions.get(person.createdBy)!.y - 24 : peopleGeometry.get(person.id)!.y;
  for (const person of participants) {
    const { id, text: name, actor, line, destroyedBy } = person;
    const key = `participant:${id}`;
    const { x, center } = peopleGeometry.get(id)!;
    const y = personY(person);
    const bottomY = destroyedBy ? rowPositions.get(destroyedBy)!.y : Math.max(bottom, y + 96);
    const paint = appearance(key, name);
    elements.push({ ...segment(`${key}:lifeline`, { x: center, y: Math.min(y + 48, bottomY) }, { x: center, y: bottomY },
      { dashed: true, locked: true }), ...(paint.strokeColor && { strokeColor: paint.strokeColor }) });
    elements.push({ ...box(key, x, y, widthOf(name), 48), groupIds: [], locked: line < 0, ...paint,
      label: { ...paint.label, locked: line < 0 }, ...(actor ? { roundness: { type: 3 } } : {}) });
    if (destroyedBy) {
      for (const sign of [-1, 1]) elements.push(segment(`${key}:destroy:${sign}`,
        { x: center - 7, y: bottomY - 7 * sign }, { x: center + 7, y: bottomY + 7 * sign }, { locked: true }));
    }
  }
  const boxElements: Skeleton[] = [];
  for (const [line, { title, color }] of boxes) {
    const members = participants.filter((person) => person.box === line);
    if (!members.length) continue;
    const bounds = members.map(({ id, text }) => ({ x: peopleGeometry.get(id)!.x, width: widthOf(text) }));
    const x = Math.min(...bounds.map((bound) => bound.x)) - 16;
    const width = Math.max(...bounds.map((bound) => bound.x + bound.width)) - x + 16;
    const y = Math.min(...members.map(personY)) - 38;
    const id = `participant-box:${line}`;
    boxElements.push({ ...box(id, x, y, width, bottom - y + 12, 'dashed'), groupIds: [], locked: true,
      ...(color && color !== 'transparent' && { backgroundColor: color, fillStyle: 'solid', opacity: 32 }) });
    if (title) elements.push({ ...text(`${id}:label`, title, x + 12, y + 9, id), groupIds: [] });
  }
  const rowY = (index: number) => rowPositions.get(rows[index].id)!.y;
  const open = new Map<string, number[]>();
  const bars: { id: string; person: string; depth: number; from: number; to?: number }[] = [];
  for (const [index, { activations = [] }] of rows.entries()) {
    for (const { kind, id } of activations) {
      const stack = open.get(id) ?? [];
      open.set(id, stack);
      if (kind === 'activate') {
        stack.push(bars.length);
        bars.push({ id: `activation:${bars.length}`, person: id, depth: stack.length - 1, from: index });
      } else {
        const bar = stack.pop();
        if (bar === undefined) return undefined;
        bars[bar].to = index;
      }
    }
  }
  for (const { id, person, depth, from, to } of bars) {
    const top = rowY(from);
    const { center } = peopleGeometry.get(person)!;
    const destroyedBy = people.get(person)?.destroyedBy;
    const lifelineEnd = destroyedBy ? rowPositions.get(destroyedBy)!.y : bottom;
    const end = Math.min(lifelineEnd, to === undefined ? bottom : rowY(to));
    elements.push({ ...box(id, center - 6 + depth * 6, top, 12, Math.max(end - top, 24)),
      groupIds: [], locked: true, backgroundColor: '#e9ecef', fillStyle: 'solid' });
  }
  rows.forEach(({ id, from, to, note, operator, text: label, number, centralFrom, centralTo }) => {
    const { x, y } = rowPositions.get(id)!;
    const a = peopleGeometry.get(from)!.center + x;
    const b = peopleGeometry.get(to)!.center + x;
    const paint = appearance(id, label);
    if (note) {
      const width = Math.max(96, textWidth(label) + 24);
      const x = note === 'left of' ? a - width - 18 : note === 'right of' ? a + 18 : (a + b - width) / 2;
      elements.push({ ...box(id, x, y, width, 40, 'dashed'), groupIds: [], ...paint });
    } else {
      const self = a === b;
      const born = people.get(to)?.createdBy === id;
      const direction = b >= a ? 1 : -1;
      const target = born ? b - direction * widthOf(people.get(to)!.text) / 2 : b;
      const endX = self ? a : target;
      const endY = self ? y + 24 : y;
      elements.push({ ...segment(id, { x: a, y }, { x: endX, y: endY }, {
        heads: [operator.startsWith('<<') ? 'triangle' : null, operator.endsWith('>>') ? 'triangle' : operator.endsWith(')') ? 'arrow' : null],
        dashed: operator.includes('--'),
        bend: self ? [[54, 0], [54, 24]] : undefined,
      }), ...paint, ...connectors.get(id)?.style });
      if (operator.endsWith('x')) {
        for (const sign of [-1, 1]) elements.push(segment(`${id}:cross:${sign}`,
          { x: endX - 6, y: endY - 6 * sign }, { x: endX + 6, y: endY + 6 * sign }, { locked: true }));
      }
      const halfArrow = /[|\\/]/.test(operator);
      if (halfArrow) {
        const reverse = !operator.startsWith('-');
        const x = reverse ? a : endX;
        const tipY = reverse ? y : endY;
        const vertical = operator.includes('/') === reverse ? -1 : 1;
        elements.push(segment(`${id}:half-head`, { x: x + (reverse ? direction : -direction) * 11, y: tipY + vertical * 7 },
          { x, y: tipY }, { locked: true }));
      }
      for (const [side, active, tipX, tipY] of [['start', centralFrom, a, y], ['end', centralTo, endX, endY]] as const) {
        if (active) elements.push({ type: 'ellipse', id: `${id}:central:${side}`,
          x: tipX - 4, y: tipY - 4, width: 8, height: 8, locked: true, ...shapeStyle });
      }
      if (number !== undefined) elements.push({ ...text(`${id}:number`, String(number), a + (direction > 0 ? 9 : -30),
        y - 22, id), groupIds: [], locked: true, fontFamily: 2, fontSize: 13 });
    }
  });
  const markers = fragments.flatMap(({ start, dividers }) => [start, ...dividers]);
  if (fragments.length) addSequenceFrames(elements, fragments, markers);
  elements.unshift(...boxElements);
  const formattingLines = new Set([...positions.values(), ...styles.values(), ...connectors.values()].map(({ line }) => line));
  const diagram = mapping(source, elements, (edit) => {
    const output = [...lines];
    const personCenter = ({ id }: Participant) => peopleGeometry.get(id)!.center + edit.movement(`participant:${id}`, 'x');
    const canReorder = participants.every(({ line, createdBy }) => line >= 0 && !createdBy)
      && participants.some(({ id }) => edit.movement(`participant:${id}`, 'x'));
    const sortedPeople = [...participants];
    if (canReorder) {
      let start = 0;
      for (let end = 1; end <= participants.length; end++) {
        if (end < participants.length && participants[end].box === participants[start].box) continue;
        sortedPeople.splice(start, end - start, ...participants.slice(start, end).sort((a, b) => personCenter(a) - personCenter(b)));
        start = end;
      }
    }
    // Keep each row's metadata attached to its statement when source lines move.
    const withFormatting = (statement: string, id: string, target: string, position: Point, savePosition: boolean) => {
      const layout = positions.get(id);
      const style = styles.get(id);
      const fill = edit.changedColor(id, 'backgroundColor');
      const arrow = target === 'row' && rows.some((row) => row.id === id && !row.note);
      const stroke = arrow ? undefined : edit.changedColor(id, 'strokeColor');
      const color = edit.changedColor(`${id}:label`, 'strokeColor');
      const comments = new Map<number, string>();
      const indent = statement.match(/^\s*/)?.[0] ?? '';
      if (savePosition) comments.set(layout?.line ?? lines.length, `${indent}%% sequence-layout ${target} ${position.x} ${position.y}`);
      else if (layout) comments.set(layout.line, lines[layout.line]);
      if (fill !== undefined || stroke !== undefined || color !== undefined) {
        const colors = { ...style?.colors, ...(fill !== undefined && { fill }),
          ...(stroke !== undefined && { stroke }), ...(color !== undefined && { color }) };
        comments.set(style?.line ?? lines.length + 1, `${indent}%% sequence-style ${target} ${writeColors(colors)}`);
      } else if (style) comments.set(style.line, lines[style.line]);
      if (arrow) {
        const saved = connectors.get(id);
        const updated = edit.connectorStyle(id, saved?.style);
        if (updated) comments.set(saved?.line ?? lines.length + 2, writeConnectorStyle(statement, updated));
        else if (saved) comments.set(saved.line, lines[saved.line]);
      }
      return [statement, ...[...comments].sort(([a], [b]) => a - b).map(([, line]) => line)].join('\n');
    };
    participants.forEach(({ line }, index) => {
      if (line < 0) return;
      const person = sortedPeople[index];
      const id = `participant:${person.id}`;
      const label = edit.label(id, person.text);
      const statement = label === person.text ? lines[person.line] : lines[person.line].replace(
        /^(\s*(?:create\s+)?(?:actor|participant)\s+\S+).*?([ \t]*)$/, (_, prefix, trailing) => `${prefix} as ${label}${trailing}`);
      const { x, y } = peopleGeometry.get(person.id)!;
      const dx = edit.movement(id, 'x');
      const dy = edit.movement(id, 'y');
      output[line] = withFormatting(statement, id, `participant ${person.id}`, { x: x + dx, y: y + dy },
        Boolean(dx || dy || (!positions.has(id) && person !== participants[index])));
    });
    for (const marker of markers) {
      const label = edit.label(marker.id, marker.text, simpleText, true);
      output[marker.line] = replaceText(lines[marker.line], marker.text, label);
    }
    for (const [line, { title }] of boxes) {
      if (title) output[line] = replaceText(lines[line], title, edit.label(`participant-box:${line}`, title));
    }
    const removed = new Set([...formattingLines, ...rows.flatMap(({ line, activations = [] }) =>
      activations.filter((activation) => activation.line !== line).map((activation) => activation.line))]);
    for (const { rows, minY, maxY } of regions) {
      const keptRows = rows.filter(({ id, line, lifecycle }) => {
        const deleted = edit.removed(id);
        if (deleted && lifecycle) throw new Error('Remove the lifecycle directive and its message together in source.');
        if (deleted) removed.add(line);
        return !deleted;
      });
      const moved = keptRows.map((row) => {
        const { id } = row;
        const { x, y } = rowPositions.get(id)!;
        const position = { x: x + edit.movement(id, 'x'), y: Math.min(maxY, Math.max(minY, y + edit.movement(id, 'y'))) };
        return { row, position, changed: position.x !== x || position.y !== y, movedVertically: position.y !== y };
      });
      if (moved.some(({ movedVertically }) => movedVertically)) moved.sort((a, b) => a.position.y - b.position.y);
      for (const [index, { row, position, changed }] of moved.entries()) {
        const { id, line, text, activations = [] } = row;
        const target = keptRows[index];
        const statement = replaceText(lines[line], text, edit.label(id, text));
        const formatted = withFormatting(statement, id, 'row', position, changed || (!positions.has(id) && row !== target));
        // activate/deactivate statements belong to the message they follow.
        const following = activations.filter((activation) => activation.line !== line).map(({ line }) => lines[line]);
        output[target.line] = [formatted, ...following].join('\n');
      }
    }
    return output.filter((_, line) => !removed.has(line)).join('\n');
  });
  return { ...diagram, resetFormatting: () => lines.filter((_, line) => !formattingLines.has(line)).join('\n') };
}

function addSequenceFrames(elements: Skeleton[], fragments: SequenceFragment[], markers: FragmentMarker[]) {
  const extents = elements.flatMap((element) => {
    const x = element.x ?? 0;
    return element.type === 'arrow' || element.type === 'line'
      ? (element.points ?? []).map(([dx]) => x + dx)
      : [x, x + (element.width ?? 0)];
  });
  const leftEdge = Math.min(32, ...extents);
  const rightEdge = Math.max(168, ...extents, ...markers.map(({ kind, text }) => leftEdge + Math.max(72, kind.length * 10 + 24) + textWidth(text)));
  const deepest = Math.max(...fragments.map(({ depth }) => depth));
  const frames: Skeleton[] = [];
  const labels: Skeleton[] = [];
  for (const { start, dividers, endY, depth } of fragments) {
    const padding = 18 + (deepest - depth) * 16;
    const x = leftEdge - padding;
    const right = rightEdge + padding;
    frames.push({ ...box(start.id, x, start.y, right - x, endY - start.y), groupIds: [], locked: true });
    for (const marker of dividers) {
      frames.push(segment(marker.id, { x, y: marker.y }, { x: right, y: marker.y }, { dashed: true, locked: true }));
    }
    for (const { id, kind, text: label, y } of [start, ...dividers]) {
      labels.push({ ...text(`${id}:keyword`, kind, x + 8, y + 8, id), groupIds: [], locked: true });
      if (label) labels.push({ ...text(`${id}:label`, label, x + Math.max(60, kind.length * 10 + 12), y + 8, id), groupIds: [] });
    }
  }
  elements.unshift(...frames);
  elements.push(...labels);
}

const relationHead = (token: string): Arrowhead | null =>
  token.includes('|') ? 'triangle_outline' : token.includes('*') ? 'diamond'
    : token.includes('o') ? 'diamond_outline' : /[<>]/.test(token) ? 'arrow' : null;

function replaceText(line: string, before: string, after: string) {
  if (before === after) return line;
  const start = line.lastIndexOf(before);
  return line.slice(0, start) + after + line.slice(start + before.length);
}

function readClasses(source: string, lines: string[], header: number) {
  const classes = new Map<string, ClassBox>();
  const namespaces = new Map<string, ClassNamespace>();
  const scopes: ClassNamespace[] = [];
  const relations: Relationship[] = [];
  const notes: (Statement & { target?: string; raw: string; formatting?: NoteFormatting })[] = [];
  const positions = new Map<string, Point & { line: number }>();
  const styles = new Map<string, { line: number; colors: DiagramColors }>();
  const connectors = new Map<string, ConnectorStyle>();
  let block: ClassBox | undefined;
  const ensureClass = (id: string) => {
    if (!classes.has(id)) classes.set(id, { id, line: -1, text: id, members: [] });
    return classes.get(id)!;
  };
  for (let line = header + 1; line < lines.length; line++) {
    const body = lines[line].trim();
    if (!body) continue;
    if (body.startsWith('%%')) {
      const position = body.match(positionPattern);
      if (position && !block) {
        const [, id, x, y] = position;
        if (positions.has(id) || ![x, y].every((value) => Number.isSafeInteger(Number(value)))) return undefined;
        positions.set(id, { line, x: Number(x), y: Number(y) });
      }
      continue;
    }
    if (block) {
      if (body === '}') {
        block.closingLine = line;
        block = undefined;
      } else if (memberText(body)) block.members.push({ id: `member:${line}`, line, text: body });
      else return undefined;
      continue;
    }
    const namespace = body.match(namespacePattern);
    if (namespace) {
      if (namespace[2] && !simpleText(namespace[2])) return undefined;
      let parent = scopes.at(-1)?.path;
      const segments = namespace[1].split('.');
      for (const [index, name] of segments.entries()) {
        const path = parent ? `${parent}.${name}` : name;
        const scope: ClassNamespace = namespaces.get(path) ?? { path, name, title: name, parent };
        namespaces.set(path, scope);
        parent = path;
        if (index === segments.length - 1) {
          if (scope.line !== undefined) return undefined;
          Object.assign(scope, { line, title: namespace[2] ?? name });
          scopes.push(scope);
        }
      }
      continue;
    }
    if (body === '}' && scopes.length) {
      scopes.pop()!.end = line;
      continue;
    }
    const declaration = body.match(classPattern);
    const relation = body.match(relationPattern);
    const member = body.match(inlineMemberPattern);
    const style = body.match(classStylePattern);
    const note = body.match(classNotePattern);
    if (note) {
      const [, target, raw] = note;
      const text = raw.replace(/<br\s*\/?>/gi, '\n').trim();
      if (!classNoteText(text)) return undefined;
      notes.push({ id: `class-note:${line}`, line, target, raw, text, formatting: readNoteFormatting(lines[line + 1]) });
    } else if (style) {
      const [, id, properties] = style;
      if (styles.has(id)) return undefined;
      const colors = readColors(properties);
      if (!colors) return undefined;
      styles.set(id, { line, colors });
    } else if (declaration && (!declaration[2] || simpleText(declaration[2]))) {
      const [, id, alias, opens] = declaration;
      const target = ensureClass(id);
      if (target.line >= 0) return undefined;
      Object.assign(target, { line, text: alias ?? id, namespace: scopes.at(-1)?.path });
      if (opens) block = target;
    } else if (relation && (!relation[6] || simpleText(relation[6]))) {
      const [, from, left, operator, right, to, label = ''] = relation;
      ensureClass(from);
      ensureClass(to);
      const id = `relation:${line}`;
      const connector = readConnectorStyle(lines[line + 1]);
      if (connector) connectors.set(id, connector);
      relations.push({ id, line, from, to, operator, left, right, text: label });
    } else if (member && memberText(member[2])) {
      ensureClass(member[1]).members.push({ id: `member:${line}`, line, text: member[2] });
    } else return undefined;
  }
  if (block || scopes.length || [...styles.keys()].some((id) => !classes.has(id)) ||
    notes.some(({ target }) => target !== undefined && !classes.has(target))) return undefined;
  const elements: Skeleton[] = [];
  let offset = 0;
  const geometry = new Map<string, Point & { width: number; height: number }>();
  const childrenOf = (parent?: string) => [...namespaces.values()].filter((scope) => scope.parent === parent);
  const membersOf = (path?: string) => [...classes.values()].filter((entry) => entry.namespace === path);
  const orderedClasses = (path?: string): ClassBox[] =>
    [...membersOf(path), ...childrenOf(path).flatMap(({ path }) => orderedClasses(path))];
  for (const { id, text: name, members } of orderedClasses()) {
    const key = `class:${id}`;
    const width = Math.max(144, ...[name, ...members.map(({ text }) => text)].map((value) => textWidth(value) + 24));
    const height = 40 + members.length * 25;
    const { x, y } = positions.get(id) ?? { x: offset, y: 0 };
    offset += width + 140;
    geometry.set(id, { x, y, width, height });
    const colors = styles.get(id)?.colors;
    const stroke = colors?.stroke ? { strokeColor: colors.stroke } : {};
    const fill = colors?.fill ? { backgroundColor: colors.fill } : {};
    const ink = colors?.color ? { strokeColor: colors.color } : {};
    elements.push({ ...box(key, x, y, width, height), ...fill, ...stroke },
      { ...text(`${key}:label`, name, x + 12, y + 10, key), ...ink });
    if (members.length) elements.push({ ...segment(`${key}:divider`, { x, y: y + 36 }, { x: x + width, y: y + 36 },
      { groupId: key }), ...stroke });
    members.forEach(({ id, text: member }, i) => elements.push({
      ...text(`${id}:label`, member, x + 12, y + 41 + i * 25, key), ...ink,
    }));
  }
  const namespaceBounds = new Map<string, Point & { width: number; height: number }>();
  const frames: Skeleton[] = [];
  function drawNamespace(scope: ClassNamespace): Point & { width: number; height: number } {
    const { path, title, line } = scope;
    const bounds = [...membersOf(path).map(({ id }) => geometry.get(id)!), ...childrenOf(path).map(drawNamespace)];
    const hasMembers = bounds.length > 0;
    const x = hasMembers ? Math.min(...bounds.map((b) => b.x)) - 24 : offset;
    const y = hasMembers ? Math.min(...bounds.map((b) => b.y)) - 40 : 0;
    const width = Math.max(144, textWidth(title) + 32, ...bounds.map((b) => b.x + b.width + 24 - x));
    const height = Math.max(80, ...bounds.map((b) => b.y + b.height + 24 - y));
    if (!hasMembers) offset += width + 140;
    const id = `namespace:${path}`;
    const frame = { x, y, width, height };
    namespaceBounds.set(path, frame);
    frames.unshift({ ...box(id, x, y, width, height, 'dashed'), groupIds: [], locked: !hasMembers });
    elements.push({ ...text(`${id}:label`, title, x + 12, y + 9, id), groupIds: [], locked: line === undefined, fontFamily: 2 });
    return frame;
  }
  childrenOf().forEach(drawNamespace);
  for (const { id, from, to, operator, left, right, text: label } of relations) {
    const a = geometry.get(from)!;
    const b = geometry.get(to)!;
    const dx = (b.x + b.width / 2) - (a.x + a.width / 2);
    const dy = (b.y + b.height / 2) - (a.y + a.height / 2);
    const edge = (box: typeof a, sign: number) => {
      const scale = Math.min(box.width / (2 * Math.abs(dx)), box.height / (2 * Math.abs(dy)));
      return { x: box.x + box.width / 2 + sign * dx * scale, y: box.y + box.height / 2 + sign * dy * scale };
    };
    const loop = dx === 0 && dy === 0;
    const start = loop ? { x: a.x + a.width, y: a.y + 12 } : edge(a, 1);
    const end = loop ? { x: b.x + b.width, y: b.y + 32 } : edge(b, -1);
    const [head1, head2] = operator.split(/--|\.\./);
    elements.unshift({ ...segment(id, start, end, {
      heads: [relationHead(head1), relationHead(head2)], dashed: operator.includes('..'),
      bend: loop ? [[36, 0], [36, 20]] : undefined,
      bindings: { start: { id: `class:${from}` }, end: { id: `class:${to}` } },
    }), ...connectors.get(id) });
    if (label) elements.push(text(`${id}:label`, label, (start.x + end.x - textWidth(label)) / 2 + (loop ? 48 : 0),
      (start.y + end.y) / 2 - 25, id));
    if (left) elements.push({ ...text(`${id}:left`, left, start.x + (end.x < start.x ? -textWidth(left) - 8 : 8), start.y + 8, id), locked: true });
    if (right) elements.push({ ...text(`${id}:right`, right, end.x + (end.x > start.x ? -textWidth(right) - 8 : 8), end.y + 8, id), locked: true });
  }
  let noteY = Math.max(0, ...[...geometry.values()].map(({ y, height }) => y + height)) + 48;
  const noteGeometry = new Map<string, Point>();
  for (const { id, target, text: label, formatting } of notes) {
    const rows = label.split('\n');
    const fontSize = formatting?.text?.fontSize ?? 16;
    const width = Math.max(144, ...rows.map((row) => Math.ceil(textWidth(row) * fontSize / 16) + 24));
    const height = 24 + rows.length * Math.ceil(Math.max(22, fontSize * 1.25));
    const owner = target === undefined ? undefined : geometry.get(target);
    const center = owner ? owner.x + owner.width / 2 : width / 2;
    const x = formatting?.x ?? center - width / 2;
    const y = formatting?.y ?? noteY;
    noteGeometry.set(id, { x, y });
    if (owner) elements.unshift(segment(`${id}:connector`, { x: center, y: owner.y + owner.height + 4 },
      { x: x + width / 2, y: y - 4 }, { heads: [null, null], dashed: true, locked: true,
        bindings: { start: { id: `class:${target}` }, end: { id } } }));
    const colors = formatting?.colors;
    elements.push({ ...box(id, x, y, width, height, 'dashed'), groupIds: [], ...formatting?.appearance,
      ...(formatting?.fillStyle && { fillStyle: formatting.fillStyle }),
      ...(formatting?.roundness !== undefined && { roundness: formatting.roundness }),
      ...(colors?.fill && { backgroundColor: colors.fill }), ...(colors?.stroke && { strokeColor: colors.stroke }),
      label: { ...sequenceLabel(id, label), ...formatting?.text, ...(colors?.color && { strokeColor: colors.color }) } });
    noteY += height + 32;
  }
  elements.unshift(...frames);
  const diagram = mapping(source, elements, (edit) => {
    const output = [...lines];
    const added: string[] = [];
    const removed = new Set<number>();
    const deleted = new Set([...classes.keys()].filter((id) => edit.removed(`class:${id}`)));
    const survivingRelations = new Set(relations.filter(({ id, from, to }) =>
      !deleted.has(from) && !deleted.has(to) && !edit.removed(id)));
    const endpoints = new Set([...survivingRelations].flatMap(({ from, to }) => [from, to]));
    const classIds = new Map<string, string>();
    const classBounds = new Map<string, Point & { width: number; height: number }>();
    const scopedAdditions = new Map<number, string[]>();
    function namespaceMovement(path: string | undefined, axis: keyof Point): number {
      if (!path) return 0;
      return edit.movement(`namespace:${path}`, axis) + namespaceMovement(namespaces.get(path)?.parent, axis);
    }
    for (const { path, name, title, line } of namespaces.values()) {
      if (line === undefined) continue;
      const label = edit.label(`namespace:${path}`, title);
      if (label !== title) {
        output[line] = lines[line].replace(/^(\s*namespace\s+[\w.-]+)(?:\s*\["[^"\]]+"\])?/, (_, prefix) =>
          label === name ? prefix : `${prefix}["${label}"]`);
      }
    }
    for (const { id, line, text: name, members, closingLine, namespace } of classes.values()) {
      const key = `class:${id}`;
      const position = positions.get(id);
      if (deleted.has(id)) {
        removed.add(line);
        if (closingLine !== undefined) removed.add(closingLine);
        for (const member of members) removed.add(member.line);
        if (position) removed.add(position.line);
        const style = styles.get(id);
        if (style) removed.add(style.line);
        continue;
      }
      classIds.set(key, id);
      classIds.set(`${key}:label`, id);
      for (const member of members) classIds.set(`${member.id}:label`, id);
      const fill = edit.changedColor(key, 'backgroundColor');
      const stroke = edit.changedColor(key, 'strokeColor');
      const color = edit.changedColor(`${key}:label`, 'strokeColor');
      if (fill !== undefined || stroke !== undefined || color !== undefined) {
        const style = styles.get(id);
        const colors = { ...style?.colors, ...(fill !== undefined && { fill }),
          ...(stroke !== undefined && { stroke }), ...(color !== undefined && { color }) };
        const directive = `style ${id} ${writeColors(colors)}`;
        if (style) output[style.line] = lines[style.line].replace(/\S.*$/, () => directive);
        else added.push(directive);
      }
      const label = edit.label(key, name);
      // Relationships can be a class's only declaration. Keep the surviving box when its last link goes away.
      const needsDeclaration = line < 0 && !members.length && !endpoints.has(id);
      if (label !== name || needsDeclaration) {
        const declaration = label === id ? `class ${id}` : `class ${id}["${label}"]`;
        if (line < 0) added.push(declaration);
        else output[line] = lines[line].replace(/^(\s*)class\s+[\w-]+(?:\["[^"]+"\])?/, (_, indent) => indent + declaration);
      }
      const { x, y } = geometry.get(id)!;
      const nextX = Math.round(edit.coordinate(key, 'x') + namespaceMovement(namespace, 'x'));
      const nextY = Math.round(edit.coordinate(key, 'y') + namespaceMovement(namespace, 'y'));
      classBounds.set(id, { ...geometry.get(id)!, x: nextX, y: nextY });
      if (nextX !== Math.round(x) || nextY !== Math.round(y) || (needsDeclaration && !position)) {
        const metadata = `%% class-layout ${id} ${nextX} ${nextY}`;
        if (position) output[position.line] = metadata;
        else added.push(metadata);
      }
      for (const { id, line, text } of members) {
        const label = edit.label(id, text, memberText);
        output[line] = replaceText(lines[line], text, label);
      }
    }
    for (const relation of relations) {
      const { id, line, text } = relation;
      const saved = connectors.get(id);
      if (!survivingRelations.has(relation)) {
        removed.add(line);
        if (saved) removed.add(line + 1);
        continue;
      }
      const label = edit.label(id, text, simpleText, Boolean(text));
      if (label !== text) {
        const offset = lines[line].lastIndexOf(text);
        output[line] = label ? replaceText(lines[line], text, label)
          : lines[line].slice(0, offset).replace(/[ \t]*:[ \t]*$/, '') + lines[line].slice(offset + text.length);
      }
      const style = edit.connectorStyle(id, saved);
      if (style) {
        const comment = writeConnectorStyle(lines[line], style);
        if (saved) output[line + 1] = comment;
        else output[line] += `\n${comment}`;
      }
    }
    for (const { id, line, text, raw, formatting, target } of notes) {
      if (target !== undefined && deleted.has(target)) {
        removed.add(line);
        if (formatting) removed.add(line + 1);
        continue;
      }
      const label = edit.label(id, text, classNoteText);
      if (label !== text) output[line] = replaceText(lines[line], raw, label.replaceAll('\n', '<br>'));
      const dx = edit.movement(id, 'x');
      const dy = edit.movement(id, 'y');
      const fill = edit.changedColor(id, 'backgroundColor');
      const stroke = edit.changedColor(id, 'strokeColor');
      const color = edit.changedColor(`${id}:label`, 'strokeColor');
      const appearance = edit.connectorStyle(id, formatting?.appearance);
      const fillStyle = edit.fillStyle(id);
      const textStyle = edit.noteTextStyle(id, formatting?.text);
      const roundness = edit.roundness(id);
      if (dx || dy || fill !== undefined || stroke !== undefined || color !== undefined || appearance || fillStyle || textStyle || roundness !== undefined) {
        const { x, y } = noteGeometry.get(id)!;
        const next: NoteFormatting = { ...formatting, ...(dx || dy ? { x: x + dx, y: y + dy } : {}),
          colors: { ...formatting?.colors, ...(fill !== undefined && { fill }),
            ...(stroke !== undefined && { stroke }), ...(color !== undefined && { color }) } };
        if (!Object.keys(next.colors!).length) delete next.colors;
        if (appearance) {
          delete appearance.strokeColor;
          if (Object.keys(appearance).length) next.appearance = appearance;
        }
        if (fillStyle) next.fillStyle = fillStyle;
        if (textStyle) next.text = textStyle;
        if (roundness !== undefined) next.roundness = roundness;
        const comment = `${lines[line].match(/^[ \t]*/)?.[0] ?? ''}%% class-note ${JSON.stringify(next)}`;
        if (formatting) output[line + 1] = comment;
        else output[line] += `\n${comment}`;
      }
    }
    let number = 1;
    for (const { id, type, x, y, width = 0, height = 0 } of edit.created) {
      if (type !== 'rectangle') continue;
      while (classes.has(`Class${number}`)) number++;
      const name = `Class${number++}`;
      classIds.set(id, name);
      classBounds.set(name, { x, y, width, height });
      const centerX = x + width / 2;
      const centerY = y + height / 2;
      const owner = [...namespaceBounds].find(([path, bounds]) => centerX >= bounds.x && centerX <= bounds.x + bounds.width &&
        centerY >= bounds.y && centerY <= bounds.y + bounds.height && namespaces.get(path)?.end !== undefined);
      const end = owner && namespaces.get(owner[0])?.end;
      if (end === undefined) added.push(`class ${name}`);
      else {
        const indent = `${lines[end].match(/^[ \t]*/)?.[0] ?? ''}    `;
        scopedAdditions.set(end, [...scopedAdditions.get(end) ?? [], `${indent}class ${name}`]);
      }
      added.push(`%% class-layout ${name} ${Math.round(x)} ${Math.round(y)}`);
    }
    const resolveEndpoint = (arrow: CanvasElement, end: boolean) => {
      const binding = end ? arrow.endBinding : arrow.startBinding;
      const bound = binding && classIds.get(binding.elementId);
      if (bound) return bound;
      const point = arrow.points?.at(end ? -1 : 0);
      if (!point) return;
      const x = arrow.x + point[0];
      const y = arrow.y + point[1];
      // Excalidraw may leave a tip inside a transparent class box unbound.
      const targets = [...classBounds].filter(([, box]) => x >= box.x && x <= box.x + box.width &&
        y >= box.y && y <= box.y + box.height);
      if (targets.length === 1) return targets[0][0];
    };
    for (const arrow of edit.created) {
      if (arrow.type !== 'arrow') continue;
      const from = resolveEndpoint(arrow, false);
      const to = resolveEndpoint(arrow, true);
      if (!from || !to) throw new Error('Draw the relationship between two class boxes.');
      added.push(`${from} --> ${to}`);
    }
    const remaining = output.flatMap((statement, line) => removed.has(line) ? [] : [...scopedAdditions.get(line) ?? [], statement]);
    if (added.length) remaining.splice(remaining.at(-1) === '' ? remaining.length - 1 : remaining.length, 0, ...added);
    return remaining.join('\n');
  });
  const formattingLines = new Set([...positions.values(), ...styles.values()].map(({ line }) => line));
  for (const { id, line } of relations) if (connectors.has(id)) formattingLines.add(line + 1);
  for (const { line, formatting } of notes) if (formatting) formattingLines.add(line + 1);
  return { ...diagram, resetFormatting: () => lines.filter((_, line) => !formattingLines.has(line)).join('\n') };
}

/** Style-only edits preserve statement order even if comment insertion changes scene IDs. */
export function mappedStyleOnly(before: string, after: string) {
  const withoutStyles = (source: string) => source.split('\n').filter((line, index, lines) =>
    !/^\s*(?:%% (?:graph-transition-style|graph-route|graph-native-style|graph-style|sequence-style|class-note|c4-text-align|c4-style)\s|style\s)/.test(line)
    && !(/^\s*%% c4-native-style \S+\s*$/.test(lines[index - 1] ?? '') && /^\s*UpdateElementStyle\s*\(/.test(line))
    && !(/^\s*%% c4-native-style \S+\s*$/.test(line) && /^\s*UpdateElementStyle\s*\(/.test(lines[index + 1] ?? ''))).join('\n');
  return before !== after && withoutStyles(before) === withoutStyles(after);
}

/** Source-owned mapping for supported diagrams. Unknown syntax is read-only as a whole. */
export function readMappedDiagram(source: string): (ReturnType<typeof mapping> & { resetFormatting?: () => string }) | undefined {
  const lines = source.split('\n');
  const header = diagramHeader(lines);
  switch (lines[header]?.trim()) {
    case 'quadrantChart': {
      const diagram = readQuadrantDiagram(lines, header);
      if (diagram) return mapping(source, diagram.elements, diagram.rewrite);
      break;
    }
    case 'block':
    case 'block-beta': {
      const diagram = readBlockDiagram(source, lines, header);
      if (diagram) return mapping(source, diagram.elements, diagram.rewrite);
      break;
    }
    case 'C4Context':
    case 'C4Container':
    case 'C4Component':
    case 'C4Dynamic':
    case 'C4Deployment': return readC4Diagram(source, lines, header);
    case 'sequenceDiagram': return readSequence(source, lines, header);
    case 'classDiagram': return readClasses(source, lines, header);
    case 'stateDiagram':
    case 'stateDiagram-v2': return readGraphDiagram(source, lines, header, 'state');
    case 'erDiagram': return readGraphDiagram(source, lines, header, 'entity');
    case 'requirementDiagram': return readGraphDiagram(source, lines, header, 'requirement');
  }
}
