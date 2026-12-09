import type { Edit, Skeleton } from './mappedDiagram.ts';

const size = 440;
const radius = 7;
const coordinate = '(?:0(?:\\.\\d+)?|1)';
const pointPattern = new RegExp(`^(\\s*)("[^"\\r\\n]+"|[^:"\\r\\n]+?)(\\s*:\\s*\\[\\s*)(${coordinate})(\\s*,\\s*)(${coordinate})(\\s*\\]\\s*)$`);
const headingPattern = /^(title|x-axis|y-axis|quadrant-[1-4])\s+(.+)$/;
const plainText = /^[\p{L}\p{M}\p{N} _.,!?'+&-]+$/u;
const quotedText = /^[^"`<>\r\n]+$/;
const unquote = (text: string) => text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1) : text;

function chartCoordinate(value: number) {
  return String(Math.round(Math.min(1, Math.max(0, value)) * 1_000_000) / 1_000_000);
}

/** Project the normalized Mermaid coordinates onto a fixed grid, then write completed point edits back to their own lines. */
export function readQuadrantDiagram(lines: string[], header: number) {
  const headings = new Map<string, string>();
  const points: { id: string; line: number; syntax: RegExpMatchArray; text: string; x: number; y: number }[] = [];
  for (let line = header + 1; line < lines.length; line++) {
    const body = lines[line].trim();
    if (!body || (body.startsWith('%%') && !body.startsWith('%%{'))) continue;
    const heading = body.match(headingPattern);
    if (heading) {
      const [, kind, value] = heading;
      const labels = kind.endsWith('-axis') ? value.split(/\s*-->\s*/) : [value];
      if (headings.has(kind) || labels.length > 2 || labels.some((label) => !unquote(label).trim())) return;
      headings.set(kind, value);
      continue;
    }
    const syntax = lines[line].match(pointPattern);
    if (!syntax) return;
    const text = unquote(syntax[2]);
    if (!text.trim() || !(syntax[2].startsWith('"') ? quotedText : plainText).test(text)) return;
    points.push({ id: `quadrant-point:${line}`, line, syntax, text, x: Number(syntax[4]), y: Number(syntax[6]) });
  }

  const elements: Skeleton[] = [];
  const label = (id: string, value: string | undefined, x: number, y: number,
    fontSize = 16, textAlign: 'center' | 'right' = 'center') => {
    if (!value) return;
    elements.push({ type: 'text', id, x, y, text: unquote(value), fontSize,
      fontFamily: 2, strokeColor: '#343a40', textAlign, locked: true });
  };
  const half = size / 2;
  const quadrants = [[half, 0, '#d3f9d8'], [0, 0, '#d0ebff'], [0, half, '#f1f3f5'], [half, half, '#fff3bf']] as const;
  for (const [index, [x, y, backgroundColor]] of quadrants.entries()) {
    elements.push({ type: 'rectangle', id: `quadrant:${index + 1}`, x, y, width: half, height: half,
      backgroundColor, fillStyle: 'solid', strokeColor: '#868e96', strokeWidth: 1, roughness: 0, locked: true });
    label(`quadrant-heading:${index + 1}`, headings.get(`quadrant-${index + 1}`), x + half / 2, y + 10);
  }
  label('quadrant-title', headings.get('title'), half, -40, 20);
  const [left, right] = headings.get('x-axis')?.split(/\s*-->\s*/) ?? [];
  const [bottom, top] = headings.get('y-axis')?.split(/\s*-->\s*/) ?? [];
  label('quadrant-x-left', left, half / 2, size + 12);
  label('quadrant-x-right', right, half * 1.5, size + 12);
  label('quadrant-y-top', top, -12, 4, 16, 'right');
  label('quadrant-y-bottom', bottom, -12, size - 20, 16, 'right');

  for (const { id, text, x, y } of points) {
    const left = size * x;
    const top = size * (1 - y);
    const groupIds = [`group:${id}`];
    elements.push({ type: 'ellipse', id, x: left - radius, y: top - radius, width: radius * 2, height: radius * 2,
      strokeColor: '#1864ab', backgroundColor: '#228be6', fillStyle: 'solid', roughness: 0, groupIds },
    { type: 'text', id: `${id}:label`, x: left + 11, y: top - 8, text, fontFamily: 2, fontSize: 16,
      strokeColor: '#212529', groupIds });
  }
  return { elements, rewrite(edit: Edit) {
    const output = [...lines];
    for (const { id, line, text, syntax, x, y } of points) {
      const name = edit.label(id, text, (value) => quotedText.test(value) && !value.startsWith('%%'));
      // Translate pixel deltas rather than rounding the untouched coordinate from its projected position.
      const dx = edit.movement(id, 'x');
      const dy = edit.movement(id, 'y');
      const [, indent, originalName, open, oldX, comma, oldY, close] = syntax;
      const nextName = name === text ? originalName : `"${name}"`;
      output[line] = indent + nextName + open + (dx ? chartCoordinate(x + dx / size) : oldX) +
        comma + (dy ? chartCoordinate(y - dy / size) : oldY) + close;
    }
    return output.join('\n');
  } };
}
