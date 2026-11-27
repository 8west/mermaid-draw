import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { openDocument } from '../../packages/mermaid_draw_core/src/diagramDocument.ts';
import { readMappedDiagram } from '../../packages/mermaid_draw_core/src/mappedDiagram.ts';
import { exampleNamed, examplePath } from '../diagrams/examples.ts';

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
