import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openDocument, resetDiagramFormatting } from '../../packages/mermaid_draw_core/src/diagramDocument.ts';
import { readMappedDiagram } from '../../packages/mermaid_draw_core/src/mappedDiagram.ts';
import { exampleNamed, examplePath } from '../diagrams/examples.ts';

function sceneOf(mapping: NonNullable<ReturnType<typeof readMappedDiagram>>) {
  return mapping.elements.flatMap((element) => {
    assert.ok(element.id);
    const { x, y } = element;
    const entry = { id: element.id, x, y,
      originalText: element.type === 'text' ? element.originalText ?? element.text : undefined };
    const label = 'label' in element ? element.label : undefined;
    return label?.id ? [entry, { id: label.id, x, y, originalText: label.text }] : [entry];
  });
}

function fixture(type: string, title: string) {
  const path = examplePath(type);
  const original = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  const document = openDocument(path, original);
  const diagram = exampleNamed(document, title);
  assert.equal(diagram.editable, true);
  const mapping = readMappedDiagram(diagram.source);
  assert.ok(mapping);
  return { document, original, diagram, mapping, scene: sceneOf(mapping) };
}

test('sequence boxes, critical options, break, lifetimes, numbering, and arrow heads round-trip', () => {
  const { diagram, mapping, scene } = fixture('sequence', 'Critical work and participant lifetimes');
  const labels = mapping.elements.filter(({ type }) => type === 'text');
  assert.deepEqual(labels.filter(({ id }) => id?.endsWith(':number')).map(({ text }) => text), ['4', '6', '8', '10', '12', '18']);
  assert.ok(labels.some(({ text }) => text === 'Clients'));
  const arrows = mapping.elements.filter(({ type }) => type === 'arrow');
  const [sync, cross, birth, notify, death] = arrows;
  assert.deepEqual([sync.startArrowhead, sync.endArrowhead, notify.endArrowhead], ['triangle', 'triangle', 'arrow']);
  assert.ok(mapping.elements.some(({ id }) => id === `${cross.id}:cross:1`));
  assert.equal(mapping.elements.filter(({ id }) => id?.includes(':central:')).length, 2);
  const worker = mapping.elements.find(({ id }) => id === 'participant:W')!;
  const lifeline = mapping.elements.find((element) => element.type === 'line' && element.id === 'participant:W:lifeline')!;
  assert.equal(worker.y + 24, birth.y);
  assert.equal(lifeline.y + lifeline.height!, death.y);
  const updated = mapping.update(scene, scene.map((element) => {
    if (element.originalText === 'Recover') return { ...element, originalText: 'Retry' };
    if (element.originalText === 'Clients') return { ...element, originalText: 'Web clients' };
    if (element.id === 'participant:W:label') return { ...element, originalText: 'Queue worker' };
    if (element.id === `${notify.id}:label`) return { ...element, originalText: 'Notify queue' };
    return element;
  }));
  assert.equal(updated, diagram.source.replace('Aqua Clients', 'Aqua Web clients').replace('option Recover', 'option Retry')
    .replace('actor W as Worker', 'actor W as Queue worker').replace('Notify service', 'Notify queue'));
  assert.ok(readMappedDiagram(updated));
  assert.throws(() => mapping.update(scene, scene.filter(({ id }) => id !== death.id)), /lifecycle directive/);
  assert.equal(readMappedDiagram('sequenceDiagram\ncreate actor A\nB->>C: No creation\n'), undefined);
});

test('half-arrow syntax survives a canvas label edit', () => {
  const { mapping, diagram, scene } = fixture('sequence', 'Half-arrow messages');
  const arrows = mapping.elements.filter(({ type }) => type === 'arrow');
  assert.equal(arrows.length, 8);
  assert.equal(mapping.elements.filter(({ id }) => id?.endsWith(':half-head')).length, 8);
  assert.equal(mapping.update(scene, scene.map((element) => element.originalText === 'Top'
    ? { ...element, originalText: 'Top revised' } : element)), diagram.source.replace(': Top\n', ': Top revised\n'));
});

test('nested and dotted namespaces preserve class structure and connections through edits', () => {
  const { mapping, scene, diagram, document, original } = fixture('class', 'Nested namespaces');
  assert.ok(mapping.elements.some(({ id }) => id === 'namespace:Platform.Data'));
  const namespace = mapping.elements.find(({ id }) => id === 'namespace:Platform.Services')!;
  const moved = scene.map((element) => element.id === namespace.id ? { ...element, x: element.x + 40 }
    : element.id === `${namespace.id}:label` ? { ...element, originalText: 'Background services' } : element);
  const edited = mapping.update(scene, [...moved, { type: 'rectangle', id: 'drawn', x: namespace.x + 40, y: namespace.y + 20,
    width: 10, height: 10 }]);
  assert.match(edited, /namespace Services\["Background services"\] \{[\s\S]+\+run\(\)\s+\}\n\s+class Class1\n\s+\}/);
  assert.match(edited, /Worker --> Repository\n%% class-layout Worker \d+ 0/);
  const saved = document.save(new Map([[diagram.id, edited]]));
  assert.equal(saved, original.replace(diagram.source, edited));
  const reopened = readMappedDiagram(exampleNamed(openDocument(document.name, saved), diagram.title).source)!;
  assert.ok(reopened.elements.some(({ id }) => id === 'class:Class1'));
  assert.match(reopened.resetFormatting!(), /namespace Services\["Background services"\]/);
});

test('optional and parallel fragments keep editable labels and independent message order', () => {
  const { mapping, scene, document, original, diagram } = fixture('sequence', 'Optional and parallel work');
  const markers = Object.fromEntries(mapping.elements.flatMap((element) => element.type === 'text' && element.id?.endsWith(':keyword')
    ? [[element.text, element.id]] : []));
  assert.deepEqual(Object.keys(markers), ['par', 'and', 'opt']);
  const arrowId = (name: string) => mapping.elements.find((element) => element.type === 'arrow' && element.label?.text === name)?.id;
  const updated = mapping.update(scene, scene.map((element) => {
    if (element.id === markers.opt.replace(':keyword', ':label')) return { ...element, originalText: 'Send progress' };
    if (element.id === markers.par.replace(':keyword', ':label')) return { ...element, originalText: 'Read cache' };
    if (element.id === markers.and.replace(':keyword', ':label')) return { ...element, originalText: 'Keep an audit trail' };
    if (element.id === arrowId('Return status') || element.id === arrowId('Log status')) return { ...element, y: element.y - 180 };
    return element;
  }));
  assert.match(updated.replace(/^\s*%% sequence-layout.*$/gm, ''),
    /opt Send progress\s+par Read cache\s+S-->>C: Return status\s+C->>S: Request status\s+and Keep an audit trail\s+C->>S: Log status\b/);
  const saved = document.save(new Map([[diagram.id, updated]]));
  assert.equal(saved, original.replace(diagram.source, updated));
  assert.ok(readMappedDiagram(exampleNamed(openDocument(document.name, saved), diagram.title).source));
});

test('adding and removing class boxes and associations preserves unrelated native syntax and metadata', () => {
  const { mapping, scene, diagram } = fixture('class', 'Create and connect classes');
  const added = mapping.update(scene, [...scene, { id: 'drawn', type: 'rectangle', x: 34, y: 145 },
    { id: 'new-link', type: 'arrow', x: 0, y: 0, startBinding: { elementId: 'drawn' }, endBinding: { elementId: 'class:Product' } }]);
  assert.equal(added, diagram.source + 'class Class1\n%% class-layout Class1 34 145\nClass1 --> Product\n');
  const reopening = readMappedDiagram(added)!;
  const reopened = sceneOf(reopening);
  assert.equal(reopening.update(reopened, reopened.filter(({ id }) => id !== 'class:Class1')), diagram.source);
  const arrow = reopening.elements.find((element) => element.type === 'arrow' && element.start?.id === 'class:Class1');
  assert.ok(arrow);
  assert.equal(reopening.update(reopened, reopened.filter(({ id }) => id !== arrow.id)),
    diagram.source + 'class Class1\n%% class-layout Class1 34 145\n');
  const product = mapping.elements.find((element) => element.type === 'rectangle' && element.id === 'class:Product')!;
  const from = { x: 45, y: 170 };
  const to = [product.x + 12 - from.x, product.y + 20 - from.y] as const;
  assert.equal(mapping.update(scene, [...scene, { id: 'drawn', type: 'rectangle', x: 34, y: 145, width: 144, height: 40 },
    { id: 'unbound', type: 'arrow', ...from, points: [[0, 0], to] }]), added);

  const source = 'classDiagram\nclass Order {\n    +ship()\n    %% keep this comment\n}\n' +
    'Order --> Receipt\n%% graph-transition-style strokeWidth:3\n%% note placement below\n' +
    'note for Order "Remember"\n%% class-note {"x":12}\nstyle Order fill:red\n%% class-layout Order 20 30\n';
  const withMetadata = readMappedDiagram(source)!;
  const before = sceneOf(withMetadata);
  const deleted = withMetadata.update(before, before.filter(({ id }) => id !== 'class:Order'));
  assert.match(deleted, /%% keep this comment\n%% note placement below\nclass Receipt\n%% class-layout Receipt /);
  assert.doesNotMatch(deleted, /Order|class-note|graph-transition-style|ship/);
});

test('block creation appends to the innermost grid and keeps existing spans and links', () => {
  const { mapping, scene, diagram } = fixture('block', 'Service grid');
  const entry = mapping.elements.find((element) => element.type === 'rectangle' && element.id === 'block:backend')!;
  const source = mapping.update(scene, [...scene,
    { id: 'created-block', type: 'rectangle', x: entry.x + 8, y: entry.y + 8, width: 20, height: 20 },
    { id: 'created-connection', type: 'arrow', x: 0, y: 0, startBinding: { elementId: 'block:api' },
      endBinding: { elementId: 'created-block' } },
  ]);
  assert.equal(source, diagram.source.replace('    end\n', '        Block1\n        api --> Block1\n    end\n'));
  assert.ok(readMappedDiagram(source)?.elements.some(({ id }) => id === 'block:Block1'));
  const empty = readMappedDiagram('block\n')!;
  assert.equal(empty.update([], [{ id: 'new', type: 'rectangle', x: 0, y: 0 }]), 'block\n    Block1\n');
  assert.throws(() => mapping.update(scene, [...scene, { id: 'floating', type: 'arrow', x: 0, y: 0 }]), /two different named blocks/);
});

test('quadrant point drags write normalized coordinates and preserve neighboring source', () => {
  const { mapping, scene, document, original, diagram } = fixture('quadrant', 'Impact and effort');
  const label = scene.find(({ originalText }) => originalText === 'Caching')!;
  const id = label.id.replace(/:label$/, '');
  assert.equal(mapping.update(scene, scene), diagram.source);
  const moved = scene.map((element) => element.id === id ? { ...element, x: element.x + 220, y: element.y - 220 }
    : element.id === label.id ? { ...element, originalText: 'Cache: service' } : element);
  const updated = mapping.update(scene, moved);
  assert.equal(updated, diagram.source.replace('Caching: [0.25, 0.25]', '"Cache: service": [0.75, 0.75]'));
  const saved = document.save(new Map([[diagram.id, updated]]));
  assert.equal(saved, original.replace(diagram.source, updated));
  const reopened = readMappedDiagram(exampleNamed(openDocument(document.name, saved), diagram.title).source)!;
  const point = sceneOf(reopened).find((element) => element.id === id)!;
  assert.deepEqual([point.x, point.y], [323, 103]);
  assert.equal(resetDiagramFormatting(updated, diagram.source), updated);
  const clamped = mapping.update(scene, scene.map((element) => element.id === id
    ? { ...element, x: element.x - 1000, y: element.y - 1000 } : element));
  assert.match(clamped, /Caching: \[0, 1\]/);
});

test('block swaps keep native spans, nested declarations, links, and surrounding Markdown', () => {
  const { mapping, scene, document, original, diagram } = fixture('block', 'Service grid');
  const [api, worker, backend, store] = ['api', 'worker', 'backend', 'store'].map((name) =>
    mapping.elements.find((element) => element.id === `block:${name}` && element.type === 'rectangle')!);
  const center = (box: typeof api) => ({ x: box.x + box.width! / 2, y: box.y + box.height! / 2 });
  const requests = scene.find(({ originalText }) => originalText === 'requests')!;
  const changed = scene.map((element) => {
    const target = element.id === api.id ? [api, worker] : element.id === backend.id ? [backend, store] : undefined;
    if (target) {
      const [from, to] = target.map(center);
      return { ...element, x: element.x + to.x - from.x, y: element.y + to.y - from.y };
    }
    if (element.id === requests.id) return { ...element, originalText: 'calls' };
    return element.id === 'block:api:label' ? { ...element, originalText: 'Public API' } : element;
  });
  const updated = mapping.update(scene, changed);
  const expected = diagram.source.replace('api["API"] worker["Worker"]', 'worker["Worker"] api["Public API"]')
    .replace(/(    block:backend:[\s\S]+?    end)\n(    store\["Database"\])/, '$2\n$1').replace('"requests"', '"calls"');
  assert.equal(updated, expected);
  const saved = document.save(new Map([[diagram.id, updated]]));
  assert.equal(saved, original.replace(diagram.source, expected));
  const reopened = readMappedDiagram(exampleNamed(openDocument(document.name, saved), diagram.title).source)!;
  assert.deepEqual(reopened.elements.filter(({ type }) => type === 'arrow').map(({ start, end }) => [start?.id, end?.id]),
    [['block:entry', 'block:api'], ['block:api', 'block:store'], ['block:worker', 'block:store']]);
  assert.equal(resetDiagramFormatting(updated, diagram.source), updated);
  assert.equal(mapping.update(scene, scene.map((element) => element.id === api.id
    ? { ...element, x: element.x + 2000 } : element)), diagram.source);
});

test('a composite can replace an inline block without changing its scope', () => {
  const source = 'block-beta\n    columns 3\n    a b c\n    block:group:2\n        child\n    end\n';
  const mapping = readMappedDiagram(source)!;
  const scene = sceneOf(mapping);
  const group = mapping.elements.find((element) => element.type === 'rectangle' && element.id === 'block:group')!;
  const b = mapping.elements.find((element) => element.type === 'rectangle' && element.id === 'block:b')!;
  const updated = mapping.update(scene, scene.map((element) => element.id === group.id
    ? { ...element, x: b.x + (b.width! - group.width!) / 2, y: b.y + (b.height! - group.height!) / 2 } : element));
  assert.match(updated, /a\s*\n +block:group:2\n +child\n +end\s*\n +c\n +b/);
});

test('unsupported chart and grid statements keep the whole diagram read-only', () => {
  for (const source of [
    'quadrantChart\nTask: [0.3, 1.1]\n',
    'quadrantChart\nTask: [0.3, 0.4]:::hot\n',
    'block\nblock:backend\n    A\n',
    'block\nA\nA --> missing\n',
    'block\nA B A\n',
    'block\nA B\nstyle A fill:#fff\n',
  ]) assert.equal(readMappedDiagram(source), undefined, source);
});

test('sequence canvas edits preserve IDs and operators, and reorder by source statement rather than label', () => {
  const { mapping, scene, document, original, diagram } = fixture('sequence', 'Message order and notes');
  const noteLabel = scene.find(({ originalText }) => originalText === 'Checkout')!;
  const request = mapping.elements.find((element) => element.type === 'arrow' && element.strokeStyle === 'solid')!;
  const reply = mapping.elements.find((element) => element.type === 'arrow' && element.strokeStyle === 'dashed')!;
  const moved = scene.map((element) => ({
    ...element,
    x: element.id === 'participant:C' ? 1000 : element.x,
    y: element.id === reply.id ? request.y - 20 : element.y,
    originalText: element === noteLabel ? 'Payment' : element.originalText === 'Customer' ? 'Buyer' : element.originalText,
  }));
  const updated = mapping.update(scene, moved);
  assert.equal(document.save(new Map([[diagram.id, updated]])), original.replace(
    '    actor C as Customer\n    participant S as Shop\n    C->>S: Place order\n    Note over C,S: Checkout\n    S-->>C: Order confirmed',
    '    participant S as Shop\n    %% sequence-layout participant S 252 0\n' +
    '    actor C as Buyer\n    %% sequence-layout participant C 1000 0\n' +
    '    S-->>C: Order confirmed\n    %% sequence-layout row 0 80\n' +
    '    C->>S: Place order\n    %% sequence-layout row 0 100\n' +
    '    Note over C,S: Payment\n    %% sequence-layout row 0 170',
  ));
  const next = readMappedDiagram(updated)!;
  const nextRequest = next.elements.find((element) => element.type === 'arrow' && element.strokeStyle === 'solid')!;
  const nextReply = next.elements.find((element) => element.type === 'arrow' && element.strokeStyle === 'dashed')!;
  assert.ok(nextReply.y < nextRequest.y);
  assert.ok(nextReply.x < nextRequest.x, 'arrows follow their reordered participants');
});

test('deleting one identically labeled sequence message preserves the other and intervening comments', () => {
  const source = 'sequenceDiagram\nparticipant A\nparticipant B\nA->>B: Ping\n%% sequence-style row stroke:#e03131\n%% keep\nA->>B: Ping\n';
  const mapping = readMappedDiagram(source)!;
  const arrows = mapping.elements.filter(({ type }) => type === 'arrow');
  const before = mapping.elements.map((element) => ({
    ...element, id: element.id!, originalText: element.type === 'text' ? element.text : undefined,
  }));
  const after = before.map((element) => ({ ...element, isDeleted: element.id === arrows[0].id }));
  assert.equal(mapping.update(before, after), source.replace('A->>B: Ping\n%% sequence-style row stroke:#e03131\n', ''));
});

function activationBars(source: string) {
  const mapping = readMappedDiagram(source);
  assert.ok(mapping, 'activations keep the sequence diagram editable');
  const arrows = mapping.elements.filter(({ type }) => type === 'arrow');
  const lifeline = (id: string) => mapping.elements.find((element) => element.id === `participant:${id}:lifeline`)!;
  const bars = mapping.elements.filter(({ id }) => id?.startsWith('activation:'));
  return { mapping, arrows, bars, lifeline };
}

test('explicit activate/deactivate draw a bar on the lifeline from the preceding message to the deactivating one', () => {
  const { arrows, bars, lifeline } = activationBars(
    'sequenceDiagram\nparticipant A\nparticipant B\nA->>B: Request\nactivate B\nB-->>A: Response\ndeactivate B\n');
  assert.equal(bars.length, 1);
  const [bar] = bars;
  assert.ok(bar.type === 'rectangle');
  assert.equal(bar.x + bar.width / 2, lifeline('B').x);
  assert.equal(bar.y, arrows[0].y);
  assert.equal(bar.y + bar.height, arrows[1].y);
});

test('+/- shorthand draws the same bar: + opens on the receiver, - closes on the sender', () => {
  const { arrows, bars, lifeline } = activationBars(
    'sequenceDiagram\nparticipant A\nparticipant B\nA->>+B: Request\nB-->>-A: Response\n');
  assert.equal(bars.length, 1);
  const [bar] = bars;
  assert.ok(bar.type === 'rectangle');
  assert.equal(bar.x + bar.width / 2, lifeline('B').x);
  assert.equal(bar.y, arrows[0].y);
  assert.equal(bar.y + bar.height, arrows[1].y);
});

test('nested activations of one participant stack outward and close innermost first', () => {
  const { arrows, bars } = activationBars(
    'sequenceDiagram\nparticipant A\nparticipant B\nA->>+B: One\nA->>+B: Two\nB-->>-A: Three\nB-->>-A: Four\n');
  assert.equal(bars.length, 2);
  const [outer, inner] = bars;
  assert.ok(outer.type === 'rectangle' && inner.type === 'rectangle');
  assert.deepEqual([outer.y, outer.y + outer.height], [arrows[0].y, arrows[3].y]);
  assert.deepEqual([inner.y, inner.y + inner.height], [arrows[1].y, arrows[2].y]);
  assert.ok(inner.x > outer.x, 'inner bar is offset to the right');
});

test('activations that cannot be resolved keep the whole sequence diagram read-only', () => {
  for (const body of ['A->>B: Hi\ndeactivate B', 'activate B\nA->>B: Hi', 'A->>B: Hi\nB-->>-A: Bye']) {
    assert.equal(readMappedDiagram(`sequenceDiagram\nparticipant A\nparticipant B\n${body}\n`), undefined, body);
  }
});

test('reordering a message carries its activate/deactivate lines with it', () => {
  const source = 'sequenceDiagram\nparticipant A\nparticipant B\nA->>B: Request\nactivate B\nA->>B: Log\nB-->>A: Response\ndeactivate B\n';
  const mapping = readMappedDiagram(source)!;
  const [, log, response] = mapping.elements.filter(({ type }) => type === 'arrow');
  const before = sceneOf(mapping);
  const after = before.map((element) => element.id === log.id ? { ...element, y: response.y + 20 } : element);
  const statements = mapping.update(before, after).split('\n').filter((line) => line && !line.trimStart().startsWith('%%'));
  assert.deepEqual(statements, ['sequenceDiagram', 'participant A', 'participant B', 'A->>B: Request', 'activate B',
    'B-->>A: Response', 'deactivate B', 'A->>B: Log']);
});

test('label edits keep the +/- markers, and a reorder that unbalances activations is rejected', () => {
  const source = 'sequenceDiagram\nparticipant A\nparticipant B\nA->>+B: Request\nB-->>-A: Response\n';
  const mapping = readMappedDiagram(source)!;
  const [request, response] = mapping.elements.filter(({ type }) => type === 'arrow');
  const before = sceneOf(mapping);
  const relabeled = before.map((element) => element.id === `${request.id}:label` ? { ...element, originalText: 'Ping' } : element);
  assert.equal(mapping.update(before, relabeled), source.replace('Request', 'Ping'));
  const reordered = before.map((element) => element.id === response.id ? { ...element, y: request.y - 20 } : element);
  assert.throws(() => mapping.update(before, reordered), /supported Mermaid syntax/);
});

test('sequence row colors and exact positions follow the statement when reordered and reopened', () => {
  const { mapping, scene, diagram } = fixture('sequence', 'Message order and notes');
  const note = mapping.elements.find((element) => element.type === 'rectangle' && element.label?.text === 'Checkout')!;
  const updated = mapping.update(scene, scene.map((element) => element.id === note.id
    ? { ...element, x: element.x + 19, y: 80, backgroundColor: '#ffc9c9' }
    : element.id === `${note.id}:label` ? { ...element, strokeColor: '#1971c2' } : element));
  assert.match(updated, /Note over C,S: Checkout\n\s*%% sequence-layout row 19 80\n\s*%% sequence-style row fill:#ffc9c9,color:#1971c2\n\s*C->>S: Place order/);
  const reopened = readMappedDiagram(updated)!.elements.find((element) =>
    element.type === 'rectangle' && element.label?.text === 'Checkout');
  assert.ok(reopened?.type === 'rectangle');
  assert.deepEqual([reopened.x, reopened.y, reopened.backgroundColor, reopened.label?.strokeColor],
    [note.x + 19, 80, '#ffc9c9', '#1971c2']);
  assert.equal(resetDiagramFormatting(updated, diagram.source), diagram.source.replace(
    '    C->>S: Place order\n    Note over C,S: Checkout', '    Note over C,S: Checkout\n    C->>S: Place order'));
});

test('a loop frame contains the official example’s reply and preserves its headless operators', () => {
  const { mapping, scene, diagram } = fixture('sequence', 'Loops');
  const frame = mapping.elements.find((element) => element.type === 'rectangle' && element.id?.startsWith('fragment:'));
  const [outside, inside] = mapping.elements.filter(({ type }) => type === 'arrow');
  assert.ok(frame?.type === 'rectangle' && frame.locked);
  assert.ok(outside.y < frame.y && inside.y > frame.y && inside.y < frame.y + frame.height);
  assert.equal(outside.endArrowhead, null);
  assert.equal(inside.endArrowhead, null);
  assert.equal(inside.strokeStyle, 'dashed');
  assert.equal(mapping.update(scene, scene), diagram.source);
});

test('nested sequence fragments retain branches, labels and formatting through reordering and export', () => {
  const { mapping, scene, document, original, diagram } = fixture('sequence', 'Nested loop and alternatives');
  const frames = mapping.elements.filter((element) => element.type === 'rectangle' && element.id?.startsWith('fragment:'));
  const [outer, inner] = [...frames].sort((a, b) => a.y - b.y);
  assert.equal(frames.length, 2);
  assert.ok(outer.y < inner.y && outer.x < inner.x);
  assert.ok(inner.x + inner.width < outer.x + outer.width && inner.y + inner.height < outer.y + outer.height);
  const dividers = mapping.elements.filter((element) => element.type === 'line' && element.id?.startsWith('fragment:'));
  assert.equal(dividers.length, 2);
  assert.ok(dividers.every(({ strokeStyle, locked }) => strokeStyle === 'dashed' && locked));

  const arrow = (label: string) => mapping.elements.find((element) => element.type === 'arrow' && element.label?.text === label)!;
  const acknowledge = arrow('Acknowledge');
  const retry = arrow('Retry later');
  const edited = mapping.update(scene, scene.map((element) => {
    if (element.id === acknowledge.id) return { ...element, y: -100, strokeColor: '#1971c2' };
    if (element.id === retry.id) return { ...element, y: -100 };
    if (element.originalText === 'Retry request') return { ...element, originalText: 'Retry checkout' };
    if (element.originalText === 'Service is ready') return { ...element, originalText: 'Result is ready' };
    if (element.originalText === 'Try again') return { ...element, originalText: 'Retry allowed' };
    if (element.originalText === 'Retry later') return { ...element, originalText: 'Retry soon' };
    return element;
  }));
  assert.match(edited, /loop Retry checkout\s+S-->>C: Acknowledge\s+%% sequence-layout row/);
  assert.match(edited, /%% keep this comment in the loop\s+C->>S: Send request\s+%% sequence-layout row/i);
  assert.match(edited, /alt Result is ready\s+C->>S: Get result[\s\S]+else Retry allowed\s+S-->>C: Retry soon[\s\S]+else Give up\s+Note over C,S: Contact support\s+end\s+C->>S: Record attempt\s+end\s+S-->>C: Finish/);
  assert.match(edited, /C->>S: Get result\s+activate S\s+S-->>C: Return result\s+deactivate S/);
  assert.equal(document.save(new Map([[diagram.id, edited]])), original.replace(diagram.source, edited));
  const reopened = readMappedDiagram(edited)!;
  const moved = reopened.elements.find((element) => element.type === 'arrow' && element.label?.text === 'Acknowledge')!;
  const movedRetry = reopened.elements.find((element) => element.type === 'arrow' && element.label?.text === 'Retry soon')!;
  assert.ok(moved.y > outer.y && moved.y < inner.y);
  assert.equal(moved.strokeColor, '#1971c2');
  assert.ok(movedRetry.y > dividers[0].y && movedRetry.y < dividers[1].y);
  const activation = reopened.elements.find(({ id }) => id === 'activation:0');
  assert.ok(activation?.type === 'rectangle' && activation.locked && activation.y < dividers[0].y);
  const reset = resetDiagramFormatting(edited, diagram.source);
  assert.doesNotMatch(reset, /%% (?:sequence-layout|sequence-style|graph-transition-style)/);
  assert.match(reset, /loop Retry checkout\s+S-->>C: Acknowledge[\s\S]+else Retry allowed\s+S-->>C: Retry soon/);
});

test('unlabelled branches and empty fragments survive edits and malformed delimiters are rejected', () => {
  const source = 'sequenceDiagram\nalt Ready\nA->>B: Go\nelse\nloop Check again\nend\nend\n';
  const mapping = readMappedDiagram(source);
  assert.ok(mapping);
  const before = sceneOf(mapping);
  const message = mapping.elements.find(({ type }) => type === 'arrow');
  assert.ok(message);
  const after = before.map((element) => ({ ...element, isDeleted: element.id === message.id }));
  assert.equal(mapping.update(before, after), source.replace('A->>B: Go\n', ''));
  for (const body of ['else Tomorrow', 'loop Retry', 'end', 'loop Again\nelse Wrong\nend',
    'alt Outer\nloop Inner\nelse Wrong\nend\nend', 'alt A\nend\nelse B', 'opt A\nand B\nend',
    'par A\nelse B\nend', 'critical A\nand B\nend', 'loop A\noption B\nend']) {
    assert.equal(readMappedDiagram(`sequenceDiagram\n${body}\n`), undefined, body);
  }
});

test('class canvas edits preserve composition and multiplicities, and moved classes reopen at their saved position', () => {
  const { mapping, scene, document, original, diagram } = fixture('class', 'Composition and members');
  const replacements = new Map([
    ['Purchase Order', 'Customer Order'], ['+submit() void', '+send() void'], ['contains', 'includes'],
  ]);
  const moved = scene.map((element) => ({
    ...element,
    ...(element.id === 'class:Order' ? { x: 48, y: -64 } : {}),
    originalText: replacements.get(element.originalText ?? '') ?? element.originalText,
  }));
  const updated = mapping.update(scene, moved);
  assert.equal(document.save(new Map([[diagram.id, updated]])), original.replace('["Purchase Order"]', '["Customer Order"]')
    .replace('+submit() void', '+send() void').replace(' : contains\n', ' : includes\n%% class-layout Order 48 -64\n'));
  const next = readMappedDiagram(updated)!;
  const order = next.elements.find(({ id }) => id === 'class:Order')!;
  assert.deepEqual([order.x, order.y], [48, -64]);
  const relation = next.elements.find(({ type }) => type === 'arrow');
  assert.equal(relation?.type === 'arrow' && relation.startArrowhead, 'diamond');
  assert.notEqual(relation?.y, mapping.elements.find(({ type }) => type === 'arrow')?.y);
  assert.equal(resetDiagramFormatting(updated, diagram.source), diagram.source.replace('Purchase Order', 'Customer Order')
    .replace('+submit() void', '+send() void').replace(' : contains', ' : includes'));
});

test('reopening a styled class applies its saved fill, outline, and text color', () => {
  const source = 'classDiagram\nclass Order\nOrder : +submit()\nstyle Order fill:#ffc9c9,stroke:#e03131,color:#1971c2\n';
  const [diagram] = openDocument('order.mermaid', source).diagrams;
  assert.equal(diagram.editable, true);
  const scene = readMappedDiagram(diagram.source)!.elements;
  const box = scene.find((element) => element.type === 'rectangle' && element.id === 'class:Order');
  assert.equal(box?.backgroundColor, '#ffc9c9');
  assert.equal(box?.strokeColor, '#e03131');
  assert.equal(scene.find((element) => element.type === 'text' && element.text === '+submit()')?.strokeColor, '#1971c2');
});

test('connector appearance reopens without changing class, sequence, or entity relationship operators', () => {
  for (const [source, statement] of [
    ['classDiagram\nAnimal <|-- Duck\nAnimal <|-- Fish\n', 'Animal <|-- Duck'],
    ['sequenceDiagram\nA-->>B: Ping\nA-->>B: Pong\n', 'A-->>B: Ping'],
    ['erDiagram\nA ||..o{ B : owns\nA ||--o{ C : owns\n', 'A ||..o{ B : owns'],
  ]) {
    const mapping = readMappedDiagram(source)!;
    const before = mapping.elements.map((element) => ({ ...element, id: element.id! }));
    const arrows = before.filter(({ type }) => type === 'arrow');
    if (source.startsWith('classDiagram')) arrows.reverse();
    const styled = mapping.update(before, before.map((element) => element.id === arrows[0].id
      ? { ...element, strokeColor: '#e03131', strokeWidth: 4, strokeStyle: 'dotted', opacity: 60, roughness: 2 }
      : element));
    assert.ok(styled.startsWith(source.slice(0, source.indexOf(statement)) + `${statement}\n%% `), styled);
    const reopened = readMappedDiagram(styled)!.elements.filter(({ type }) => type === 'arrow');
    if (source.startsWith('classDiagram')) reopened.reverse();
    const [first, second] = reopened;
    assert.deepEqual([first.strokeColor, first.strokeWidth, first.strokeStyle, first.opacity, first.roughness],
      ['#e03131', 4, 'dotted', 60, 2]);
    assert.equal(first.startArrowhead, arrows[0].startArrowhead);
    assert.equal(first.endArrowhead, arrows[0].endArrowhead);
    assert.equal(second.strokeColor, arrows[1].strokeColor);
    assert.equal(resetDiagramFormatting(styled, source), source);
  }
});

test('untouched scenes do not rewrite source and an invalid canvas label is rejected', () => {
  for (const [type, title] of [['sequence', 'Message order and notes'], ['class', 'Composition and members']]) {
    const { diagram, mapping, scene } = fixture(type, title);
    assert.equal(mapping.update(scene, scene), diagram.source);
    const after = scene.map((element) => element.originalText === 'Customer' || element.originalText === 'Purchase Order'
      ? { ...element, originalText: 'New\nline' } : element);
    assert.throws(() => mapping.update(scene, after), /single supported Mermaid statement/);
  }
});

test('class notes import as editable text and preserve their class attachment and line breaks', () => {
  const source = 'classDiagram\n    note "Inventory"\n    Product <|-- Book\n    note for Book "First<br/>Second"\n    class Book{\n        +String title\n    }\n';
  const document = openDocument('notes.mermaid', source);
  assert.equal(document.diagrams[0].editable, true);
  const mapping = readMappedDiagram(source)!;
  const scene = mapping.elements.flatMap((element) => {
    const shape = { id: element.id!, x: element.x, y: element.y };
    return 'label' in element && element.label?.id
      ? [shape, { ...shape, id: element.label.id, originalText: element.label.text }] : [shape];
  });
  assert.ok(scene.some((element) => 'originalText' in element && element.originalText === 'Inventory'));
  const attached = scene.find((element) => 'originalText' in element && element.originalText === 'First\nSecond');
  assert.ok(attached);
  assert.equal(mapping.update(scene, scene), source);
  assert.equal(mapping.update(scene, scene.map((element) => element === attached
    ? { ...element, originalText: 'Revised\nSecond' } : element)), source.replace('First<br/>Second', 'Revised<br>Second'));
});

test('standalone and attached class notes retain repeated moves and colors without needing a relationship', () => {
  for (const statement of ['note "First<br>Second"', 'note for Book "First<br>Second"']) {
    const source = `classDiagram\nclass Book\n${statement}\n${statement}\n%% keep this comment\n`;
    let mapping = readMappedDiagram(source)!;
    const scene = () => mapping.elements.flatMap((element) => {
      const shape = { ...element, id: element.id! };
      return 'label' in element && element.label?.id
        ? [shape, { id: element.label.id, x: element.x, y: element.y, originalText: element.label.text,
          strokeColor: element.label.strokeColor }] : [shape];
    });
    let before = scene();
    let note = mapping.elements.find((element) => element.type === 'rectangle' && element.id?.startsWith('class-note:'))!;
    const origin = { x: note.x, y: note.y };
    let updated = mapping.update(before, before.map((element) => element.id === note.id
      ? { ...element, x: element.x + 60, y: element.y + 40, backgroundColor: '#ffc9c9', strokeColor: '#e03131' }
      : element.id === `${note.id}:label` ? { ...element, originalText: 'Revised\nSecond', strokeColor: '#1971c2' } : element));
    mapping = readMappedDiagram(updated)!;
    note = mapping.elements.find((element) => element.type === 'rectangle' && element.id?.startsWith('class-note:'))!;
    assert.deepEqual([note.x, note.y, note.backgroundColor, note.strokeColor],
      [origin.x + 60, origin.y + 40, '#ffc9c9', '#e03131']);
    assert.ok(note.type === 'rectangle');
    assert.equal(note.label?.strokeColor, '#1971c2');
    before = scene();
    updated = mapping.update(before, before.map((element) => element.id === note.id
      ? { ...element, x: element.x - 20, y: element.y + 15 } : element));
    mapping = readMappedDiagram(updated)!;
    const notes = mapping.elements.filter((element) => element.type === 'rectangle' && element.id?.startsWith('class-note:'));
    assert.deepEqual([notes[0].x, notes[0].y], [origin.x + 40, origin.y + 55]);
    assert.notEqual(notes[1].backgroundColor, '#ffc9c9', 'identical notes keep independent formatting');
    assert.equal(resetDiagramFormatting(updated, source), source.replace('First<br>Second', 'Revised<br>Second'));
  }
});

test('class note stroke and fill styles survive text edits, shifted lines, and reset', () => {
  const source = 'classDiagram\nclass Book\nnote for Book "Details"\n';
  const mapping = readMappedDiagram(source)!;
  const before = mapping.elements.map((element) => ({ ...element, id: element.id! }));
  const note = before.find((element) => element.type === 'rectangle' && element.id.startsWith('class-note:'))!;
  const updated = mapping.update(before, before.map((element) => element === note
    ? { ...element, strokeWidth: 4, strokeStyle: 'dotted', opacity: 60, roughness: 2, fillStyle: 'cross-hatch' } : element));
  const shifted = updated.replace('class Book', '%% author comment\nclass Book').replace('"Details"', '"Edited<br>Details"');
  const reopened = readMappedDiagram(shifted)!.elements.find((element) => element.type === 'rectangle' && element.id?.startsWith('class-note:'))!;
  assert.deepEqual([reopened.strokeWidth, reopened.strokeStyle, reopened.opacity, reopened.roughness, reopened.fillStyle],
    [4, 'dotted', 60, 2, 'cross-hatch']);
  assert.equal(resetDiagramFormatting(shifted, source),
    source.replace('class Book', '%% author comment\nclass Book').replace('"Details"', '"Edited<br>Details"'));
});

test('class note typography, rounded corners, and text opacity survive reopening', () => {
  const source = 'classDiagram\nnote "Details"\n';
  const mapping = readMappedDiagram(source)!;
  const before = [
    { id: 'class-note:1', x: 0, y: 48, roundness: null },
    { id: 'class-note:1:label', x: 0, y: 48, originalText: 'Details', fontSize: 16, fontFamily: 3,
      textAlign: 'center', verticalAlign: 'middle', opacity: 100 },
  ];
  const after = [
    { ...before[0], roundness: { type: 3 as const }, opacity: 60 },
    { ...before[1], fontSize: 28, fontFamily: 2, textAlign: 'left', verticalAlign: 'top', opacity: 60 },
  ];
  const updated = mapping.update(before, after);
  const note = readMappedDiagram(updated)!.elements.find((element) => element.type === 'rectangle')!;
  assert.deepEqual(note.roundness, { type: 3 });
  assert.equal(note.opacity, 60);
  assert.ok(note.type === 'rectangle');
  assert.deepEqual([note.label?.fontSize, note.label?.fontFamily, note.label?.textAlign, note.label?.verticalAlign, note.label?.opacity],
    [28, 2, 'left', 'top', 60]);
  assert.equal(resetDiagramFormatting(updated, source), source);
});

test('invalid owned note metadata is rejected and unrelated comments are preserved', () => {
  for (const payload of ['{', '{"x":"bad"}', '{"appearance":{"opacity":101}}', '{"text":{"fontSize":-1}}']) {
    assert.throws(() => readMappedDiagram(`classDiagram\nnote "Details"\n%% class-note ${payload}\n`), /class note formatting/);
  }
  const source = 'classDiagram\n%% class-note {"x":25}\nnote "Details"\n%% author comment\n%% class-note {"x":40}\n';
  const mapping = readMappedDiagram(source)!;
  assert.equal(mapping.resetFormatting!(), source, 'only immediately adjacent owned formatting can be reset');
});

test('unknown class syntax is read-only and its source is preserved', () => {
  const source = 'classDiagram\nclick Order href "https://example.com"\nclass Order\n';
  const document = openDocument('sales.mermaid', source);
  assert.equal(document.diagrams[0].editable, false);
  assert.equal(document.save(new Map([[1, 'classDiagram\nclass Other\n']])), source);
});

test('nested concurrent states preserve scoped markers, notes, and transition targets after an alias edit', () => {
  const { mapping, scene, diagram } = fixture('state', 'Concurrent regions');
  const updated = mapping.update(scene, scene.map((element) => element.originalText === 'Idle'
    ? { ...element, originalText: 'Waiting for work' } : element));
  assert.match(updated, /state "Waiting for work" as Idle/);
  assert.match(updated, /\[\*\] --> Idle\n\s*Idle --> Running: begin\n\s*Running --> \[\*\]\n\s*--\n\s*\[\*\] --> Listening/);
  assert.match(updated, /note right of Active : Two regions/);
  assert.equal(mapping.update(scene, scene), diagram.source);
  assert.ok(readMappedDiagram(updated));
});

test('new State notes bind to the adjacent state, retain their positions, and survive text edits and reset', () => {
  const { mapping, scene, diagram, document, original } = fixture('state', 'State notes');
  const updated = mapping.update(scene, [...scene,
    { id: 'root-note', type: 'text', x: 860, y: 58, width: 120, height: 20, originalText: 'Check the result' },
    { id: 'nested-note', type: 'text', x: 84, y: 74, width: 140, height: 40, originalText: 'Check the result\nThen notify ops' },
  ]);
  assert.match(updated, /Waiting\s+note left of Waiting\s+Check the result\s+Then notify ops\s+end note\s+--\s+Processing/);
  assert.match(updated, /note right of Review : Check the result/);
  assert.equal(document.save(new Map([[diagram.id, updated]])), original.replace(diagram.source, updated));

  const reopened = readMappedDiagram(updated)!;
  const noteFor = (id: string) => {
    const edge = reopened.elements.find((element) => element.type === 'arrow' &&
      element.id?.startsWith('note-connector:') && element.start?.id === id);
    const note = reopened.elements.find((element) => element.id === edge?.end?.id);
    assert.ok(note?.type === 'rectangle');
    return note;
  };
  const waiting = 'state:state:/0/Panel/0/Waiting';
  const nested = noteFor(waiting);
  const root = noteFor('state:/0/Review');
  assert.deepEqual([nested.x, nested.y, root.x, root.y], [40, 74, 860, 58]);
  const reopenedScene = sceneOf(reopened);
  const edited = reopened.update(reopenedScene, reopenedScene.map((element) => {
    if (element.id === waiting) return { ...element, x: element.x + 12, y: element.y + 10 };
    if (element.id === nested.id) return { ...element, backgroundColor: '#ffc9c9' };
    if (element.originalText === 'Then notify ops') return { ...element, originalText: 'Notify support' };
    return element;
  }));
  const editedMapping = readMappedDiagram(edited)!;
  const editedNote = editedMapping.elements.find(({ id }) => id === nested.id)!;
  assert.deepEqual([editedNote.x, editedNote.y, editedNote.backgroundColor], [52, 84, '#ffc9c9']);
  const reset = resetDiagramFormatting(edited, diagram.source);
  assert.match(reset, /note left of Waiting\s+Check the result\s+Notify support\s+end note/);
  assert.match(reset, /note right of Complete : Keep this note/);
  assert.doesNotMatch(reset, /graph-(?:layout|style)/);

  const editedScene = sceneOf(editedMapping);
  const remaining = editedMapping.update(editedScene, editedScene.filter(({ id }) => id !== waiting));
  assert.doesNotMatch(remaining, /Waiting|Notify support|end note/);
  assert.match(remaining, /note right of Review : Check the result/);
  assert.match(remaining, /Keep this unrelated comment/);
  assert.equal(readMappedDiagram(remaining)!.elements.filter(({ id }) => id?.startsWith('note-connector:')).length, 2);
  assert.throws(() => mapping.update(scene, [...scene,
    { id: 'stray-note', type: 'text', x: 84, y: 600, originalText: 'No state nearby' },
  ]), /Place note text beside a state/);
});

test('the state documentation example lays out the main path and routes shortcuts around it', () => {
  const { mapping } = fixture('state', 'State transitions');
  const boxes = ['start:marker', 'Still', 'Moving', 'Crash', 'end:marker'].map((name) =>
    mapping.elements.find((element) => element.id === `state:/0/${name}` && (element.type === 'rectangle' || element.type === 'ellipse'))!);
  for (const [index, box] of boxes.slice(1).entries()) {
    assert.ok(box.y > boxes[index].y + boxes[index].height, 'the end marker must follow the main path');
    assert.equal(box.x + box.width / 2, boxes[0].x + boxes[0].width / 2);
  }
  const arrows = mapping.elements.filter((element) => element.type === 'arrow');
  const shortcut = arrows.find((arrow) => arrow.start?.id === 'state:/0/Still' && arrow.end?.id === 'state:/0/end:marker')!;
  const back = arrows.find((arrow) => arrow.start?.id === 'state:/0/Moving' && arrow.end?.id === 'state:/0/Still')!;
  assert.ok(shortcut.points?.slice(1, -1).length && shortcut.points.slice(1, -1).every(([x]) => shortcut.x + x < boxes[2].x));
  assert.ok(back.points?.slice(1, -1).length && back.points.slice(1, -1).every(([x]) => back.x + x > boxes[2].x + boxes[2].width));
});

test('state arrow styling survives line changes, and reset and deletion remove only its formatting', () => {
  const source = 'stateDiagram-v2\n    Start --> Ready: go\n    Ready --> Start: return\n';
  const mapping = readMappedDiagram(source)!;
  const before = mapping.elements.map((element) => ({ id: element.id!, x: element.x, y: element.y, strokeColor: '#1e1e1e' }));
  const arrow = mapping.elements.find((element) => element.type === 'arrow' && element.label?.text === 'go')!;
  const updated = mapping.update(before, before.map((element) => element.id === arrow.id
    ? { ...element, strokeColor: '#e03131', strokeWidth: 4, strokeStyle: 'dashed', opacity: 60, roughness: 1 } : element));
  assert.match(updated, /Start --> Ready: go\n +%% graph-transition-style /);
  const shifted = updated.replace('stateDiagram-v2\n', 'stateDiagram-v2\n    %% keep\n');
  const reopened = readMappedDiagram(shifted)!;
  const [styled, unstyled] = reopened.elements.filter((element) => element.type === 'arrow');
  assert.deepEqual([styled.strokeColor, styled.strokeWidth, styled.strokeStyle, styled.opacity, styled.roughness],
    ['#e03131', 4, 'dashed', 60, 1]);
  assert.notEqual(unstyled.strokeColor, '#e03131');
  assert.equal(resetDiagramFormatting(shifted, source), source.replace('stateDiagram-v2\n', 'stateDiagram-v2\n    %% keep\n'));
  const scene = reopened.elements.map((element) => ({ id: element.id!, x: element.x, y: element.y }));
  const deleted = reopened.update(scene, scene.filter(({ id }) => id !== styled.id));
  assert.doesNotMatch(deleted, /graph-transition-style|Start --> Ready/);
  assert.match(deleted, /Ready --> Start: return/);
});

test('entity relationship edits preserve keys, subgraphs, cardinalities, and relationship identity', () => {
  const { mapping, scene, diagram } = fixture('entity-relationship', 'Attributes and subgraphs');
  const updated = mapping.update(scene, scene.map((element) => {
    if (element.originalText === 'string? email UK "Contact address"') {
      return { ...element, originalText: 'string? billingEmail UK "Billing address"' };
    }
    if (element.originalText === 'places') return { ...element, originalText: 'places order' };
    return element;
  }));
  assert.equal(updated, diagram.source
    .replace('string? email UK "Contact address"', 'string? billingEmail UK "Billing address"')
    .replace('CUSTOMER ||--o{ ORDER : places', 'CUSTOMER ||--o{ ORDER : "places order"'));
  assert.ok(readMappedDiagram(updated));
});

test('deleting a relationship declares its implicit endpoints only when their scope needs it', () => {
  const { diagram } = fixture('entity-relationship', 'Entities declared by a relationship');
  const source = diagram.source + '"Buyer account" ||--|| AGENT : checks\n';
  const mapping = readMappedDiagram(source)!;
  const uses = mapping.elements.find((element) => element.type === 'arrow' && element.label?.text === 'uses')!;
  const updated = mapping.update(mapping.elements, mapping.elements.filter(({ id }) => id !== uses.id));
  assert.match(updated, /subgraph SALES \[Sales\]\n        "Buyer account"\n        CHANNEL\n    end/);
  assert.match(updated, /\n"Buyer account" \|\|--\|\| AGENT : checks\n$/);
  assert.doesNotMatch(updated, /graph-(?:route|transition-style)/);
});

test('moving an implicit entity to a sibling subgraph preserves its peer and the scoped connector', () => {
  const { mapping, scene, diagram } = fixture('entity-relationship', 'Entities declared by a relationship');
  const support = scene.find(({ id }) => id === 'entity:SUPPORT')!;
  const buyer = 'entity:Buyer%20account';
  const moved = mapping.update(scene, scene.map((element) => element.id === buyer
    ? { ...element, x: support.x + 24, y: support.y + 160 } : element));
  assert.match(moved, /subgraph SALES \[Sales\]\n        CHANNEL\n    end/);
  assert.match(moved, /subgraph SUPPORT \[Support\]\n        AGENT\n        "Buyer account"\n    end/);
  assert.match(moved, /^    "Buyer account" \}o\.\.\|\| CHANNEL : "uses"\n    %% graph-transition-style strokeWidth:4\n    %% graph-route \[\[200,130\]\]$/m);
  const reopened = readMappedDiagram(moved)!;
  const link = reopened.elements.find((element) => element.type === 'arrow')!;
  assert.deepEqual([link.start?.id, link.end?.id, link.strokeWidth, link.strokeStyle], [buyer, 'entity:CHANNEL', 4, 'dashed']);
  const reset = resetDiagramFormatting(moved, diagram.source);
  assert.equal(reset, moved.split('\n').filter((line) => !line.trimStart().startsWith('%% graph-')).join('\n'));
});

test('moving an entity relationship subgraph into a sibling carries its entities and bent relationship', () => {
  const { mapping, scene, diagram } = fixture('entity-relationship', 'Entities declared by a relationship');
  const sales = scene.find(({ id }) => id === 'entity:SALES')!;
  const support = scene.find(({ id }) => id === 'entity:SUPPORT')!;
  const x = support.x + 180;
  const y = support.y + 42;
  const moved = mapping.update(scene, scene.map((element) => element === sales ? { ...element, x, y } : element));
  assert.match(moved, /subgraph SUPPORT \[Support\]\n        AGENT\n        subgraph SALES \[Sales\]\n            "Buyer account" \}o\.\.\|\| CHANNEL : "uses"\n            %% graph-transition-style strokeWidth:4/);
  const reopened = readMappedDiagram(moved)!;
  const destination = reopened.elements.find(({ id }) => id === support.id)!;
  assert.deepEqual([destination.x, destination.y], [support.x, support.y]);
  for (const id of ['entity:Buyer%20account', 'entity:CHANNEL']) {
    const previous = scene.find((element) => element.id === id)!;
    const next = reopened.elements.find((element) => element.id === id)!;
    assert.deepEqual([next.x, next.y], [previous.x + x - sales.x, previous.y + y - sales.y]);
  }
  const link = reopened.elements.find((element) => element.type === 'arrow')!;
  assert.deepEqual([link.start?.id, link.end?.id, link.strokeWidth, link.strokeStyle],
    ['entity:Buyer%20account', 'entity:CHANNEL', 4, 'dashed']);
  assert.match(moved, /%% graph-route \[\[686,172\]\]/);
  assert.match(resetDiagramFormatting(moved, diagram.source), /AGENT\n        subgraph SALES/);
});

test('moving an entity to root carries its complete attribute block but not neighboring statements', () => {
  const { diagram } = fixture('entity-relationship', 'Attributes and subgraphs');
  const source = diagram.source.replace('            string? email', '            %% Optional contact details\n\n            string? email');
  const mapping = readMappedDiagram(source)!;
  const scene = sceneOf(mapping);
  const sales = mapping.elements.find(({ id }) => id === 'entity:SALES')!;
  const move = (x: number) => mapping.update(scene, scene.map((element) => element.id === 'entity:CUSTOMER' ? { ...element, x } : element));
  const right = sales.x + sales.width!;
  assert.equal(resetDiagramFormatting(move(right - 10), source), source, 'partial overlap retains membership');
  const block = source.match(/^        CUSTOMER\[.*?\n        \}\n/ms)![0];
  const expected = source.replace(block, '').replace('        CUSTOMER ||--o{ ORDER : places\n', '')
    + block.replace(/^    /gm, '') + '    CUSTOMER ||--o{ ORDER : places\n';
  assert.equal(resetDiagramFormatting(move(right + 10), source), expected);
});

test('adding a transition in a concurrent region writes it before that region closes', () => {
  const { mapping, scene } = fixture('state', 'Concurrent regions');
  const idle = mapping.elements.find((element) => 'label' in element && element.label?.text === 'Idle')!;
  const running = mapping.elements.find((element) => 'label' in element && element.label?.text === 'Running')!;
  const next = mapping.update(scene, [...scene, {
    id: 'drawn-transition', type: 'arrow', x: 0, y: 0,
    startBinding: { elementId: running.id! }, endBinding: { elementId: idle.id! },
  }]);
  assert.match(next, /Running --> \[\*\]\n\s*Running --> Idle\n\s*--/);
});

test('dashed rectangles create composite states and dashed lines create concurrent regions', () => {
  const source = 'stateDiagram-v2\n';
  const mapped = readMappedDiagram(source)!;
  const composite = mapped.update([], [{
    id: 'drawn-composite', type: 'rectangle', strokeStyle: 'dashed', x: 20, y: 30, width: 320, height: 220,
  }]);
  assert.match(composite, /state Composite1 \{\n\}/);
  assert.match(composite, /%% graph-layout state:\/0\/Composite1 20 30/);
  assert.match(composite, /%% graph-size state:\/0\/Composite1 320 220/);

  const reopened = readMappedDiagram(composite)!;
  const compositeBox = reopened.elements.find((element) => element.id === 'state:/0/Composite1')!;
  assert.deepEqual([compositeBox.width, compositeBox.height], [320, 220]);
  const before = reopened.elements.map((element) => ({ ...element, id: element.id! }));
  const withChild = reopened.update(before, [...before, {
    id: 'drawn-child', type: 'rectangle', x: 60, y: 100, width: 125, height: 48,
  }]);
  assert.match(withChild, /state Composite1 \{\n\s+State1\n\}/);
  const childMapping = readMappedDiagram(withChild)!;
  const childScene = childMapping.elements.map((element) => ({ ...element, id: element.id! }));
  const withRegion = childMapping.update(childScene, [...childScene, {
    id: 'drawn-region', type: 'line', strokeStyle: 'dashed', x: 240, y: 90,
    points: [[0, 0], [0, 130]] as const,
  }]);
  assert.match(withRegion, /state Composite1 \{\n\s+State1\n\s+--\n\}/);
  const withRegionMapping = readMappedDiagram(withRegion)!;
  const region = withRegionMapping.elements.find((element) => element.id?.endsWith(':region:0'));
  assert.equal(region?.type, 'line');
  assert.equal(region?.x, 240, 'the drawn boundary must not drift when its new region is empty');
  const regionScene = withRegionMapping.elements.map((element) => ({ ...element, id: element.id! }));
  const merged = withRegionMapping.update(regionScene, regionScene.filter(({ id }) => id !== region!.id));
  assert.doesNotMatch(merged, /^\s*--$/m);
  assert.doesNotMatch(merged, /:region:0/);
  assert.ok(readMappedDiagram(merged));
});

test('a dashed rectangle creates a nested entity relationship subgraph', () => {
  const source = 'erDiagram\n    CUSTOMER\n';
  const mapped = readMappedDiagram(source)!;
  const before = mapped.elements.map((element) => ({ ...element, id: element.id! }));
  const updated = mapped.update(before, [...before, {
    id: 'drawn-subgraph', type: 'rectangle', strokeStyle: 'dashed', x: 260, y: 20, width: 300, height: 180,
  }]);
  assert.match(updated, /subgraph Subgraph1 \["Subgraph1"\]\nend/);
  assert.match(updated, /%% graph-layout entity:Subgraph1 260 20/);
  assert.match(updated, /%% graph-size entity:Subgraph1 300 180/);
  const reopened = readMappedDiagram(updated)!;
  const group = reopened.elements.find((element) => element.id === 'entity:Subgraph1')!;
  assert.deepEqual([group.width, group.height], [300, 180]);
  const scene = sceneOf(reopened);
  const nested = reopened.update(scene, [...scene, {
    id: 'drawn-inner', type: 'rectangle', strokeStyle: 'dashed', x: 280, y: 70, width: 210, height: 124,
  }]);
  const groups = readMappedDiagram(nested)!;
  const boxes = sceneOf(groups);
  const moved = groups.update(boxes, boxes.map((element) => element.id === 'entity:CUSTOMER' ? { ...element, x: 300, y: 120 } : element));
  assert.match(moved, /subgraph Subgraph1 \["Subgraph1"\]\n    subgraph Subgraph2 \["Subgraph2"\]\n        CUSTOMER\n    end\nend/);
});

test('State reparenting carries aliases, scoped markers, notes and edge metadata through repeated edits and reset', () => {
  const { diagram } = fixture('state', 'State reparenting');
  let source = diagram.source;
  for (const [x, y, expected] of [[300, 80, 'state:state:/0/Workspace/0/Queued'],
    [300, 300, 'state:state:/0/Workspace/1/Queued'], [1100, 80, 'state:/0/Queued']] as const) {
    const mapping = readMappedDiagram(source)!;
    const before = mapping.elements.map((element) => ({ ...element, id: element.id! }));
    const queue = before.find(({ id }) => id.endsWith('/Queued'))!;
    const retry = before.find((element) => element.type === 'arrow' && element.label?.text === 'retry')!;
    source = mapping.update(before, before.map((element) => element.id === queue.id
      ? { ...element, x, y, backgroundColor: '#ffc9c9' }
      : element.id === retry.id ? { ...element, strokeColor: '#e03131', strokeWidth: 4 } : element));
    const reopened = readMappedDiagram(source)!;
    const state = reopened.elements.find(({ id }) => id === expected)!;
    assert.ok(state, source);
    assert.deepEqual([state.x, state.y, state.backgroundColor], [x, y, '#ffc9c9']);
    const arrows = reopened.elements.filter((element) => element.type === 'arrow');
    const loop = arrows.find((element) => element.label?.text === 'retry')!;
    assert.equal(loop.start?.id, expected);
    assert.equal(loop.end?.id, expected);
    assert.deepEqual([loop.strokeColor, loop.strokeWidth], ['#e03131', 4]);
    const prefix = expected.slice(0, -'Queued'.length);
    assert.ok(arrows.some((arrow) => arrow.start?.id === `${prefix}start:marker` && arrow.end?.id === expected));
    assert.ok(arrows.some((arrow) => arrow.start?.id === expected && arrow.end?.id === `${prefix}end:marker`));
    const note = arrows.find(({ id }) => id?.startsWith('note-connector:'))!;
    assert.equal(note.start?.id, expected);
    assert.ok(reopened.elements.some((element) => element.id === note.end?.id && element.x === x && element.y === y + 70),
      'saved note geometry follows its changing source line and scope');
    assert.equal(source.match(/state "Queued work" as Queued/g)?.length, 1);
    assert.match(source, /%% Keep this unrelated comment\./);
    assert.match(source, /direction LR\n\s+Idle\n/);
    assert.equal(reopened.update(reopened.elements.map((e) => ({ ...e, id: e.id! })),
      reopened.elements.map((e) => ({ ...e, id: e.id! }))), source, 'reopening must not trigger another structural edit');
  }
  const reset = readMappedDiagram(source)!.resetFormatting();
  assert.doesNotMatch(reset, /%% graph-/);
  assert.match(reset, /state "Queued work" as Queued/);
  assert.match(reset, /Queued --> Queued: retry/);
  assert.ok(readMappedDiagram(reset));
});

test('reset preserves editable ordering for empty concurrent regions in horizontal and vertical scopes', () => {
  for (const direction of ['LR', 'TB'] as const) {
    const source = `stateDiagram-v2\n    state Outer {\n        direction ${direction}\n        --\n        --\n        Populated\n        --\n        --\n    }\n`;
    const reset = readMappedDiagram(`${source}%% graph-layout state:/0/Outer:region:0 0 900\n%% graph-layout state:/0/Outer:region:1 0 700\n`)!;
    const clean = reset.resetFormatting();
    assert.doesNotMatch(clean, /graph-layout/);
    const reopened = readMappedDiagram(clean)!;
    const boundaries = reopened.elements.filter(({ id }) => id?.includes(':region:'));
    const across = boundaries.map(({ x, y }) => direction === 'LR' ? y : x);
    assert.deepEqual(across, [...across].sort((a, b) => a - b));
    assert.equal(new Set(across).size, 4, 'empty regions need distinct ordered boundaries');
    const scene = reopened.elements.map((element) => ({ ...element, id: element.id! }));
    assert.equal(reopened.update(scene, scene), clean, 'a reopened layout remains editable after reset');
    const edited = reopened.update(scene, scene.map((element) => element.id === 'state:state:/0/Outer/2/Populated'
      ? { ...element, backgroundColor: '#ffc9c9' } : element));
    assert.ok(readMappedDiagram(edited));
    assert.ok(readMappedDiagram(edited)!.elements.some(({ id }) => id === 'state:state:/0/Outer/2/Populated'));
  }
});

test('bent self and connected transitions translate with reparented states and reopen at the moved coordinates', () => {
  const source = [
    'stateDiagram-v2',
    '    state Parent {',
    '        direction LR',
    '        Idle',
    '    }',
    '    A --> A: loop',
    '    %% graph-route [[825,120],[850,120]]',
    '    A --> B: pair',
    '    %% graph-route [[825,220],[850,220]]',
    '%% graph-size state:/0/Parent 600 400',
    '%% graph-layout state:/0/A 700 100',
    '%% graph-layout state:/0/B 850 100',
  ].join('\n');
  const mapping = readMappedDiagram(source)!;
  const before = mapping.elements.map((element) => ({ ...element, id: element.id! }));
  const originalBends = new Map(before.filter((element) => element.type === 'arrow').map((element) =>
    [element.label?.text ?? '', element.points!.slice(1, -1).map(([x, y]) => [x + element.x, y + element.y])]));
  const moved = mapping.update(before, before.map((element) =>
    element.id === 'state:/0/A' ? { ...element, x: 100, y: 100 }
      : element.id === 'state:/0/B' ? { ...element, x: 250, y: 100 } : element));
  assert.match(moved, /%% graph-route \[\[225,120\],\[250,120\]\]/);
  assert.match(moved, /%% graph-route \[\[225,220\],\[250,220\]\]/);
  const reopened = readMappedDiagram(moved)!;
  for (const edge of reopened.elements.filter((element) => element.type === 'arrow')) {
    const bends = edge.points!.slice(1, -1).map(([x, y]) => [x + edge.x, y + edge.y]);
    assert.deepEqual(bends, originalBends.get(edge.label?.text ?? '')!.map(([x, y]) => [x - 600, y]));
  }
  assert.match(moved, /A --> A: loop/);
  assert.match(moved, /A --> B: pair/);
});

test('a partially overlapping state stays in its current composite while a fully outside drop moves to root', () => {
  const { diagram } = fixture('state', 'State reparenting');
  const mapping = readMappedDiagram(diagram.source)!;
  const before = mapping.elements.map((element) => ({ ...element, id: element.id! }));
  const queue = before.find(({ id }) => id === 'state:/0/Queued')!;
  const inside = mapping.update(before, before.map((element) => element.id === queue.id
    ? { ...element, x: 300, y: 80 } : element));
  const nested = readMappedDiagram(inside)!;
  const nestedScene = nested.elements.map((element) => ({ ...element, id: element.id! }));
  const nestedQueue = nestedScene.find(({ id }) => id.endsWith('/Queued'))!;
  const nestedOwner = nestedScene.find(({ id }) => id === 'state:/0/Workspace')!;
  const partialX = nestedOwner.x + nestedOwner.width! - nestedQueue.width! / 2;
  const partiallyOverlapping = nested.update(nestedScene, nestedScene.map((element) => element.id === nestedQueue.id
    ? { ...element, x: partialX, y: nestedQueue.y } : element));
  assert.ok(readMappedDiagram(partiallyOverlapping)!.elements.some(({ id }) => id === 'state:state:/0/Workspace/0/Queued'));
  const outside = nested.update(nestedScene, nestedScene.map((element) => element.id === nestedQueue.id
    ? { ...element, x: nestedOwner.x + nestedOwner.width! + 1, y: nestedQueue.y } : element));
  assert.ok(readMappedDiagram(outside)!.elements.some(({ id }) => id === 'state:/0/Queued'));
});

test('State reparenting rejects stranded transitions and colliding IDs but accepts moving connected selections', () => {
  const { diagram } = fixture('state', 'State reparenting');
  const source = diagram.source.replace('        Idle\n', '        Idle --> Peer: stay\n');
  const mapping = readMappedDiagram(source)!;
  const before = mapping.elements.map((element) => ({ ...element, id: element.id! }));
  const idle = before.find(({ id }) => id.endsWith('/Idle'))!;
  const peer = before.find(({ id }) => id.endsWith('/Peer'))!;
  assert.throws(() => mapping.update(before, before.map((element) => element.id === idle.id
    ? { ...element, x: 300, y: 300 } : element)), /Move connected states together/);
  const moved = mapping.update(before, before.map((element) => element.id === idle.id
    ? { ...element, x: 300, y: 300 } : element.id === peer.id ? { ...element, x: 470, y: 300 } : element));
  assert.match(moved, /--\n\s+Listening\n\s+Idle --> Peer: stay/);
  assert.equal(readMappedDiagram(moved)!.elements.filter(({ id }) => id?.endsWith('/Idle')).length, 1);

  const collision = readMappedDiagram(diagram.source.replace('        Listening\n', '        Idle\n'))!;
  const scene = collision.elements.map((element) => ({ ...element, id: element.id! }));
  assert.throws(() => collision.update(scene, scene.map((element) => element.id === idle.id
    ? { ...element, x: 300, y: 300 } : element)), /distinct source IDs/);
});

test('new transition formatting and labels stay adjacent to a reparented last statement', () => {
  const { diagram } = fixture('state', 'State reparenting');
  const source = diagram.source.replace(/^\s*\[\*\] --> Queued\n|^\s*Queued --> \[\*\]\n|^\s*note right of Queued[^\n]*\n/gm, '')
    .replace(/^%% graph-layout state:\/0\/(?:start:marker|end:marker|%40note-11)[^\n]*\n/gm, '');
  const mapping = readMappedDiagram(source)!;
  const arrow = mapping.elements.find((element) => element.type === 'arrow')!;
  const before = [...mapping.elements.map((element) => ({ ...element, id: element.id! })),
    { id: `${arrow.id}:label`, x: 0, y: 0, originalText: 'retry' }];
  const updated = mapping.update(before, before.map((element) => element.id === 'state:/0/Queued'
    ? { ...element, x: 300, y: 80 } : element.id === arrow.id ? { ...element, strokeWidth: 4 }
      : element.id === `${arrow.id}:label` ? { ...element, originalText: 'again' } : element));
  assert.match(updated, /Queued --> Queued: again\n\s+%% graph-transition-style strokeWidth:4\n\s+--/);
  assert.equal(readMappedDiagram(updated)!.elements.find((element) => element.type === 'arrow')?.strokeWidth, 4);
});

test('State creation chooses the drawn region and separators split existing disconnected states without losing descendant metadata', () => {
  const { mapping } = fixture('state', 'State reparenting');
  const before = mapping.elements.map((element) => ({ ...element, id: element.id! }));
  const created = mapping.update(before, [...before, {
    id: 'drawn-state', type: 'rectangle', x: 300, y: 80, width: 125, height: 48,
  }]);
  assert.match(created, /Idle\n\s+State1\n\s+--/);
  const split = mapping.update(before, [...before, {
    id: 'drawn-region', type: 'line', strokeStyle: 'dashed', x: 20, y: 280, points: [[0, 0], [600, 0]],
  }]);
  assert.match(split, /Idle\n\s+--\n\s+--\n\s+Listening/);
  assert.match(split, /%% graph-layout state:state:\/0\/Workspace\/2\/Listening 24 300/);
  const splitMapping = readMappedDiagram(split)!;
  const splitScene = splitMapping.elements.map((element) => ({ ...element, id: element.id! }));
  const firstSeparator = splitScene.find(({ id }) => id.endsWith(':region:0'))!;
  assert.throws(() => splitMapping.update(splitScene, splitScene.map((element) => element.id.endsWith(':region:1')
    ? { ...element, y: firstSeparator.y - 10 } : element)), /separators in source order/);
  const nested = readMappedDiagram(created.replace('        State1\n', '        state State1 {\n            state Leaf <<fork>>\n        }\n'))!;
  const scene = nested.elements.map((element) => ({ ...element, id: element.id! }));
  const separator = scene.find(({ id }) => id.endsWith(':region:0'))!;
  const merged = nested.update(scene, scene.filter(({ id }) => id !== separator.id));
  assert.match(merged, /%% graph-layout state:state:\/0\/Workspace\/0\/Listening 24 300/);
  assert.ok(readMappedDiagram(merged)!.elements.some(({ id }) => id?.endsWith('/0/State1/0/Leaf')));
});

test('moving a composite preserves nested concurrency, fork/join/choice declarations, multiline notes and descendant styles', () => {
  const { diagram } = fixture('state', 'State reparenting');
  const inner = 'state "Queued work" as Queued\n    state Queued {\n        state Fork <<fork>>\n' +
    '        Fork --> Fork: wait\n        --\n        state Join <<join>>\n        state Decide <<choice>>\n' +
    '        Join --> Decide\n        note left of Decide\n            Keep both lines\n            and their attachment\n        end note\n    }';
  const source = diagram.source.replace('state "Queued work" as Queued', inner)
    .replace(/%% graph-layout state:\/0\/%40note-11[^\n]*\n/, '') +
    '%% graph-layout state:state:/0/Queued/0/Fork 760 140\n' +
    '%% graph-style state:state:/0/Queued/0/Fork fill:#ffc9c9\n' +
    '%% graph-layout state:/0/Queued:region:0 830 122\n';
  const mapping = readMappedDiagram(source)!;
  const before = mapping.elements.map((element) => ({ ...element, id: element.id! }));
  const queue = before.find(({ id }) => id === 'state:/0/Queued')!;
  // Enlarge the destination explicitly before the move; do not capture its existing children.
  const workspace = before.find(({ id }) => id === 'state:/0/Workspace')!;
  const roomy = before.map((element) => element.id === workspace.id ? { ...element, width: 1400, height: 1000 } : element);
  const updated = mapping.update(before, roomy.map((element) => element.id === queue.id
    ? { ...element, x: 300, y: 300 } : element));
  const reopened = readMappedDiagram(updated)!;
  assert.ok(reopened.elements.some(({ id }) => id === 'state:state:state:/0/Workspace/1/Queued/0/Fork'));
  assert.match(updated, /%% graph-style state:state:state:\/0\/Workspace\/1\/Queued\/0\/Fork fill:#ffc9c9/);
  for (const statement of ['state Fork <<fork>>', 'state Join <<join>>', 'state Decide <<choice>>', 'Join --> Decide',
    'note left of Decide', 'Keep both lines', 'and their attachment', 'end note']) assert.ok(updated.includes(statement));
  assert.equal((updated.match(/^\s*--$/gm) ?? []).length, 2);
  assert.ok(reopened.elements.some((element) => element.id?.endsWith('/0/Fork') && element.x === 330 && element.y === 360));
  const nestedSeparator = 'state:state:/0/Workspace/1/Queued:region:0';
  assert.equal(reopened.elements.find(({ id }) => id === nestedSeparator)?.x, 400);
  const nextScene = reopened.elements.map((element) => ({ ...element, id: element.id! }));
  const translated = reopened.update(nextScene, nextScene.map((element) => element.id === workspace.id
    ? { ...element, x: element.x + 100 } : element));
  assert.equal(readMappedDiagram(translated)!.elements.find(({ id }) => id === nestedSeparator)?.x, 500);
});

test('splitting a connected pair is rejected and merging regions keeps their scoped start transitions', () => {
  const { diagram } = fixture('state', 'State reparenting');
  const source = diagram.source.replace('        Idle\n', '        [*] --> Idle\n')
    .replace('        Listening\n', '        [*] --> Listening\n        Listening --> Peer: stay\n') +
    '%% graph-layout state:state:/0/Workspace/0/start:marker 24 64\n' +
    '%% graph-layout state:state:/0/Workspace/1/start:marker 24 300\n';
  const mapping = readMappedDiagram(source)!;
  const before = mapping.elements.map((element) => ({ ...element, id: element.id! }));
  const separator = before.find(({ id }) => id.endsWith(':region:0'))!;
  const merged = mapping.update(before, before.filter(({ id }) => id !== separator.id));
  const arrows = readMappedDiagram(merged)!.elements.filter((element) => element.type === 'arrow');
  const starts = arrows.filter((arrow) => arrow.start?.id === 'state:state:/0/Workspace/0/start:marker');
  assert.deepEqual(starts.map((arrow) => arrow.end?.id).sort(),
    ['state:state:/0/Workspace/0/Idle', 'state:state:/0/Workspace/0/Listening']);
  assert.equal(merged.match(/%% graph-layout state:state:\/0\/Workspace\/0\/start:marker /g)?.length, 1);
  assert.doesNotMatch(readMappedDiagram(merged)!.resetFormatting(), /graph-layout .*\/start:marker /);
  const peer = before.find(({ id }) => id.endsWith('/Peer'))!;
  const withPeer = before.map((element) => element.id === peer.id ? { ...element, x: 300, y: 360 } : element);
  assert.throws(() => mapping.update(before, [...withPeer, {
    id: 'split-pair', type: 'line', strokeStyle: 'dashed', x: 20, y: 355, points: [[0, 0], [600, 0]],
  }]), /Move connected states together/);
});

test('C4 elements, boundaries, fields, relationships, layout and native styles round-trip', () => {
  const { mapping, diagram } = fixture('c4', 'System context');
  const before = mapping.elements.flatMap((element) => {
    const item = { ...element, id: element.id! };
    const label = 'label' in element ? element.label : undefined;
    return label?.id ? [item, { id: label.id, x: element.x, y: element.y, originalText: label.text }] : [item];
  });
  const after = before.map((element) => {
    if (element.id === 'c4:banking') return { ...element, x: element.x + 35, y: element.y + 20,
      backgroundColor: '#d0ebff', strokeColor: '#1971c2' };
    if (element.id === 'c4:banking:label') return { ...element, originalText: 'Online Banking', strokeColor: '#1864ab' };
    if (element.id === 'c4:banking:description') return { ...element, originalText: 'Manages customer accounts' };
    if (element.id === 'c4-relationship:8') return { ...element, strokeWidth: 4, strokeStyle: 'dashed' };
    return element;
  });
  const updated = mapping.update(before, after);
  assert.match(updated, /System\(banking, "Online Banking", "Manages customer accounts"\)/);
  assert.match(updated, /%% c4-layout banking /);
  assert.match(updated, /%% c4-native-style banking\nUpdateElementStyle\(banking,/);
  assert.match(updated, /%% graph-transition-style /);
  const reopened = readMappedDiagram(updated)!;
  assert.equal(reopened.elements.find((element) => element.id === 'c4:banking:label')?.text, 'Online Banking');
  assert.match(reopened.resetFormatting!(), /System\(banking, "Online Banking", "Manages customer accounts"\)/);
  assert.doesNotMatch(reopened.resetFormatting!(), /c4-layout|c4-native-style|graph-transition-style/);
  assert.equal(readMappedDiagram(diagram.source)?.elements.filter((element) => element.type === 'arrow').length, 2);
});

test('the Internet Banking System description wraps inside its box and preserves Mermaid text', () => {
  const { diagram, mapping } = fixture('c4', 'Official system context');
  const box = mapping.elements.find(({ id }) => id === 'c4:SystemAA')!;
  const description = mapping.elements.find(({ id }) => id === 'c4:SystemAA:description');
  assert.ok(description?.type === 'text');
  const lines = description.text.split('\n');
  assert.ok(lines.length > 1, 'the long description needs multiple lines');
  assert.ok(lines.every((line) => line.length * 8.5 <= box.x + box.width! - description.x - 14),
    'each line fits the inset box at 14px Cascadia');
  assert.ok(description.y + lines.length * description.fontSize! * description.lineHeight! < box.y + box.height!);
  const sourceText = 'Allows customers to view information about their bank accounts, and make payments.';
  assert.equal(lines.join(' '), sourceText);
  assert.equal(description.originalText, sourceText);

  const canvas = sceneOf(mapping);
  assert.equal(mapping.update(canvas, canvas), diagram.source);
  const edit = 'Allows customers to review balances and make payments.';
  const updated = mapping.update(canvas, canvas.map((element) => element.id === description.id
    ? { ...element, originalText: edit }
    : element));
  assert.equal(updated, diagram.source.replace(sourceText, edit));
});

test('C4 oval text defaults to center and alignment overrides survive reopen and reset', () => {
  const { diagram, mapping } = fixture('c4', 'System context');
  const labelId = 'c4:customer:label';
  const field = (scene: typeof mapping) => scene.elements.find((element) => element.type === 'text' && element.id === labelId)!;
  const oval = mapping.elements.find(({ id }) => id === 'c4:customer')!;
  assert.equal(field(mapping).textAlign, 'center');
  assert.equal(field(mapping).x, oval.x + oval.width! / 2);
  const before = mapping.elements.map((element) => ({ ...element, id: element.id! }));
  const updated = mapping.update(before, before.map((element) => element.id === labelId
    ? { ...element, textAlign: 'right' }
    : element));
  const reopened = readMappedDiagram(updated)!;
  assert.equal(field(reopened).textAlign, 'right');
  assert.ok(field(reopened).x > field(mapping).x);
  assert.equal(reopened.resetFormatting!(), diagram.source);
});

test('the C4 banking relationships keep both BiRel arrowheads outside their nodes after a move', () => {
  const { mapping } = fixture('c4', 'Official system context');
  const bankingId = 'c4:SystemAA';
  const before = sceneOf(mapping);
  const moved = mapping.update(before, before.map((element) => element.id === bankingId
    ? { ...element, x: element.x + 45, y: element.y + 35 }
    : element));

  for (const diagram of [mapping, readMappedDiagram(moved)!]) {
    const uses = diagram.elements.filter((element) => element.type === 'arrow' && element.label?.text === 'Uses');
    assert.equal(uses.length, 2);
    for (const arrow of uses) {
      assert.deepEqual([arrow.startArrowhead, arrow.endArrowhead], ['arrow', 'arrow']);
      for (const [binding, point] of [[arrow.start, arrow.points?.[0]], [arrow.end, arrow.points?.at(-1)]] as const) {
        assert.ok(point);
        const box = diagram.elements.find(({ id }) => id === binding?.id)!;
        const rx = box.width! / 2;
        const ry = box.height! / 2;
        const dx = Math.abs(arrow.x + point[0] - box.x - rx);
        const dy = Math.abs(arrow.y + point[1] - box.y - ry);
        assert.ok(box.type === 'ellipse' ? Math.hypot(dx / rx, dy / ry) > 1 : dx > rx || dy > ry,
          `${box.id} should not cover its arrowhead`);
      }
    }
  }
});

test('moving one nested C4 element keeps every other element fixed', () => {
  const { mapping } = fixture('c4', 'Official system context');
  const before = sceneOf(mapping);
  const movedId = 'c4:customerD';
  const updated = mapping.update(before, before.map((element) => element.id === movedId
    ? { ...element, x: element.x + 60, y: element.y + 40 }
    : element));
  const reopened = readMappedDiagram(updated)!;
  const positions = new Map(reopened.elements.map((element) => [element.id, [element.x, element.y]]));
  for (const element of mapping.elements.filter((candidate) => candidate.type === 'rectangle' || candidate.type === 'ellipse')) {
    const expected = element.id === movedId ? [element.x + 60, element.y + 40] : [element.x, element.y];
    assert.deepEqual(positions.get(element.id), expected, `${element.id} moved unexpectedly`);
  }
});

test('C4 canvas creation writes owned elements, boundaries and relationships', () => {
  const source = 'C4Container\n';
  const mapped = readMappedDiagram(source)!;
  const created = mapped.update([], [
    { id: 'box-a', type: 'rectangle', x: 10, y: 20, width: 180, height: 80 },
    { id: 'box-b', type: 'rectangle', x: 300, y: 20, width: 180, height: 80 },
    { id: 'link', type: 'arrow', x: 0, y: 0, startBinding: { elementId: 'box-a' }, endBinding: { elementId: 'box-b' } },
  ]);
  assert.match(created, /Container\(Container1, "Container1"\)/);
  assert.match(created, /Container\(Container2, "Container2"\)/);
  assert.match(created, /Rel\(Container1, Container2, "Uses"\)/);
  assert.ok(readMappedDiagram(created));

  const reopened = readMappedDiagram(created)!;
  const before = reopened.elements.map((element) => ({ ...element, id: element.id! }));
  const boundary = reopened.update(before, [...before, {
    id: 'boundary', type: 'rectangle', strokeStyle: 'dashed', x: 600, y: 20, width: 280, height: 180,
  }]);
  assert.match(boundary, /Boundary\(Boundary1, "Boundary1"\) \{\n\s*\}/);
  assert.ok(readMappedDiagram(boundary));
});

test('all legacy C4 headers accept common owned syntax and reject unknown calls', () => {
  for (const source of [
    'C4Context\nPerson_Ext(user, "User", $descr="External user")\nSystemDb(core, "Core", "Stores data")\nBiRel(user, core, "Uses")\n',
    'C4Container\nContainer_Boundary(app, "Application") {\nContainer(web, "Web", "TypeScript", "UI")\n}\n',
    'C4Component\nComponent(api, "API", "HTTP", "Handles requests")\nComponentDb(store, "Store", "SQL", "Persists data")\nRel_Back(api, store, "Reads")\n',
    'C4Dynamic\nContainer(a, "A", "Web", "First")\nContainer(b, "B", "API", "Second")\nRelIndex(1, a, b, "Calls")\nUpdateRelStyle(a, b, $lineColor="red")\n',
    'C4Deployment\nDeployment_Node(host, "Host", "Linux", "Production") {\nNode(runtime, "Runtime", "Node.js", "Process") {\nContainer(app, "App", "TypeScript", "Service")\n}\n}\n',
  ]) assert.ok(readMappedDiagram(source), source.split('\n')[0]);
  assert.equal(readMappedDiagram('C4Context\nAddElementTag("critical", $bgColor="red")\n'), undefined);
});

test('resetting entity formatting restores authored styles without reverting attribute edits', () => {
  const { diagram } = fixture('entity-relationship', 'Attributes and subgraphs');
  const source = diagram.source.replace('    direction LR', '    direction LR\n    style CUSTOMER stroke:#1971c2');
  const mapping = readMappedDiagram(source)!;
  const scene = mapping.elements.map((element) => ({
    id: element.id!, x: element.x, y: element.y, originalText: element.type === 'text' ? element.text : undefined,
    strokeColor: 'strokeColor' in element ? element.strokeColor : undefined,
  }));
  const owner = 'entity:CUSTOMER';
  const updated = mapping.update(scene, scene.map((element) => {
    if (element.id === owner) return { ...element, x: element.x + 25, backgroundColor: '#ffc9c9' };
    if (element.originalText === 'int id PK') return { ...element, originalText: 'uuid id PK' };
    return element;
  }));
  assert.match(updated, /style CUSTOMER fill:#ffc9c9/);
  const reopened = readMappedDiagram(updated)!.elements.find((element) => element.id === owner);
  assert.equal(reopened?.strokeColor, '#1971c2');
  assert.equal(reopened?.backgroundColor, '#ffc9c9');
  assert.equal(resetDiagramFormatting(updated, source), source.replaceAll('int id PK', 'uuid id PK'));
});

test('drawing attribute text inside an entity adds it to that entity without moving relationships', () => {
  const { mapping, scene, diagram } = fixture('entity-relationship', 'Attributes and subgraphs');
  const box = mapping.elements.find((element) => element.id === 'entity:CUSTOMER')!;
  const before = scene.map((element) => element.id === box.id ? { ...element, width: 280, height: 100 } : element);
  const updated = mapping.update(before, [...before, {
    id: 'drawn-attribute', type: 'text', originalText: 'string externalId UK', x: box.x + 10, y: box.y + 55,
  }]);
  assert.equal(updated, diagram.source.replace('"Contact address"\n', '"Contact address"\n            string externalId UK\n'));
});

test('requirement fields, typed links and formatting round-trip without rewriting neighboring Markdown', () => {
  const { diagram, document, original, mapping, scene } = fixture('requirement', 'Fields and reverse links');
  const [arrow] = mapping.elements.filter((element) => element.type === 'arrow');
  const box = 'requirement:Retry';
  assert.equal(arrow.start?.id, 'requirement:Checkout%20suite');
  assert.equal(arrow.end?.id, box);
  assert.equal(mapping.update(scene, scene), diagram.source);
  const updated = mapping.update(scene, scene.map((element) => {
    if (element.id === box) return { ...element, x: -40, y: 120, backgroundColor: '#ffc9c9' };
    if (element.id === arrow.id) return { ...element, strokeWidth: 4 };
    if (element.originalText === 'verifies') return { ...element, originalText: 'contains' };
    if (element.originalText === 'text: A failed payment can be retried.') return { ...element, originalText: 'text: Retry: orders 1-3' };
    return element;
  }));
  const semantic = diagram.source.replace('A failed payment can be retried.', '"Retry: orders 1-3"').replace('<- verifies -', '<- contains -');
  assert.equal(resetDiagramFormatting(updated, diagram.source), semantic);
  const saved = document.save(new Map([[diagram.id, updated]]));
  assert.equal(saved, original.replace(diagram.source, updated));
  const reopened = readMappedDiagram(exampleNamed(openDocument('saved.md', saved), diagram.title).source)!;
  const retry = reopened.elements.find(({ id }) => id === box)!;
  assert.deepEqual([retry.x, retry.y, retry.backgroundColor, retry.strokeColor], [-40, 120, '#ffc9c9', '#1971c2']);
  const [contains] = reopened.elements.filter((element) => element.type === 'arrow');
  assert.deepEqual([contains.startArrowhead, contains.endArrowhead, contains.strokeWidth], ['circle_outline', null, 4]);
  const before = reopened.elements.map((element) => ({ ...element, id: element.id! }));
  const again = reopened.update(before, before.map((element) => element.id === box ? { ...element, y: 135 }
    : element.type === 'text' && element.text === 'risk: medium' ? { ...element, originalText: 'risk: high' } : element));
  assert.equal(readMappedDiagram(again)!.elements.find(({ id }) => id === box)?.y, 135);
  assert.equal(resetDiagramFormatting(again, diagram.source), semantic.replace('risk: medium', 'risk: high'));
});

test('renaming a requirement updates both relationship directions and keeps formatting attached', () => {
  const { diagram } = fixture('requirement', 'Fields and reverse links');
  const source = diagram.source +
    '"Checkout suite"  - traces ->  Retry  %% keep spacing\n' +
    '%% graph-layout requirement:Retry 45 70\n';
  const mapping = readMappedDiagram(source)!;
  const before = sceneOf(mapping);
  const rename = (name: string) => mapping.update(before, before.map((element) =>
    element.id === 'requirement:Retry:label' ? { ...element, originalText: name } : element));
  assert.throws(() => rename('Checkout suite'), /already exists/);
  const renamed = rename('functionalRequirement RetryPayment');
  assert.equal(renamed, source
    .replace('functionalRequirement Retry {', 'functionalRequirement RetryPayment {')
    .replace('Retry <- verifies', 'RetryPayment <- verifies')
    .replace('->  Retry  %%', '->  RetryPayment  %%')
    .replace('style Retry ', 'style RetryPayment ')
    .replace('requirement:Retry ', 'requirement:RetryPayment '));
  const reopened = readMappedDiagram(renamed)!;
  const box = reopened.elements.find(({ id }) => id === 'requirement:RetryPayment')!;
  assert.deepEqual([box.x, box.y, box.strokeColor], [45, 70, '#1971c2']);
  assert.throws(() => rename('element Retry'), /kind/);
});

test('requirement syntax covers every declaration and relationship kind, with forward references', () => {
  const kinds = ['requirement', 'functionalRequirement', 'interfaceRequirement', 'performanceRequirement', 'physicalRequirement', 'designConstraint', 'element'];
  const relations = ['contains', 'copies', 'derives', 'satisfies', 'verifies', 'refines', 'traces'];
  const source = ['requirementDiagram', ...relations.map((rel, i) => `N${i} - ${rel} -> N0`),
    ...kinds.map((kind, i) => `${kind} N${i} {\n}`)].join('\n');
  const mapped = readMappedDiagram(source)!;
  assert.deepEqual(mapped.elements.flatMap((e) => e.type === 'rectangle' ? [e.label?.text] : []),
    kinds.map((kind, i) => `${kind} N${i}`));
  assert.deepEqual(mapped.elements.flatMap((e) => e.type === 'arrow' ? [e.label?.text] : []), relations);
});

test('dragging a service beside another requirement keeps their incoming links separate', () => {
  const source = `requirementDiagram
requirement Checkout {
}
requirement Payment {
}
element Service {
}
Checkout - contains -> Payment
Service - satisfies -> Payment
%% graph-layout requirement:Checkout -331 -38
%% graph-layout requirement:Payment -150 251
%% graph-layout requirement:Service 257 500`;
  const mapping = readMappedDiagram(source)!;
  const before = mapping.elements.map((e) => ({ ...e, id: e.id! }));
  const moveService = (x: number, y: number) => {
    const updated = mapping.update(before, before.map((e) => e.id === 'requirement:Service' ? { ...e, x, y } : e));
    return readMappedDiagram(updated)!.elements.filter((e) => e.type === 'arrow');
  };
  const [contains, satisfies] = moveService(257, -35);
  const end = (arrow: typeof contains) => {
    const [dx, dy] = arrow.points!.at(-1)!;
    return [arrow.x + dx, arrow.y + dy];
  };
  assert.notDeepEqual(end(contains), end(satisfies), 'different approaches should not share a final leg');
  assert.ok([contains, satisfies].every((e) => e.points?.length === 2), 'neither direct path intersects a third box');
  const [blocked] = moveService(-220, 100);
  assert.ok(blocked.points!.length > 2, 'still detour when the service actually blocks the checkout link');
});

test('drawing and removing requirements updates their fields, relationships and owned metadata', () => {
  const { mapping, scene, diagram } = fixture('requirement', 'Fields and reverse links');
  const box = mapping.elements.find((e) => e.type === 'rectangle' && e.id === 'requirement:Checkout%20suite')!;
  const base = scene.map((e) => e.id === box.id ? { ...e, width: box.width, height: box.height } : e);
  const updated = mapping.update(base, [...base,
    { type: 'rectangle', id: 'drawn', x: 30, y: 300 },
    { type: 'arrow', id: 'link', x: 0, y: 0, startBinding: { elementId: 'drawn' }, endBinding: { elementId: box.id! } },
  ]);
  assert.match(updated, /requirement Requirement1 \{\n\s+id: Requirement1\n/);
  assert.match(updated, /Requirement1 - traces -> "Checkout suite"/);
  const reopened = readMappedDiagram(updated)!;
  const before = reopened.elements.map((element) => ({ ...element, id: element.id! }));
  const added = before.find((e) => e.id === 'requirement:Requirement1')!;
  const withRisk = reopened.update(before, [...before, { type: 'text', id: 'row', x: added.x + 10, y: added.y + 42, originalText: 'risk: high' }]);
  assert.match(withRisk, /text: "New requirement"\n\s+risk: high\n}/);
  const withField = readMappedDiagram(withRisk)!;
  const beforeDelete = withField.elements.map((element) => ({ ...element, id: element.id! }));
  assert.equal(withField.update(beforeDelete, beforeDelete.filter((element) => element.id !== added.id)), diagram.source);
});

test('reconnecting a reverse requirement link uses declaration names, not edited id fields', () => {
  const source = 'requirementDiagram\nrequirement First {\n    id: 1\n}\nrequirement Second {\n    id: 2\n}\n' +
    'element Check suite {\n    type: automated;\n}\nFirst <- verifies - Check suite\n';
  const mapped = readMappedDiagram(source)!;
  const before = mapped.elements.map((e) => ({ ...e, id: e.id! }));
  const after = before.map((e) => {
    if (e.type === 'arrow') return { ...e, endBinding: { elementId: 'requirement:Second' } };
    if (e.id === 'requirement:Check%20suite') return { ...e, strokeColor: '#1971c2' };
    if (e.type === 'text' && e.text === 'id: 2') return { ...e, originalText: 'id: PAY-2' };
    if (e.type === 'text' && e.text === 'type: automated;') return { ...e, originalText: 'type: test suite' };
    return e;
  });
  const updated = mapped.update(before, after);
  assert.match(updated, /style "Check suite" stroke:#1971c2/);
  assert.equal(resetDiagramFormatting(updated, source), source.replace('First <-', 'Second <-')
    .replace('id: 2', 'id: "PAY-2"').replace('automated;', '"test suite"'));
  const [arrow] = readMappedDiagram(updated)!.elements.filter((e) => e.type === 'arrow');
  assert.equal(arrow.end?.id, 'requirement:Second');
});

test('connector bends belong to the statement and never excuse a detached endpoint that actually moved', () => {
  const source = 'requirementDiagram\nelement A {\n}\nrequirement B {\n}\nA - verifies -> B\nA - verifies -> B\n';
  const diagram = readMappedDiagram(source)!;
  const [arrow] = diagram.elements.filter((e) => e.type === 'arrow');
  const before = { ...arrow, id: arrow.id!, startBinding: { elementId: arrow.start!.id! }, endBinding: { elementId: arrow.end!.id! } };
  const end = arrow.points!.at(-1)!;
  const after = { ...before, endBinding: null, strokeWidth: 4, points: [[0, 0], [87, 42], end] as const };
  assert.throws(() => diagram.update([before], [{ ...after, points: [[0, 0], [87, 42], [end[0] + 30, end[1]]] }]),
    /Connect both ends/);
  const edited = diagram.update([before], [after]);
  const shifted = edited.replace('element A', '%% keep\n element A');
  const reopened = readMappedDiagram(shifted)!;
  const [first, second] = reopened.elements.filter((e) => e.type === 'arrow');
  assert.equal(first.strokeWidth, 4);
  assert.ok(first.points?.[1] && Math.abs(first.points[1][0] - 87) < 0.001 && Math.abs(first.points[1][1] - 42) < 0.001);
  assert.notDeepEqual(second.points?.[1], first.points?.[1]);
  assert.equal(reopened.resetFormatting?.(), source.replace('element A', '%% keep\n element A'));
  const deleted = reopened.update([{ ...first, id: first.id! }], []);
  assert.equal(deleted, source.replace('element A', '%% keep\n element A').replace('A - verifies -> B\n', ''));
});

test('unsupported requirement syntax stays read-only and invalid field or relationship edits are rejected', () => {
  const { diagram, mapping, scene } = fixture('requirement', 'Fields and reverse links');
  for (const [from, to] of [['risk: medium', 'risk: urgent'], ['verifymethod: test', 'verifymethod: guess'],
    ['type: "test suite"', 'risk: low'], ['<- verifies -', '- verifies -'], ['<- verifies -', '<- relates -'],
    ['Retry <-', 'Missing <-'], ['element "Checkout suite" {', 'element Retry {'], ['    }\n', '\n']]) {
    const source = diagram.source.replace(from, to);
    const doc = openDocument('unsupported.mermaid', source);
    assert.equal(doc.diagrams[0].editable, false, to);
    assert.equal(doc.save(new Map([[1, '']])), source);
  }
  for (const [from, to] of [['risk: medium', 'risk: urgent'], ['verifymethod: test', 'verifymethod: guess'], ['verifies', 'relates']]) {
    assert.throws(() => mapping.update(scene, scene.map((e) => e.originalText === from ? { ...e, originalText: to } : e)), /Use a/);
  }
});
