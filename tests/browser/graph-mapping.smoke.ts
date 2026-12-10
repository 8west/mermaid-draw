import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { openDocument, resetDiagramFormatting } from '../../packages/mermaid_draw_core/src/diagramDocument.ts';
import { readMappedDiagram } from '../../packages/mermaid_draw_core/src/mappedDiagram.ts';
import { exampleNamed, examplePath } from '../diagrams/examples.ts';

test('state and entity relationship examples open and accept new diagram nodes', { timeout: 20_000 }, async () => {
  const browser = await chromium.launch();
  try {
    for (const [type, feature, header, added] of [
      ['state', 'Concurrent regions', 'stateDiagram-v2', 'State1'],
      ['entity-relationship', 'Attributes and subgraphs', 'erDiagram', 'Entity1'],
    ]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
      const open = page.getByLabel('Open Markdown or Mermaid file');
      await open.setInputFiles(examplePath(type));
      const featureTab = page.getByRole('tab', { name: feature, exact: true });
      await featureTab.click();
      const canvas = page.getByRole('tabpanel').locator('.excalidraw');
      await canvas.waitFor();
      await page.locator('button:not(:disabled)').and(page.getByRole('button', { name: 'Download', exact: true })).waitFor();
      await page.getByRole('radio', { name: 'Rectangle', exact: true }).locator('..').click();
      await page.mouse.move(1025, 720);
      await page.mouse.down();
      await page.mouse.move(1135, 773, { steps: 10 });
      await page.mouse.up();
      const reset = page.getByRole('button', { name: 'Reset styles' });
      await page.locator('button:not(:disabled)').and(reset).waitFor({ timeout: 3000 });
      await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
      const saved = await page.getByRole('textbox', { name: 'Document source' }).inputValue();
      const { source } = exampleNamed(openDocument(`${type}.md`, saved), feature);
      assert.match(source, new RegExp(`^${header}$`, 'm'));
      assert.match(source, new RegExp(`^\\s*${added}$`, 'm'));
      assert.match(source, /%% graph-layout/);
      await open.setInputFiles({ name: 'reopened.md', mimeType: 'text/markdown', buffer: Buffer.from(saved) });
      await page.getByRole('heading', { name: 'reopened.md', exact: true }).waitFor();
      await featureTab.click();
      await canvas.waitFor();
      await page.locator('button:not(:disabled)').and(reset).waitFor({ timeout: 3000 });
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test('ER entity membership survives download, reopen, reset and the reverse drag', { timeout: 30_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    page.setDefaultTimeout(4000);
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const path = examplePath('entity-relationship');
    const original = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const feature = 'Attributes and subgraphs';
    const example = (value: string) => exampleNamed(openDocument(path, value), feature).source;
    const initial = example(original);
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const tab = page.getByRole('tab', { name: feature, exact: true });
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    const exportDocument = async () => {
      const pending = page.waitForEvent('download');
      await download.click();
      return readFileSync((await (await pending).path())!, 'utf8').replace(/\r\n/g, '\n');
    };
    const view = async (source: string) => {
      const bounds = await page.getByRole('tabpanel').locator('.excalidraw').boundingBox();
      assert.ok(bounds);
      const boxes = readMappedDiagram(source)!.elements.filter(({ type }) => type === 'rectangle');
      const ox = bounds.x + bounds.width / 2 -
        (Math.min(...boxes.map(({ x }) => x)) + Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
      const oy = bounds.y + bounds.height / 2 -
        (Math.min(...boxes.map(({ y }) => y)) + Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
      const box = (name: string) => boxes.find(({ id }) => id === `entity:${name}`)!;
      return { ox, oy, customer: box('CUSTOMER'), orders: box('ORDERS'), sales: box('SALES') };
    };
    const drag = async (x: number, y: number, dx: number, dy: number) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 12 });
      await page.mouse.up();
      await download.waitFor();
    };
    await open.setInputFiles(path);
    await tab.click();
    await download.waitFor();
    const { ox, oy, customer, orders } = await view(initial);
    await page.mouse.click(ox + orders.x + orders.width! / 2, oy + orders.y + orders.height!);
    await drag(ox + orders.x + orders.width! + 4, oy + orders.y + orders.height! + 4, 240, 150);
    await drag(ox + customer.x + customer.width! / 2, oy + customer.y,
      orders.x + 24 - customer.x, orders.y + 175 - customer.y);
    const exported = await exportDocument();
    const persisted = example(exported);
    const block = initial.match(/^        CUSTOMER\[.*?\n        \}\n/ms)![0];
    const nested = initial.replace(block, '').replace('        end\n', block.replace(/^ +/gm, '    $&') + '        end\n');
    assert.equal(resetDiagramFormatting(persisted, initial), nested);
    assert.equal(exported, original.replace(initial, persisted), 'only the edited Mermaid block changes');

    await open.setInputFiles({ name: 'reopened-er.md', mimeType: 'text/markdown', buffer: Buffer.from(exported) });
    await page.getByRole('heading', { name: 'reopened-er.md', exact: true }).waitFor();
    await tab.click();
    await page.getByRole('button', { name: 'Reset styles' }).click();
    const reset = example(await exportDocument());
    assert.equal(reset, nested);
    const resetView = await view(reset);
    await drag(resetView.ox + resetView.customer.x + resetView.customer.width! / 2, resetView.oy + resetView.customer.y,
      resetView.sales.x + 12 - resetView.customer.x, resetView.sales.y + 44 - resetView.customer.y);
    const returned = example(await exportDocument());
    assert.equal(resetDiagramFormatting(returned, initial), initial.replace(block, '').replace('    end\n    ORDER }o', block + '    end\n    ORDER }o'));
  } finally {
    await browser.close();
  }
});

test('dropping a populated entity relationship subgraph into a sibling survives download and reopen', { timeout: 25_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    page.setDefaultTimeout(4000);
    const path = examplePath('entity-relationship');
    const feature = 'Entities declared by a relationship';
    const example = (value: string) => exampleNamed(openDocument(path, value), feature).source;
    const original = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const before = example(original);
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const tab = page.getByRole('tab', { name: feature, exact: true });
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    await open.setInputFiles(path);
    await tab.click();
    await download.waitFor();
    const bounds = await canvas.boundingBox();
    assert.ok(bounds);
    const boxes = readMappedDiagram(before)!.elements.filter(({ type }) => type === 'rectangle');
    const sales = boxes.find(({ id }) => id === 'entity:SALES')!;
    const support = boxes.find(({ id }) => id === 'entity:SUPPORT')!;
    const midX = (Math.min(...boxes.map(({ x }) => x)) + Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
    const midY = (Math.min(...boxes.map(({ y }) => y)) + Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
    const x = bounds.x + bounds.width / 2 - midX + sales.x + sales.width! / 2;
    const y = bounds.y + bounds.height / 2 - midY + sales.y;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + support.x + 180 - sales.x, y + support.y + 42 - sales.y, { steps: 12 });
    await page.mouse.up();

    const pending = page.waitForEvent('download');
    await download.click();
    const saved = readFileSync((await (await pending).path())!, 'utf8');
    const nested = example(saved);
    assert.match(nested, /subgraph SUPPORT \[Support\]\n        AGENT\n        subgraph SALES \[Sales\]\n            "Buyer account" \}o\.\.\|\| CHANNEL : "uses"/);
    assert.equal(saved.replace(/\r\n/g, '\n'), original.replace(before, nested));

    await open.setInputFiles({ name: 'nested-sales.md', mimeType: 'text/markdown', buffer: Buffer.from(saved) });
    await page.getByRole('heading', { name: 'nested-sales.md', exact: true }).waitFor();
    await tab.click();
    await canvas.waitFor();
    await page.getByRole('button', { name: 'Reset styles' }).click();
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    const reset = await page.getByRole('textbox', { name: 'Document source' }).inputValue();
    assert.equal(example(reset), resetDiagramFormatting(nested, before));
  } finally {
    await browser.close();
  }
});

test('renaming an entity attribute on the canvas preserves its key and comment after reopen', { timeout: 25_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    page.setDefaultTimeout(4000);
    const path = examplePath('entity-relationship');
    const original = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const feature = 'Attributes and subgraphs';
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const tab = page.getByRole('tab', { name: feature, exact: true });
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    const before = 'string? email UK "Contact address"';
    const after = 'string? billingEmail UK "Contact address"';
    const edit = canvas.locator('textarea:visible');

    const openAttribute = async (document: string, value: string) => {
      await tab.click();
      await download.waitFor();
      const bounds = await canvas.boundingBox();
      assert.ok(bounds);
      const { source } = exampleNamed(openDocument(path, document), feature);
      const elements = readMappedDiagram(source)!.elements;
      const boxes = elements.filter(({ type }) => type === 'rectangle');
      const field = elements.find((element) => element.type === 'text' && element.text === value);
      assert.ok(field, `missing attribute row: ${value}`);
      const midX = (Math.min(...boxes.map(({ x }) => x)) + Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
      const midY = (Math.min(...boxes.map(({ y }) => y)) + Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
      const x = bounds.x + bounds.width / 2 - midX + field.x + 30;
      const y = bounds.y + bounds.height / 2 - midY + field.y + 8;
      // Enter the entity's group, then open its attribute text editor.
      await page.mouse.dblclick(x, y);
      await page.mouse.dblclick(x, y);
      assert.equal(await edit.inputValue(), value);
    };

    await open.setInputFiles(path);
    await openAttribute(original, before);
    await edit.fill(after);
    await page.keyboard.press('Escape');
    await edit.waitFor({ state: 'hidden' });
    const pending = page.waitForEvent('download');
    await download.click();
    const exported = readFileSync((await (await pending).path())!, 'utf8');
    assert.equal(exported.replace(/\r\n/g, '\n'), original.replace(before, after));

    await open.setInputFiles({ name: 'renamed-attribute.md', mimeType: 'text/markdown', buffer: Buffer.from(exported) });
    await page.getByRole('heading', { name: 'renamed-attribute.md', exact: true }).waitFor();
    await openAttribute(exported, after);
  } finally {
    await browser.close();
  }
});

test('ER relationship label and stroke edits survive download and reopen, and reset keeps the native relationship', { timeout: 45_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    page.setDefaultTimeout(7500);
    const path = examplePath('entity-relationship');
    const original = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const feature = 'Relationship labels and styling';
    const example = (value: string) => exampleNamed(openDocument(path, value), feature).source;
    const initial = example(original);
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const tab = page.getByRole('tab', { name: feature, exact: true });
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    const editor = canvas.locator('textarea:visible');
    const reset = page.getByRole('button', { name: 'Reset styles' });
    const save = async () => {
      const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
      return readFileSync((await file.path())!, 'utf8').replace(/\r\n/g, '\n');
    };
    const view = async (value: string) => {
      const bounds = await canvas.boundingBox();
      const mapping = readMappedDiagram(value);
      assert.ok(bounds && mapping);
      const boxes = mapping.elements.filter(({ type }) => type === 'rectangle');
      const relationship = mapping.elements.find((element) => element.type === 'arrow' &&
        element.start?.id === 'entity:Buyer%20account' && element.end?.id === 'entity:ORDER');
      assert.ok(relationship?.type === 'arrow');
      const end = relationship.points?.at(-1);
      assert.ok(end);
      const originX = bounds.x + bounds.width / 2 -
        (Math.min(...boxes.map(({ x }) => x)) + Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
      const originY = bounds.y + bounds.height / 2 -
        (Math.min(...boxes.map(({ y }) => y)) + Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
      const point = (fraction: number) => [originX + relationship.x + end[0] * fraction,
        originY + relationship.y + end[1] * fraction] as const;
      return { label: point(0.5), stroke: point(0.24), relationship };
    };
    const rename = async (point: readonly [number, number], before: string, after: string, color?: string) => {
      await page.mouse.dblclick(...point);
      assert.equal(await editor.inputValue(), before);
      if (color) assert.equal(await editor.evaluate((element) => getComputedStyle(element).color), color);
      await editor.fill(after);
      await page.keyboard.press('Escape');
      await editor.waitFor({ state: 'hidden' });
    };

    await open.setInputFiles(path);
    await tab.click();
    await download.waitFor();
    const before = await view(initial);
    await rename(before.label, 'places', 'places an order');
    await page.mouse.click(...before.stroke);
    await canvas.getByRole('group', { name: 'Stroke width', exact: true }).locator('[title="Extra bold"]').click();
    await canvas.getByRole('group', { name: 'Stroke style', exact: true }).locator('[title="Dotted"]').click();
    await canvas.getByTestId('color-top-pick-#e03131').click();

    const exported = await save();
    const styled = example(exported);
    assert.match(styled, /"Buyer account" \|\|\.\.o\{ ORDER : "places an order"\n\s*%% graph-transition-style /);
    assert.equal(styled.replace(/^\s*%% graph-transition-style .+\n/gm, ''), initial.replace(' : "places"', ' : "places an order"'));
    assert.equal(styled.match(/%% graph-transition-style/g)?.length, 1);
    assert.equal(exported, original.replace(initial, styled));
    await open.setInputFiles({ name: 'reopened-relationships.md', mimeType: 'text/markdown', buffer: Buffer.from(exported) });
    await page.getByRole('heading', { name: 'reopened-relationships.md', exact: true }).waitFor();
    await tab.click();
    await download.waitFor();
    const reopened = await view(styled);
    assert.deepEqual([reopened.relationship.strokeColor, reopened.relationship.strokeWidth, reopened.relationship.strokeStyle],
      ['#e03131', 4, 'dotted']);
    assert.deepEqual([reopened.relationship.startArrowhead, reopened.relationship.endArrowhead],
      [before.relationship.startArrowhead, before.relationship.endArrowhead]);
    await rename(reopened.label, 'places an order', 'submits an order', 'rgb(224, 49, 49)');
    assert.equal(example(await save()), styled.replace(' : "places an order"', ' : "submits an order"'));

    await reset.click();
    const resetDocument = await save();
    const unstyled = resetDiagramFormatting(initial, initial).replace(' : "places"', ' : "submits an order"');
    assert.equal(resetDocument, original.replace(initial, unstyled));
    const afterReset = await view(example(resetDocument));
    assert.equal(afterReset.relationship.strokeStyle, 'dashed');
    await page.mouse.dblclick(...afterReset.label);
    assert.equal(await editor.inputValue(), 'submits an order');
    assert.notEqual(await editor.evaluate((element) => getComputedStyle(element).color), 'rgb(224, 49, 49)');
  } finally {
    await browser.close();
  }
});

test('ER relationship creation, cardinality edits, and deletion round-trip through the canvas', { timeout: 45_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(7500);
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const path = examplePath('entity-relationship');
    const original = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const feature = 'Relationship creation and cardinality';
    const example = (value: string) => exampleNamed(openDocument(path, value), feature).source;
    const initial = example(original);
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const tab = page.getByRole('tab', { name: feature, exact: true });
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    const save = async () => {
      const [asset] = await Promise.all([page.waitForEvent('download'), download.click()]);
      return readFileSync(await asset.path(), 'utf8').replace(/\r\n/g, '\n');
    };
    const view = async (value: string) => {
      const bounds = await canvas.boundingBox();
      const elements = readMappedDiagram(value)!.elements;
      assert.ok(bounds);
      const boxes = elements.filter(({ type }) => type === 'rectangle');
      const x = bounds.x + (bounds.width - Math.min(...boxes.map(({ x }) => x)) -
        Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
      const y = bounds.y + (bounds.height - Math.min(...boxes.map(({ y }) => y)) -
        Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
      return { x, y, boxes, relation: elements.find((element) => element.type === 'arrow' &&
        element.start?.id === 'entity:BUYER' && element.end?.id === 'entity:ORDER') };
    };
    const selectRelation = async (value: string) => {
      const { x, y, relation } = await view(value);
      assert.ok(relation?.type === 'arrow');
      const [dx, dy] = relation.points!.at(-1)!;
      await page.mouse.click(x + relation.x + dx / 4, y + relation.y + dy / 4);
      return relation;
    };
    const openPicker = async (side: 'start' | 'end', option: string) => {
      const name = `arrowhead_${side}`;
      const picker = page.getByRole('dialog', { name, exact: true });
      await canvas.getByRole('button', { name, exact: true }).click();
      await picker.waitFor();
      const choice = picker.getByRole('button', { name: option, exact: true });
      if (!await choice.isVisible()) await picker.getByText('More options', { exact: true }).click();
      return { picker, choice };
    };
    const changeHead = async (value: string, side: 'start' | 'end', option: string) => {
      await selectRelation(value);
      const { picker, choice } = await openPicker(side, option);
      await choice.click();
      if (await picker.isVisible()) await page.keyboard.press('Escape');
      await picker.waitFor({ state: 'hidden' });
      return example(await save());
    };

    await open.setInputFiles(path);
    await tab.click();
    await download.waitFor();
    const { x, y, boxes } = await view(initial);
    const buyer = boxes.find(({ id }) => id === 'entity:BUYER')!;
    const order = boxes.find(({ id }) => id === 'entity:ORDER')!;
    await canvas.getByRole('radio', { name: 'Arrow', exact: true }).locator('..').click();
    await page.mouse.move(x + buyer.x + buyer.width! - 8, y + buyer.y + buyer.height! / 2);
    await page.mouse.down();
    await page.mouse.move(x + order.x + 8, y + order.y + order.height! / 2, { steps: 12 });
    await page.mouse.up();
    const created = example(await save());
    assert.match(created, /^BUYER \|\|--\|\| ORDER : "relates to"$/m);
    assert.equal(created.replace(/^BUYER .+\n/m, ''), initial);

    const optionalBuyer = await changeHead(created, 'start', 'Circle (outline)');
    assert.equal(optionalBuyer, created.replace('BUYER ||--||', 'BUYER |o--||'));
    const cardinalities = await changeHead(optionalBuyer, 'end', "Crow's foot (many)");
    assert.equal(cardinalities, optionalBuyer.replace('BUYER |o--||', 'BUYER |o--o{'));
    await selectRelation(cardinalities);
    await canvas.getByRole('group', { name: 'Stroke width', exact: true }).locator('[title="Extra bold"]').click();
    const exported = await save();
    const styled = example(exported);
    assert.match(styled, /BUYER \|o--o\{ ORDER : "relates to"\n%% graph-transition-style strokeWidth:4/);
    assert.equal(exported, original.replace(initial, styled));

    await open.setInputFiles({ name: 'er-cardinality.md', mimeType: 'text/markdown', buffer: Buffer.from(exported) });
    await page.getByRole('heading', { name: 'er-cardinality.md', exact: true }).waitFor();
    await tab.click();
    await download.waitFor();
    const reopened = await selectRelation(styled);
    assert.deepEqual([reopened.startArrowhead, reopened.endArrowhead, reopened.strokeWidth], ['circle_outline', 'crowfoot_many', 4]);
    assert.match((await (await openPicker('end', "Crow's foot (many)")).choice.getAttribute('class')) ?? '', /\bactive\b/);
    await page.keyboard.press('Escape');
    await selectRelation(styled);
    await page.keyboard.press('Delete');
    assert.equal(await save(), original, 'deleting the relationship removes its formatting and keeps both entities');
  } finally {
    await browser.close();
  }
});

async function exerciseGraphCreation(
  type: string, feature: string,
  exercise: (view: {
    page: import('playwright').Page;
    canvas: import('playwright').Locator;
    original: string;
    sample: (document: string) => string;
    save: () => Promise<string>;
    reopen: (document: string) => Promise<void>;
  }) => Promise<void>,
) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(7500);
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const file = examplePath(type);
    const original = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const sample = (document: string) => exampleNamed(openDocument(file, document), feature).source;
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const tab = page.getByRole('tab', { name: feature, exact: true });
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    const show = async () => {
      await tab.click();
      await canvas.waitFor();
      await download.waitFor();
    };
    const save = async () => {
      const [asset] = await Promise.all([page.waitForEvent('download'), download.click()]);
      return readFileSync(await asset.path(), 'utf8').replace(/\r\n/g, '\n');
    };
    const reopen = async (document: string) => {
      await open.setInputFiles({ name: 'reopened.md', mimeType: 'text/markdown', buffer: Buffer.from(document) });
      await page.getByRole('heading', { name: 'reopened.md', exact: true }).waitFor();
      await show();
    };
    await open.setInputFiles(file);
    await show();
    await exercise({ page, canvas, original, sample, save, reopen });
  } finally {
    await browser.close();
  }
}

async function positionedBoxes(canvas: import('playwright').Locator, source: string) {
  const bounds = await canvas.boundingBox();
  assert.ok(bounds);
  const boxes = readMappedDiagram(source)!.elements.filter(({ type }) => type === 'rectangle' || type === 'ellipse');
  const left = Math.min(...boxes.map(({ x }) => x));
  const top = Math.min(...boxes.map(({ y }) => y));
  const right = Math.max(...boxes.map(({ x, width }) => x + width!));
  const bottom = Math.max(...boxes.map(({ y, height }) => y + height!));
  return new Map(boxes.map((box) => [box.id, {
    ...box, x: bounds.x + (bounds.width - left - right) / 2 + box.x,
    y: bounds.y + (bounds.height - top - bottom) / 2 + box.y,
  }]));
}

async function drawOnGraph(page: import('playwright').Page, start: number[], end: number[]) {
  await page.mouse.move(start[0], start[1]);
  await page.mouse.down();
  await page.mouse.move(end[0], end[1], { steps: 12 });
  await page.mouse.up();
}

test('C4 boundary and relationship creation round-trip through the canvas', { timeout: 30_000 }, async () => {
  await exerciseGraphCreation('c4', 'Boundary and relationship creation', async ({ page, canvas, original, sample, save, reopen }) => {
    const initial = sample(original);
    const boxes = await positionedBoxes(canvas, initial);
    const checkout = boxes.get('c4:checkout')!;
    const payments = boxes.get('c4:payments')!;
    await canvas.getByRole('radio', { name: 'Arrow', exact: true }).locator('..').click();
    await drawOnGraph(page, [checkout.x + checkout.width! - 8, checkout.y + checkout.height! / 2],
      [payments.x + 26, payments.y + 26]);
    assert.match(sample(await save()), /^Rel\(checkout, payments, "Uses"\)$/m);

    await canvas.getByRole('radio', { name: 'Rectangle', exact: true }).locator('..').click();
    await canvas.getByRole('group', { name: 'Stroke style', exact: true }).locator('[title="Dashed"]').click();
    await drawOnGraph(page, [1000, 675], [1250, 790]);
    const exported = await save();
    const created = sample(exported);
    assert.match(created, /^    Boundary\(Boundary1, "Boundary1"\) \{\n    }$/m);
    assert.match(created, /^%% c4-layout Boundary1 /m);
    assert.equal(exported, original.replace(initial, created));
    await reopen(exported);
    const boundary = (await positionedBoxes(canvas, created)).get('c4:Boundary1')!;
    await page.mouse.click(boundary.x + boundary.width! / 2, boundary.y + boundary.height!);
    await page.keyboard.press('Delete');
    const remaining = sample(await save());
    assert.doesNotMatch(remaining, /Boundary1/);
    assert.match(remaining, /^Rel\(checkout, payments, "Uses"\)$/m);
  });
});

test('requirement creation, styling, and deletion round-trip through the canvas', { timeout: 30_000 }, async () => {
  await exerciseGraphCreation('requirement', 'Fields and reverse links', async ({ page, canvas, original, sample, save, reopen }) => {
    const initial = sample(original);
    await canvas.getByRole('radio', { name: 'Rectangle', exact: true }).locator('..').click();
    await drawOnGraph(page, [975, 665], [1205, 770]);
    const created = sample(await save());
    assert.match(created, /^requirement Requirement1 \{\s+id: Requirement1\s+text: "New requirement"\s+}$/m);
    assert.match(created, /^%% graph-layout requirement:Requirement1 /m);

    const selectRequirement = async (source: string) => {
      const box = (await positionedBoxes(canvas, source)).get('requirement:Requirement1')!;
      await page.mouse.click(box.x + box.width! / 2, box.y + box.height! - 8);
    };
    await selectRequirement(created);
    await canvas.getByTestId('color-top-pick-#e03131').click();
    const exported = await save();
    const styled = sample(exported);
    assert.match(styled, /^style Requirement1 stroke:#e03131,color:#e03131$/m);
    assert.equal(exported, original.replace(initial, styled));
    await reopen(exported);
    await selectRequirement(styled);
    assert.match((await canvas.getByTestId('color-top-pick-#e03131').getAttribute('class')) ?? '', /\bactive\b/);
    await page.keyboard.press('Delete');
    assert.equal(await save(), original, 'deletion removes the new requirement and its owned styling');
  });
});

test('C4 fields edit on canvas and survive source sync', { timeout: 20_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(4000);
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const file = examplePath('c4');
    const original = readFileSync(file, 'utf8');
    const source = exampleNamed(openDocument(file, original), 'System context').source;
    const mapping = readMappedDiagram(source)!;
    const label = mapping.elements.find((element) => element.id === 'c4:banking:label')!;
    const boxes = mapping.elements.filter((element) => element.type === 'rectangle' || element.type === 'ellipse');
    await page.getByLabel('Open Markdown or Mermaid file').setInputFiles(file);
    await page.getByRole('tab', { name: 'System context', exact: true }).click();
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const bounds = await canvas.boundingBox();
    assert.ok(bounds);
    const left = Math.min(...boxes.map((element) => element.x));
    const right = Math.max(...boxes.map((element) => element.x + element.width!));
    const top = Math.min(...boxes.map((element) => element.y));
    const bottom = Math.max(...boxes.map((element) => element.y + element.height!));
    const x = bounds.x + bounds.width / 2 - (left + right) / 2 + label.x + 40;
    const y = bounds.y + bounds.height / 2 - (top + bottom) / 2 + label.y + 10;
    await page.mouse.dblclick(x, y);
    await page.mouse.dblclick(x, y);
    const edit = canvas.locator('textarea:visible');
    await edit.fill('Online Banking');
    await page.keyboard.press('Escape');
    await edit.waitFor({ state: 'hidden' });
    const customer = mapping.elements.find(({ id }) => id === 'c4:customer:label')!;
    await page.mouse.click(bounds.x + bounds.width / 2 - (left + right) / 2 + customer.x,
      bounds.y + bounds.height / 2 - (top + bottom) / 2 + customer.y + 10);
    const align = canvas.getByRole('group', { name: 'Text align', exact: true });
    await align.locator('[title="Right"]').click();
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    const saved = await page.getByRole('textbox', { name: 'Document source' }).inputValue();
    assert.match(saved, /System\(banking, "Online Banking", "Allows customers to manage their accounts"\)/);
    assert.match(saved, /%% c4-text-align c4:customer:label right/);
  } finally {
    await browser.close();
  }
});

for (const scenario of ['color keeps styling panel open', 'shape and text styles survive download, reopen and reset'] as const) {
  test(`C4 ${scenario}`, { timeout: 25_000 }, async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      page.setDefaultTimeout(4000);
      await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
      const path = examplePath('c4');
      const feature = 'System context';
      const example = (value: string) => exampleNamed(openDocument(path, value), feature).source;
      const original = example(readFileSync(path, 'utf8'));
      const open = page.getByLabel('Open Markdown or Mermaid file');
      await open.setInputFiles(path);
      const tab = page.getByRole('tab', { name: feature, exact: true });
      const canvas = page.getByRole('tabpanel').locator('.excalidraw');
      const download = page.getByRole('button', { name: 'Download', exact: true });
      const sourceValue = async () => {
        await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
        return example(await page.getByRole('textbox', { name: 'Document source' }).inputValue());
      };
      const selectBank = async (source: string) => {
        await tab.click();
        await download.and(page.locator(':enabled')).waitFor();
        const bounds = await canvas.boundingBox();
        assert.ok(bounds);
        const boxes = readMappedDiagram(source)!.elements.filter((element) =>
          element.type === 'rectangle' || element.type === 'ellipse');
        const bank = boxes.find(({ id }) => id === 'c4:banking')!;
        const midX = (Math.min(...boxes.map(({ x }) => x)) + Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
        const midY = (Math.min(...boxes.map(({ y }) => y)) + Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
        await page.mouse.click(bounds.x + bounds.width / 2 - midX + bank.x + bank.width! / 2,
          bounds.y + bounds.height / 2 - midY + bank.y + bank.height! - 8);
      };
      await selectBank(original);
      const option = (group: string, title: string) =>
        canvas.getByRole('group', { name: group, exact: true }).locator(`[title="${title}"]`);

      if (scenario === 'color keeps styling panel open') {
        await canvas.getByTestId('color-top-pick-#ffc9c9').click();
        await option('Stroke width', 'Extra bold').waitFor();
        await canvas.getByTestId('color-top-pick-#e03131').click();
        await option('Stroke width', 'Extra bold').waitFor();
        const box = readMappedDiagram(await sourceValue())!.elements.find(({ id }) => id === 'c4:banking');
        assert.equal(box?.backgroundColor, '#ffc9c9');
        assert.equal(box?.strokeColor, '#e03131');
        return;
      }

      await option('Stroke width', 'Extra bold').click();
      await option('Stroke style', 'Dotted').click();
      await option('Sloppiness', 'Cartoonist').click();
      await option('Fill', 'Cross-hatch').click();
      await option('Edges', 'Round').click();
      await canvas.getByRole('group', { name: 'Font family', exact: true }).getByRole('button', { name: 'Normal', exact: true }).click();
      await option('Font size', 'Large').click();
      await option('Text align', 'Right').click();
      const opacity = canvas.getByRole('slider');
      await opacity.focus();
      await opacity.press('ArrowLeft');
      const pending = page.waitForEvent('download');
      await download.click();
      const exported = readFileSync((await (await pending).path())!, 'utf8');
      const persisted = example(exported);
      const elements = readMappedDiagram(persisted)!.elements;
      const box = elements.find(({ id }) => id === 'c4:banking')!;
      assert.deepEqual([box.opacity, box.fillStyle, box.strokeWidth, box.strokeStyle, box.roughness, box.roundness?.type],
        [90, 'cross-hatch', 4, 'dotted', 2, 3]);
      for (const id of ['c4:banking:label', 'c4:banking:description']) {
        const field = elements.find((element) => element.type === 'text' && element.id === id)!;
        assert.deepEqual([field.opacity, field.fontFamily, field.fontSize, field.textAlign], [90, 6, 28, 'right']);
      }
      await open.setInputFiles({ name: 'restyled-c4.md', mimeType: 'text/markdown', buffer: Buffer.from(exported) });
      await page.getByRole('heading', { name: 'restyled-c4.md' }).waitFor();
      await selectBank(persisted);
      assert.equal(await option('Font size', 'Large').locator('input').isChecked(), true);
      assert.equal(await option('Text align', 'Right').locator('input').isChecked(), true);
      await page.getByRole('button', { name: 'Reset styles' }).click();
      assert.equal(await sourceValue(), original);
    } finally {
      await browser.close();
    }
  });
}

test('requirement canvas rename rejects a duplicate and preserves references through download and reopen', { timeout: 30_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    page.setDefaultTimeout(5000);
    const file = examplePath('requirement');
    const original = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const feature = 'Fields and reverse links';
    const example = (document: string) => exampleNamed(openDocument(file, document), feature).source;
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const tab = page.getByRole('tab', { name: feature, exact: true });
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const edit = canvas.locator('textarea:visible');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    const openTitle = async (document: string, name: string, initialHeight?: number) => {
      const bounds = await canvas.boundingBox();
      assert.ok(bounds);
      const elements = readMappedDiagram(example(document))!.elements;
      const title = elements.find(({ id }) => id === `requirement:${name}:label`)!;
      const boxes = elements.filter(({ type }) => type === 'rectangle');
      const x = bounds.x + (bounds.width - Math.max(...boxes.map((box) => box.x + box.width!))) / 2 + title.x + 30;
      // The validation notice shrinks the canvas, but the viewport keeps its scroll position.
      const y = bounds.y + ((initialHeight ?? bounds.height) - Math.max(...boxes.map((box) => box.y + box.height!))) / 2 + title.y + 10;
      await page.mouse.dblclick(x, y);
      await page.mouse.dblclick(x, y);
      assert.equal(await edit.inputValue(), `functionalRequirement ${name}`);
      return bounds.height;
    };
    const rename = async (name: string) => {
      await edit.fill(name);
      await page.keyboard.press('Escape');
      await edit.waitFor({ state: 'hidden' });
    };

    await open.setInputFiles(file);
    await tab.click();
    await download.waitFor();
    const initialHeight = await openTitle(original, 'Retry');
    await rename('Checkout suite');
    await page.getByRole('alert').filter({ hasText: /Checkout suite.*already exists/ }).waitFor();
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    assert.equal(await page.getByRole('textbox', { name: 'Document source' }).inputValue(), original);
    await tab.click();
    await openTitle(original, 'Retry', initialHeight);
    await rename('RetryPayment');
    const pending = page.waitForEvent('download');
    await download.click();
    const saved = readFileSync((await (await pending).path())!, 'utf8');
    assert.equal(saved.replace(/\r\n/g, '\n'), original.replace(example(original), example(original)
      .replace('functionalRequirement Retry {', 'functionalRequirement RetryPayment {')
      .replace('Retry <- verifies', 'RetryPayment <- verifies')
      .replace('style Retry ', 'style RetryPayment ')));

    await open.setInputFiles({ name: 'renamed-requirement.md', mimeType: 'text/markdown', buffer: Buffer.from(saved) });
    await page.getByRole('heading', { name: 'renamed-requirement.md', exact: true }).waitFor();
    await tab.click();
    await download.waitFor();
    await openTitle(saved, 'RetryPayment');
  } finally {
    await browser.close();
  }
});

test('requirement field edits and repeated moves survive download, reopen and reset', { timeout: 25_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    page.setDefaultTimeout(3000);
    const file = examplePath('requirement');
    const original = readFileSync(file, 'utf8');
    const feature = 'Fields and reverse links';
    const featureTab = page.getByRole('tab', { name: feature, exact: true });
    const open = page.getByLabel('Open Markdown or Mermaid file');
    await open.setInputFiles(file);
    await featureTab.click();
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    await download.waitFor();
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const bounds = await canvas.boundingBox();
    assert.ok(bounds);
    const elements = readMappedDiagram(exampleNamed(openDocument(file, original), feature).source)!.elements;
    const boxes = elements.filter((element) => element.type === 'rectangle');
    const x = bounds.x + bounds.width / 2 - Math.max(...boxes.map((e) => e.x + e.width!)) / 2;
    const y = bounds.y + bounds.height / 2 - Math.max(...boxes.map((e) => e.y + e.height!)) / 2;
    const risk = elements.find((e) => e.type === 'text' && e.text === 'risk: medium')!;
    // The first double-click enters the grouped box; the second edits its field.
    await page.mouse.dblclick(x + risk.x + 30, y + risk.y + 10);
    await page.mouse.dblclick(x + risk.x + 30, y + risk.y + 10);
    const edit = canvas.locator('textarea:visible');
    await edit.fill('risk: high');
    await page.keyboard.press('Escape');
    await edit.waitFor({ state: 'hidden' });
    const [link] = elements.filter((e) => e.type === 'arrow');
    const [dx, dy] = link.points!.at(-1)!;
    await page.mouse.dblclick(x + link.x + dx / 2, y + link.y + dy / 2);
    await edit.fill('satisfies');
    await page.keyboard.press('Escape');
    await edit.waitFor({ state: 'hidden' });
    const retry = boxes.find((e) => e.id === 'requirement:Retry')!;
    let handleX = x + retry.x + retry.width! / 2;
    let handleY = y + retry.y;
    for (const [dx, dy] of [[20, 40], [25, 30]]) {
      await page.mouse.move(handleX, handleY);
      await page.mouse.down();
      handleX += dx;
      handleY += dy;
      await page.mouse.move(handleX, handleY, { steps: 10 });
      await page.mouse.up();
    }
    const pending = page.waitForEvent('download');
    await download.click();
    const saved = readFileSync((await (await pending).path())!, 'utf8');
    const { source } = exampleNamed(openDocument(file, saved), feature);
    assert.match(source, /%% graph-layout requirement:Retry 45 70/);
    assert.match(source, /risk: high/);
    assert.match(source, /Retry <- satisfies - "Checkout suite"/);
    await open.setInputFiles({ name: 'reopened.md', mimeType: 'text/markdown', buffer: Buffer.from(saved) });
    await page.getByRole('heading', { name: 'reopened.md', exact: true }).waitFor();
    await featureTab.click();
    await page.getByRole('button', { name: 'Reset styles' }).click();
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    assert.equal(await page.getByRole('textbox', { name: 'Document source' }).inputValue(),
      original.replace(/\r\n/g, '\n').replace('risk: medium', 'risk: high').replace('<- verifies -', '<- satisfies -'));
  } finally {
    await browser.close();
  }
});

test('dragging a requirement connector midpoint keeps the bend and enables download', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    page.setDefaultTimeout(3000);
    const file = examplePath('requirement');
    const document = openDocument(file, readFileSync(file, 'utf8'));
    const original = exampleNamed(document, 'Checkout relationships').source +
      '%% graph-layout requirement:checkout_service 604 -48\n%% graph-layout requirement:checkout_req -394 -98\n';
    const open = page.getByLabel('Open Markdown or Mermaid file');
    await open.setInputFiles({ name: 'checkout.mermaid', mimeType: 'text/plain', buffer: Buffer.from(original) });
    const download = page.getByRole('button', { name: 'Download', exact: true });
    await download.and(page.locator(':enabled')).waitFor();
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const bounds = await canvas.boundingBox();
    assert.ok(bounds);
    const elements = readMappedDiagram(original)!.elements;
    const [arrow] = elements.filter((e) => e.type === 'arrow');
    const [dx, dy] = arrow.points!.at(-1)!;
    const boxes = elements.filter((e) => e.type === 'rectangle');
    const centerX = (Math.min(...boxes.map((e) => e.x)) + Math.max(...boxes.map((e) => e.x + e.width!))) / 2;
    const centerY = (Math.min(...boxes.map((e) => e.y)) + Math.max(...boxes.map((e) => e.y + e.height!))) / 2;
    const x = bounds.x + bounds.width / 2 - centerX + arrow.x;
    const y = bounds.y + bounds.height / 2 - centerY + arrow.y;
    await page.mouse.click(x + dx / 4, y + dy / 4);
    await page.mouse.move(x + dx / 2, y + dy / 2);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2 + 60, y + dy / 2 - 30, { steps: 10 });
    await page.mouse.up();
    assert.deepEqual(await page.getByRole('alert').allTextContents(), []);
    assert.equal(await download.isEnabled(), true);
    const exported = page.waitForEvent('download');
    await download.click();
    const saved = readFileSync((await (await exported).path())!, 'utf8');
    const reopened = readMappedDiagram(saved)!.elements.find((e) => e.type === 'arrow')!;
    assert.equal(reopened.points?.length, 3, 'the downloaded relationship should retain the new waypoint');
    assert.ok(Math.abs(reopened.x + reopened.points[1][0] - (arrow.x + dx / 2 + 60)) < 3);
    assert.ok(Math.abs(reopened.y + reopened.points[1][1] - (arrow.y + dy / 2 - 30)) < 3);
    assert.deepEqual([reopened.start?.id, reopened.end?.id], [arrow.start?.id, arrow.end?.id]);
    await open.setInputFiles({ name: 'reopened.mermaid', mimeType: 'text/plain', buffer: Buffer.from(saved) });
    await page.getByRole('heading', { name: 'reopened.mermaid' }).waitFor();
    await download.and(page.locator(':enabled')).waitFor();
    // Click the reopened bend: its label follows the handle rather than the old straight line.
    const bendX = x + reopened.x - arrow.x + reopened.points[1][0];
    const bendY = y + reopened.y - arrow.y + reopened.points[1][1];
    await page.mouse.click((x + bendX) / 2, (y + bendY) / 2);
    await page.keyboard.press('Control+Enter');
    await page.mouse.move(bendX, bendY);
    await page.mouse.down();
    await page.mouse.move(bendX + 30, bendY + 10, { steps: 10 });
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    const twice = await page.getByRole('textbox', { name: 'Document source' }).inputValue();
    const moved = readMappedDiagram(twice)!.elements.find((e) => e.type === 'arrow')!;
    assert.equal(moved.points?.length, 3);
    assert.ok(Math.abs(moved.x + moved.points[1][0] - (reopened.x + reopened.points[1][0] + 30)) < 3, twice);
    assert.ok(Math.abs(moved.y + moved.points[1][1] - (reopened.y + reopened.points[1][1] + 10)) < 3);
  } finally {
    await browser.close();
  }
});

test('requirement arrow types survive switching, download and reopen without changing the relationship', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    page.setDefaultTimeout(3000);
    const file = examplePath('requirement');
    const document = openDocument(file, readFileSync(file, 'utf8'));
    let saved = exampleNamed(document, 'Connector bends').source;
    const native = saved.split('%% graph-route')[0];
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const download = page.getByRole('button', { name: 'Download', exact: true });
    const types = page.getByRole('group', { name: 'Arrow type' });
    for (const [index, kind] of ['Curved', 'Elbow', 'Sharp'].entries()) {
      const name = `reopened-${index}.mermaid`;
      await open.setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(saved) });
      await page.getByRole('heading', { name }).waitFor();
      await download.and(page.locator(':enabled')).waitFor();
      const bounds = await page.getByRole('tabpanel').locator('.excalidraw').boundingBox();
      assert.ok(bounds);
      const scene = readMappedDiagram(saved)!.elements;
      const boxes = scene.filter((e) => e.type === 'rectangle');
      const arrow = scene.find((e) => e.type === 'arrow')!;
      const x = bounds.x + (bounds.width - Math.max(...boxes.map((e) => e.x + e.width!))) / 2;
      const y = bounds.y + (bounds.height - Math.max(...boxes.map((e) => e.y + e.height!))) / 2;
      await page.mouse.click(x + arrow.x + arrow.points![1][0], y + arrow.y + arrow.points![1][1]);
      const previous = ['Sharp', 'Curved', 'Elbow'][index];
      assert.equal(await types.locator(`[title="${previous} arrow"] input`).isChecked(), true);
      const control = types.locator(`[title="${kind} arrow"]`);
      await control.click();
      assert.equal(await control.locator('input').isChecked(), true, `${kind} should remain selected`);
      const pending = page.waitForEvent('download');
      await download.click();
      saved = readFileSync((await (await pending).path())!, 'utf8');
      const reopened = readMappedDiagram(saved)!.elements.find((e) => e.type === 'arrow')!;
      assert.ok(saved.startsWith(native));
      assert.deepEqual([reopened.start?.id, reopened.end?.id], ['requirement:A', 'requirement:B']);
      if (kind === 'Curved') {
        assert.ok(reopened.roundness);
        assert.equal(reopened.points?.length, 3, 'curving a bent line must keep its waypoint');
      } else if (kind === 'Elbow') {
        const points = reopened.points!;
        assert.ok(points.length > 2);
        assert.ok(points.slice(1).every(([x,y], i) => points[i][0] === x || points[i][1] === y), 'elbows must be orthogonal');
      } else assert.equal(reopened.roundness, null);
    }
  } finally { await browser.close(); }
});
