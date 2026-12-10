import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { openDocument, resetDiagramFormatting } from '../../packages/mermaid_draw_core/src/diagramDocument.ts';
import { readMappedDiagram } from '../../packages/mermaid_draw_core/src/mappedDiagram.ts';
import { exampleNamed, examplePath } from '../diagrams/examples.ts';

test('a rejected State drop restores the canvas and the next connected drag enters the nested composite', { timeout: 45_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    page.setDefaultTimeout(7500);
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const path = examplePath('state');
    const original = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const feature = 'Nested drop recovery';
    const example = (value: string) => exampleNamed(openDocument(path, value), feature).source;
    const initial = example(original);
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const tab = page.getByRole('tab', { name: feature, exact: true });
    const panel = page.getByRole('tabpanel');
    const canvas = panel.locator('.excalidraw');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    const error = panel.getByRole('alert');
    const save = async () => {
      const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
      return readFileSync(await file.path(), 'utf8').replace(/\r\n/g, '\n');
    };

    await open.setInputFiles(path);
    await tab.click();
    await download.waitFor();
    const boxes = readMappedDiagram(initial)!.elements.filter(({ type }) => type === 'rectangle');
    const a = boxes.find(({ id }) => id === 'state:/0/A')!;
    const b = boxes.find(({ id }) => id === 'state:/0/B')!;
    const target = boxes.find(({ id }) => id === 'state:state:/0/Workspace/0/Target')!;
    const [dx, dy] = [target.x + 65 - a.x, target.y + 90 - a.y];
    const initialBounds = await canvas.boundingBox();
    assert.ok(initialBounds);
    const originX = (initialBounds.width - Math.min(...boxes.map(({ x }) => x)) -
      Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
    const originY = (initialBounds.height - Math.min(...boxes.map(({ y }) => y)) -
      Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
    const project = async (x: number, y: number) => {
      const bounds = await canvas.boundingBox();
      assert.ok(bounds);
      // The rejection notice moves and resizes the canvas, but it does not recenter the scene.
      return [bounds.x + originX + x, bounds.y + originY + y] as const;
    };
    const drag = async (from: readonly [number, number]) => {
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(from[0] + dx, from[1] + dy, { steps: 12 });
      await page.mouse.up();
    };
    const fillAt = async (x: number, y: number, filled: boolean) => {
      const point = await project(x, y);
      const surface = await canvas.locator('canvas.static').elementHandle();
      assert.ok(surface);
      await page.waitForFunction(({ surface, point: [x, y], filled }) => {
        if (!(surface instanceof HTMLCanvasElement)) return false;
        const bounds = surface.getBoundingClientRect();
        const pixelX = Math.round((x - bounds.x) * surface.width / bounds.width);
        const pixelY = Math.round((y - bounds.y) * surface.height / bounds.height);
        const [red, green, blue, alpha] = surface.getContext('2d')!.getImageData(pixelX, pixelY, 1, 1).data;
        return (red === 165 && green === 216 && blue === 255 && alpha === 255) === filled;
      }, { surface, point, filled });
      await surface.dispose();
    };
    await fillAt(a.x + 20, a.y + 14, true);
    await drag(await project(a.x + a.width! / 2, a.y + a.height! / 2));
    await error.filter({ hasText: 'Move connected states together' }).waitFor();
    assert.equal(await page.locator('#document-source').inputValue(), original);
    await fillAt(a.x + 20, a.y + 14, true);
    await fillAt(a.x + dx + 20, a.y + dy + 14, false);

    // Select both endpoints on the restored canvas, then retry without changing tabs or reopening.
    const from = await project(a.x + a.width! / 2, a.y + a.height! / 2);
    const peer = await project(b.x + b.width! / 2, b.y + b.height! / 2);
    await page.mouse.click(...from);
    await page.keyboard.down('Shift');
    await page.mouse.click(...peer);
    await page.keyboard.up('Shift');
    await drag(from);
    await error.waitFor({ state: 'hidden' });
    const exported = await save();
    const saved = example(exported);
    assert.equal(exported, original.replace(initial, saved));
    const prefix = 'state:state:state:/0/Workspace/0/Target/0/';
    const edited = readMappedDiagram(saved)!.elements;
    assert.deepEqual(edited.filter(({ id }) => id === `${prefix}A` || id === `${prefix}B`).map(({ x, y }) => [x, y]),
      [[a.x + dx, a.y + dy], [b.x + dx, b.y + dy]]);
    const handoff = edited.find((element) => element.type === 'arrow' && element.label?.text === 'handoff');
    assert.deepEqual([handoff?.start?.id, handoff?.end?.id, handoff?.strokeColor], [`${prefix}A`, `${prefix}B`, '#1971c2']);
    await open.setInputFiles({ name: 'nested-drop.md', mimeType: 'text/markdown', buffer: Buffer.from(exported) });
    await page.getByRole('heading', { name: 'nested-drop.md', exact: true }).waitFor();
    await tab.click();
    assert.equal(await save(), exported);
    await page.getByRole('button', { name: 'Reset styles' }).click();
    const reset = example(await save());
    assert.equal(reset, resetDiagramFormatting(saved, initial));
    const resetElements = readMappedDiagram(reset)!.elements;
    assert.ok(['A', 'B'].every((name) => resetElements.some(({ id }) => id === `${prefix}${name}`)));
    const resetHandoff = resetElements.find((element) => element.type === 'arrow' && element.label?.text === 'handoff');
    assert.deepEqual([resetHandoff?.start?.id, resetHandoff?.end?.id], [`${prefix}A`, `${prefix}B`]);
  } finally {
    await browser.close();
  }
});

test('State note text creates an attached note that remains editable after download, reopen, and reset', { timeout: 45_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    page.setDefaultTimeout(7500);
    const path = examplePath('state');
    const { source } = exampleNamed(openDocument(path, readFileSync(path, 'utf8')), 'State notes');
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const editor = canvas.locator('textarea:visible');
    const load = async (name: string, value: string) => {
      await open.setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(value) });
      await page.getByRole('heading', { name, exact: true }).waitFor();
      await download.waitFor();
    };
    const save = async () => {
      const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
      return readFileSync((await file.path())!, 'utf8');
    };
    const offsetFor = async (value: string) => {
      const mapping = readMappedDiagram(value);
      const bounds = await canvas.boundingBox();
      assert.ok(mapping && bounds);
      const boxes = mapping.elements.filter(({ type }) => type === 'rectangle');
      return {
        elements: mapping.elements,
        x: bounds.x + bounds.width / 2 -
          (Math.min(...boxes.map(({ x }) => x)) + Math.max(...boxes.map(({ x, width }) => x + width!))) / 2,
        y: bounds.y + bounds.height / 2 -
          (Math.min(...boxes.map(({ y }) => y)) + Math.max(...boxes.map(({ y, height }) => y + height!))) / 2,
      };
    };
    const finishText = async (value: string) => {
      await editor.fill(value);
      await page.keyboard.press('Escape');
      await editor.waitFor({ state: 'hidden' });
    };

    const owner = 'state:state:/0/Panel/0/Waiting';
    await load('state-notes.mermaid', source);
    const original = await offsetFor(source);
    const waiting = original.elements.find(({ id }) => id === owner);
    assert.ok(waiting?.type === 'rectangle' && waiting.width);
    await canvas.getByRole('radio', { name: 'Text', exact: true }).locator('..').click();
    await page.keyboard.down('Alt');
    try {
      await page.mouse.click(original.x + waiting.x + waiting.width + 85, original.y + waiting.y + 30);
    } finally {
      await page.keyboard.up('Alt');
    }
    await finishText('Check readiness');
    const saved = await save();
    assert.match(saved, /Waiting\s+note right of Waiting : Check readiness\s+--\s+Processing/);
    assert.match(saved, /%% graph-layout state:state:\/0\/Panel\/0\/%40note-\d+ \d+ \d+/);

    await load('reopened-state-notes.mermaid', saved);
    const reopened = await offsetFor(saved);
    const attachment = reopened.elements.find((element) => element.type === 'arrow' &&
      element.id?.startsWith('note-connector:') && element.start?.id === owner);
    const note = reopened.elements.find(({ id }) => id === attachment?.end?.id);
    assert.ok(note?.type === 'rectangle' && note.width && note.height);
    await page.mouse.dblclick(reopened.x + note.x + note.width / 2, reopened.y + note.y + note.height / 2);
    assert.equal(await editor.inputValue(), 'Check readiness');
    await finishText('Check current status');
    await page.getByRole('button', { name: 'Reset styles' }).click();
    const reset = await save();
    assert.doesNotMatch(reset, /%% graph-layout/);
    assert.match(reset, /Waiting\s+note right of Waiting : Check current status\s+--\s+Processing/);
    assert.match(reset, /note right of Complete : Keep this note/);
    assert.match(reset, /Keep this unrelated comment/);
  } finally {
    await browser.close();
  }
});

test('State repeated reparenting, labels and strokes survive download, reopen and reset', { timeout: 30_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    page.setDefaultTimeout(4000);
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const path = examplePath('state');
    const original = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const feature = 'State reparenting';
    const example = (value: string) => exampleNamed(openDocument(path, value), feature).source;
    const initial = example(original);
    const open = page.getByLabel('Open Markdown or Mermaid file');
    await open.setInputFiles(path);
    const tab = page.getByRole('tab', { name: feature, exact: true });
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    await tab.click();
    await download.waitFor();
    const offsetFor = async (source: string) => {
      const bounds = await canvas.boundingBox();
      assert.ok(bounds);
      const boxes = readMappedDiagram(source)!.elements.filter((element) => element.type === 'rectangle' || element.type === 'ellipse');
      return {
        x: bounds.x + bounds.width / 2 -
          (Math.min(...boxes.map(({ x }) => x)) + Math.max(...boxes.map(({ x, width }) => x + width!))) / 2,
        y: bounds.y + bounds.height / 2 -
          (Math.min(...boxes.map(({ y }) => y)) + Math.max(...boxes.map(({ y, height }) => y + height!))) / 2,
      };
    };
    const sourceValue = async () => {
      await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
      const value = await page.getByRole('textbox', { name: 'Document source' }).inputValue();
      await tab.click();
      await download.waitFor();
      return value;
    };
    let offset = await offsetFor(initial);
    const drag = async (source: string, dx: number, dy: number) => {
      const queue = readMappedDiagram(source)!.elements.find(({ id }) => id?.endsWith('/Queued'))!;
      const x = offset.x + queue.x + queue.width! / 2;
      const y = offset.y + queue.y;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 12 });
      await page.mouse.up();
      await download.waitFor();
    };
    await drag(initial, -430, 0);
    let source = example(await sourceValue());
    assert.ok(readMappedDiagram(source)!.elements.some(({ id }) => id === 'state:state:/0/Workspace/0/Queued'), source);
    await page.mouse.dblclick(offset.x + 340, offset.y + 104);
    const edit = canvas.locator('textarea:visible');
    await edit.fill('Queued jobs');
    await page.keyboard.press('Escape');
    await edit.waitFor({ state: 'hidden' });
    await page.mouse.click(offset.x + 369, offset.y + 80);
    await canvas.getByTestId('color-top-pick-#ffc9c9').click();
    await canvas.getByTestId('color-top-pick-#e03131').click();
    source = example(await sourceValue());
    const queue = readMappedDiagram(source)!.elements.find(({ id }) => id?.endsWith('/Queued'))!;
    assert.equal(queue.backgroundColor, '#ffc9c9');
    assert.equal(queue.strokeColor, '#e03131');
    const loop = readMappedDiagram(source)!.elements.find((element) => element.type === 'arrow' && element.label?.text === 'retry')!;
    const [bendX] = loop.points![1];
    await page.mouse.click(offset.x + loop.x + bendX, offset.y + queue.y + queue.height! / 2);
    await canvas.getByRole('group', { name: 'Stroke width', exact: true }).locator('[title="Extra bold"]').click();
    await canvas.getByRole('group', { name: 'Stroke style', exact: true }).locator('[title="Dashed"]').click();
    source = example(await sourceValue());
    await drag(source, 0, 220);
    source = example(await sourceValue());
    assert.ok(readMappedDiagram(source)!.elements.some(({ id }) => id === 'state:state:/0/Workspace/1/Queued'), source);
    let currentMapping = readMappedDiagram(source)!;
    let currentQueue = currentMapping.elements.find(({ id }) => id.endsWith('/Queued'))!;
    let workspace = currentMapping.elements.find(({ id }) => id === 'state:/0/Workspace')!;
    offset = await offsetFor(source);
    const partialX = workspace.x + workspace.width! - currentQueue.width! / 2;
    await drag(source, partialX - currentQueue.x, 0);
    source = example(await sourceValue());
    assert.ok(readMappedDiagram(source)!.elements.some(({ id }) => id === 'state:state:/0/Workspace/1/Queued'), source);
    currentMapping = readMappedDiagram(source)!;
    currentQueue = currentMapping.elements.find(({ id }) => id.endsWith('/Queued'))!;
    offset = await offsetFor(source);
    await drag(source, 300 - currentQueue.x, 0);
    source = example(await sourceValue());
    assert.ok(readMappedDiagram(source)!.elements.some(({ id }) => id === 'state:state:/0/Workspace/1/Queued'), source);
    const pending = page.waitForEvent('download');
    await download.click();
    const exported = readFileSync((await (await pending).path())!, 'utf8');
    const persisted = example(exported);
    assert.match(persisted, /state "Queued jobs" as Queued/);
    const arrows = readMappedDiagram(persisted)!.elements.filter((element) => element.type === 'arrow');
    const retry = arrows.find((element) => element.label?.text === 'retry')!;
    assert.deepEqual([retry.strokeWidth, retry.strokeStyle], [4, 'dashed']);
    const prefix = 'state:state:/0/Workspace/1/';
    assert.ok(arrows.some((arrow) => arrow.start?.id === `${prefix}start:marker` && arrow.end?.id === `${prefix}Queued`));
    assert.ok(arrows.some((arrow) => arrow.start?.id === `${prefix}Queued` && arrow.end?.id === `${prefix}end:marker`));
    assert.ok(arrows.some((arrow) => arrow.id?.startsWith('note-connector:') && arrow.start?.id === `${prefix}Queued`));
    for (const diagram of openDocument(path, original).diagrams.filter(({ source }) => source !== initial)) {
      assert.equal(exampleNamed(openDocument(path, exported), diagram.title).source, diagram.source);
    }
    await open.setInputFiles({ name: 'reopened-state.md', mimeType: 'text/markdown', buffer: Buffer.from(exported) });
    await page.getByRole('heading', { name: 'reopened-state.md', exact: true }).waitFor();
    await tab.click();
    await download.waitFor();
    offset = await offsetFor(persisted);
    await drag(persisted, 20, 10);
    source = example(await sourceValue());
    const moved = readMappedDiagram(source)!.elements.find(({ id }) => id === `${prefix}Queued`)!;
    assert.deepEqual([moved.x, moved.y, moved.backgroundColor, moved.strokeColor], [320, 310, '#ffc9c9', '#e03131']);
    await page.getByRole('button', { name: 'Reset styles' }).click();
    const reset = example(await sourceValue());
    assert.doesNotMatch(reset, /%% graph-/);
    assert.match(reset, /state "Queued jobs" as Queued/);
    const resetArrows = readMappedDiagram(reset)!.elements.filter((element) => element.type === 'arrow');
    assert.ok(resetArrows.some((arrow) => arrow.start?.id === `${prefix}Queued` && arrow.end?.id === `${prefix}Queued`));
    assert.match(reset, /%% Keep this unrelated comment\./);
  } finally {
    await browser.close();
  }
});

test('State canvas creates a composite and chooses the drawn side of a new concurrent separator', { timeout: 25_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    page.setDefaultTimeout(4000);
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const path = examplePath('state');
    const source = exampleNamed(openDocument(path, readFileSync(path, 'utf8')), 'State aliases').source;
    await page.getByLabel('Open Markdown or Mermaid file').setInputFiles({
      name: 'create-state.mermaid', mimeType: 'text/plain', buffer: Buffer.from(source),
    });
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    await download.waitFor();
    const draw = async (x: number, y: number, right: number, bottom: number) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(right, bottom, { steps: 10 });
      await page.mouse.up();
      await download.waitFor();
    };
    const tool = (name: string) => page.getByRole('radio', { name, exact: true }).locator('..').click();
    const stroke = (title: string) => canvas.getByRole('group', { name: 'Stroke style', exact: true }).locator(`[title="${title}"]`).click();
    await tool('Rectangle');
    await stroke('Dashed');
    await draw(950, 450, 1450, 900);
    await page.mouse.click(950, 750);
    await draw(1454, 904, 1494, 924);
    await tool('Rectangle');
    await stroke('Solid');
    await draw(1000, 530, 1125, 578);
    await tool('Line');
    await stroke('Dashed');
    await draw(1200, 510, 1200, 850);
    await tool('Rectangle');
    await stroke('Solid');
    await draw(1250, 530, 1375, 578);
    const pending = page.waitForEvent('download');
    await download.click();
    const exported = readFileSync((await (await pending).path())!, 'utf8');
    assert.match(exported, /state Composite1 \{\n\s+State1\n\s+--\n\s+State2\n\s*\}/);
    const mapping = readMappedDiagram(exported)!;
    const composite = mapping.elements.find(({ id }) => id === 'state:/0/Composite1')!;
    assert.deepEqual([composite.width, composite.height], [540, 470]);
    assert.ok(mapping.elements.some(({ id }) => id === 'state:state:/0/Composite1/0/State1'));
    assert.ok(mapping.elements.some(({ id }) => id === 'state:state:/0/Composite1/1/State2'));
    await page.getByLabel('Open Markdown or Mermaid file').setInputFiles({
      name: 'reopened-creation.mermaid', mimeType: 'text/plain', buffer: Buffer.from(exported),
    });
    await page.getByRole('heading', { name: 'reopened-creation.mermaid', exact: true }).waitFor();
    await download.waitFor();
    await page.getByRole('button', { name: 'Reset styles' }).click();
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    const reset = await page.getByRole('textbox', { name: 'Document source' }).inputValue();
    assert.match(reset, /state Composite1 \{\n\s+State1\n\s+--\n\s+State2\n\s*\}/);
    assert.doesNotMatch(reset, /%% graph-/);
  } finally {
    await browser.close();
  }
});

test('empty concurrent regions stay editable after reset and download/reopen', { timeout: 30_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
    page.setDefaultTimeout(4000);
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const sourceTab = page.getByRole('tab', { name: 'SOURCE', exact: true });
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    for (const direction of ['LR', 'TB'] as const) {
      const source = `stateDiagram-v2\n    state Outer {\n        direction ${direction}\n        --\n        --\n        Populated\n        --\n        --\n    }\n` +
        '%% graph-layout state:/0/Outer:region:0 10 900\n%% graph-layout state:/0/Outer:region:1 10 700\n' +
        '%% graph-layout state:/0/Outer:region:2 10 500\n%% graph-layout state:/0/Outer:region:3 10 300\n' +
        '%% graph-size state:/0/Outer 300 1000\n';
      await open.setInputFiles({ name: `empty-${direction}.mermaid`, mimeType: 'text/plain', buffer: Buffer.from(source) });
      await page.getByRole('tab', { name: 'Diagram 1', exact: true }).click();
      const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
      await download.waitFor();
      await page.getByRole('button', { name: 'Reset styles' }).click();
      await sourceTab.click();
      const reset = await page.getByRole('textbox', { name: 'Document source' }).inputValue();
      assert.doesNotMatch(reset, /%% graph-/);
      await page.getByRole('tab', { name: 'Diagram 1', exact: true }).click();
      const mapping = readMappedDiagram(reset)!;
      const state = mapping.elements.find(({ id }) => id === 'state:state:/0/Outer/2/Populated')!;
      const boxes = mapping.elements.filter(({ type }) => type === 'rectangle' || type === 'ellipse');
      const bounds = await canvas.boundingBox();
      assert.ok(bounds);
      const offsetX = bounds.x + bounds.width / 2 -
        (Math.min(...boxes.map(({ x }) => x)) + Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
      const offsetY = bounds.y + bounds.height / 2 -
        (Math.min(...boxes.map(({ y }) => y)) + Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
      const x = offsetX + state.x + state.width! / 2;
      const y = offsetY + state.y + state.height! / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + (direction === 'LR' ? 10 : 0), y + (direction === 'TB' ? 10 : 0), { steps: 4 });
      await page.mouse.up();
      await download.waitFor();
      await sourceTab.click();
      const edited = await page.getByRole('textbox', { name: 'Document source' }).inputValue();
      assert.match(edited, /%% graph-layout state:state:\/0\/Outer\/2\/Populated/);
      assert.doesNotMatch(edited, /canvas-error|The edit was not written/);
      const pending = page.waitForEvent('download');
      await download.click();
      const exported = readFileSync((await (await pending).path())!, 'utf8');
      await open.setInputFiles({ name: `reopened-${direction}.mermaid`, mimeType: 'text/plain', buffer: Buffer.from(exported) });
      await page.getByRole('tab', { name: 'Diagram 1', exact: true }).click();
      await download.waitFor();
      const reopened = readMappedDiagram(exported)!;
      const reopenedState = reopened.elements.find(({ id }) => id === 'state:state:/0/Outer/2/Populated')!;
      const reopenedBoxes = reopened.elements.filter(({ type }) => type === 'rectangle' || type === 'ellipse');
      const reopenedBounds = await canvas.boundingBox();
      assert.ok(reopenedBounds);
      const reopenedX = reopenedBounds.x + reopenedBounds.width / 2 -
        (Math.min(...reopenedBoxes.map(({ x }) => x)) + Math.max(...reopenedBoxes.map(({ x, width }) => x + width!))) / 2;
      const reopenedY = reopenedBounds.y + reopenedBounds.height / 2 -
        (Math.min(...reopenedBoxes.map(({ y }) => y)) + Math.max(...reopenedBoxes.map(({ y, height }) => y + height!))) / 2;
      const reopenedCenterX = reopenedX + reopenedState.x + reopenedState.width! / 2;
      const reopenedCenterY = reopenedY + reopenedState.y + reopenedState.height! / 2;
      await page.mouse.move(reopenedCenterX, reopenedCenterY);
      await page.mouse.down();
      await page.mouse.move(reopenedCenterX + 10, reopenedCenterY + (direction === 'TB' ? 10 : 0), { steps: 4 });
      await page.mouse.up();
      await download.waitFor();
      await sourceTab.click();
      const editedAfterReopen = await page.getByRole('textbox', { name: 'Document source' }).inputValue();
      assert.match(editedAfterReopen, /%% graph-layout state:state:\/0\/Outer\/2\/Populated/);
      assert.doesNotMatch(editedAfterReopen, /canvas-error|The edit was not written/);
      const scene = reopened.elements.map((element) => ({ ...element, id: element.id! }));
      const movedAgain = reopened.update(scene, scene.map((element) => element.id === 'state:state:/0/Outer/2/Populated'
        ? { ...element, backgroundColor: '#ffc9c9' } : element));
      assert.match(movedAgain, /graph-style state:state:\/0\/Outer\/2\/Populated fill:#ffc9c9/);
    }
  } finally {
    await browser.close();
  }
});

test('bent State routes follow self and connected selections during reparent and reopen', { timeout: 25_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    page.setDefaultTimeout(4000);
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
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
    const open = page.getByLabel('Open Markdown or Mermaid file');
    await open.setInputFiles({ name: 'bent-state.mermaid', mimeType: 'text/plain', buffer: Buffer.from(source) });
    const tab = page.getByRole('tab', { name: 'Diagram 1', exact: true });
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    await tab.click();
    await download.waitFor();
    const mapping = readMappedDiagram(source)!;
    const elements = mapping.elements;
    const bounds = await canvas.boundingBox();
    assert.ok(bounds);
    const boxes = elements.filter(({ type }) => type === 'rectangle' || type === 'ellipse');
    const offsetX = bounds.x + bounds.width / 2 -
      (Math.min(...boxes.map(({ x }) => x)) + Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
    const offsetY = bounds.y + bounds.height / 2 -
      (Math.min(...boxes.map(({ y }) => y)) + Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
    const a = elements.find(({ id }) => id === 'state:/0/A')!;
    const b = elements.find(({ id }) => id === 'state:/0/B')!;
    await page.keyboard.down('Shift');
    await page.mouse.click(offsetX + a.x + a.width! / 2, offsetY + a.y + a.height! / 2);
    await page.mouse.click(offsetX + b.x + b.width! / 2, offsetY + b.y + b.height! / 2);
    await page.keyboard.up('Shift');
    const x = offsetX + a.x + a.width! / 2;
    const y = offsetY + a.y + a.height! / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 600, y, { steps: 12 });
    await page.mouse.up();
    await download.waitFor();
    const pending = page.waitForEvent('download');
    await download.click();
    const exported = readFileSync((await (await pending).path())!, 'utf8');
    assert.match(exported, /%% graph-route \[\[225,120\],\[250,120\]\]/);
    assert.match(exported, /%% graph-route \[\[225,220\],\[250,220\]\]/);
    const reopened = readMappedDiagram(exported)!;
    for (const arrow of reopened.elements.filter((element) => element.type === 'arrow')) {
      assert.equal(arrow.points!.slice(1, -1).length, 2);
      assert.equal(arrow.points![1][0] + arrow.x, 225);
      assert.equal(arrow.points![1][1] + arrow.y, arrow.label?.text === 'loop' ? 120 : 220);
      assert.ok(arrow.start?.id.includes('/Parent/0/'));
      assert.ok(arrow.end?.id.includes('/Parent/0/'));
    }
  } finally {
    await browser.close();
  }
});
