import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium, type Page } from 'playwright';
import { openDocument } from '../../packages/mermaid_draw_core/src/diagramDocument.ts';
import { readMappedDiagram } from '../../packages/mermaid_draw_core/src/mappedDiagram.ts';
import { exampleNamed, examplePath } from '../diagrams/examples.ts';

type Point = [number, number];

async function openExample(page: Page, type: string, title: string) {
  const path = examplePath(type);
  const original = (await readFile(path, 'utf8')).replace(/\r\n/g, '\n');
  const source = (markdown: string) => exampleNamed(openDocument(path, markdown), title).source;
  const open = page.getByLabel('Open Markdown or Mermaid file');
  const tab = page.getByRole('tab', { name: title, exact: true });
  const canvas = page.getByRole('tabpanel').locator('.excalidraw');
  const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
  const editor = canvas.locator('textarea:visible');
  await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
  await open.setInputFiles(path);
  await tab.click();
  await download.waitFor();
  await page.evaluate(() => document.fonts.ready);
  return {
    original, source, canvas,
    async save() {
      assert.deepEqual(await page.getByRole('alert').allTextContents(), []);
      const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
      return (await readFile((await file.path())!, 'utf8')).replace(/\r\n/g, '\n');
    },
    async reopen(markdown: string) {
      await open.setInputFiles({ name: 'edited.md', mimeType: 'text/markdown', buffer: Buffer.from(markdown) });
      await page.getByRole('heading', { name: 'edited.md', exact: true }).waitFor();
      await tab.click();
      await download.waitFor();
    },
    async editLabel(point: Point, before: string, after?: string, grouped = false) {
      if (grouped) await page.mouse.dblclick(...point);
      await page.mouse.dblclick(...point);
      assert.equal(await editor.inputValue(), before);
      if (after) await editor.fill(after);
      await page.keyboard.press('Escape');
      await editor.waitFor({ state: 'hidden' });
    },
  };
}

async function drag(page: Page, from: Point, to: Point) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 12 });
  await page.mouse.up();
}

for (const [type, title, typeLabel, idPrefix, newId, target] of [
  ['class', 'Create and connect classes', 'Class', 'class:', 'Class1', 'Product'],
  ['block', 'Service grid', 'Block diagram', 'block:', 'Block1', 'store'],
] as const) {
  test(`draw a ${type} box and connector and reopen the saved Markdown`, { timeout: 45_000 }, async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.setDefaultTimeout(7500);
      const app = await openExample(page, type, title);
      const tab = page.getByRole('tab', { name: title, exact: true });
      const subtitle = tab.locator('.tab-type');
      assert.equal(await subtitle.textContent(), typeLabel);
      assert.equal(await tab.getAttribute('aria-describedby'), await subtitle.getAttribute('id'));
      const textStyle = (selector: string) => tab.locator(selector).evaluate((element) => ({
        y: element.getBoundingClientRect().top, size: parseFloat(getComputedStyle(element).fontSize),
      }));
      const [primary, secondary] = await Promise.all([textStyle('.tab-title'), textStyle('.tab-type')]);
      assert.ok(secondary.y > primary.y && secondary.size < primary.size);
      const tool = (name: string) => app.canvas.getByRole('radio', { name, exact: true }).locator('..').click();

      await tool('Rectangle');
      await drag(page, [1000, 650], [1130, 705]);
      const withBox = await app.save();
      const boxSource = app.source(withBox);
      assert.match(boxSource, new RegExp(`^\\s*(?:class )?${newId}$`, 'm'));
      await app.reopen(withBox);
      const bounds = await app.canvas.boundingBox();
      assert.ok(bounds);
      const boxes = readMappedDiagram(boxSource)!.elements.filter(({ type }) => type === 'rectangle');
      const originX = bounds.x + (bounds.width - Math.min(...boxes.map(({ x }) => x)) -
        Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
      const originY = bounds.y + (bounds.height - Math.min(...boxes.map(({ y }) => y)) -
        Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
      const point = (name: string, vertical: number): Point => {
        const box = boxes.find(({ id }) => id === idPrefix + name)!;
        return [originX + box.x + box.width! / 2, originY + box.y + box.height! * vertical];
      };
      const from = point(newId, 0.12);
      const to = point(target, 0.88);
      await tool('Arrow');
      await drag(page, from, to);
      const withConnection = await app.save();
      const connected = app.source(withConnection);
      assert.match(connected, new RegExp(`${newId} --> ${target}`));
      assert.equal(withConnection, app.original.replace(app.source(app.original), connected));
      await app.reopen(withConnection);

      if (type === 'class') {
        // Deleting just the new arrow keeps both boxes and the original composition.
        await page.mouse.click((from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
        await page.keyboard.press('Delete');
        assert.equal(await app.save(), withBox);
        await page.mouse.click(...point(newId, 0.55));
        await page.keyboard.press('Delete');
        assert.equal(await app.save(), app.original);
      } else {
        await app.editLabel(point(newId, 0.5), newId);
      }
    } finally {
      await browser.close();
    }
  });
}

test('quadrant points move and rename on the canvas and survive download and reopen', { timeout: 35_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(7500);
    const app = await openExample(page, 'quadrant', 'Impact and effort');
    const locate = (side: 'left' | 'right') => app.canvas.locator('canvas.static').evaluate((surface: HTMLCanvasElement, side) => {
      const bounds = surface.getBoundingClientRect();
      const { width, height } = surface;
      const data = surface.getContext('2d')!.getImageData(0, 0, width, height).data;
      const pixels: Point[] = [];
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 34 && data[i + 1] === 139 && data[i + 2] === 230) pixels.push([i / 4 % width, Math.floor(i / 4 / width)]);
      }
      if (!pixels.length) throw new Error('Quadrant dots must be rendered');
      const edgeX = (side === 'left' ? Math.min : Math.max)(...pixels.map(([x]) => x));
      const dot = pixels.filter(([x]) => Math.abs(x - edgeX) <= 11 * width / bounds.width);
      const average = (axis: 0 | 1) => dot.reduce((sum, pixel) => sum + pixel[axis], 0) / dot.length;
      const marker: Point = [bounds.x + average(0) * bounds.width / width, bounds.y + average(1) * bounds.height / height];
      return { marker, label: [marker[0] + 25, marker[1]] as Point };
    }, side);
    const original = app.source(app.original);
    const caching = await locate('left');
    await app.editLabel(caching.label, 'Caching', 'Cache API', true);
    await drag(page, caching.marker, [caching.marker[0] + 264, caching.marker[1] - 264]);
    const downloaded = await app.save();
    const saved = app.source(downloaded);
    assert.equal(saved, original.replace('Caching: [0.25, 0.25]', '"Cache API": [0.85, 0.85]'));
    assert.equal(downloaded, app.original.replace(original, saved));
    await app.reopen(downloaded);
    await app.editLabel((await locate('right')).label, 'Cache API', undefined, true);
  } finally {
    await browser.close();
  }
});

test('block label edits and sibling swaps keep the nested grid and connections after reopen', { timeout: 40_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(7500);
    const app = await openExample(page, 'block', 'Service grid');
    const locate = async (mermaid: string) => {
      const bounds = await app.canvas.boundingBox();
      assert.ok(bounds);
      const boxes = readMappedDiagram(mermaid)!.elements.filter(({ type }) => type === 'rectangle');
      const originX = bounds.x + (bounds.width - Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
      const originY = bounds.y + (bounds.height - Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
      return (id: string, horizontal = 0.5, vertical = 0.5): Point => {
        const { x, y, width, height } = boxes.find((box) => box.id === `block:${id}`)!;
        return [originX + x + width! * horizontal, originY + y + height! * vertical];
      };
    };
    const original = app.source(app.original);
    const point = await locate(original);
    await app.editLabel(point('api'), 'API', 'Public API');
    await drag(page, point('api', 0.2, 0.7), point('worker', 0.2, 0.7));
    const swapped = original.replace('api["API"] worker["Worker"]', 'worker["Worker"] api["Public API"]');
    assert.equal(app.source(await app.save()), swapped);
    const afterSwap = await locate(swapped);
    const handle = afterSwap('backend', 0.5, 0);
    const center = afterSwap('backend');
    const target = afterSwap('store');
    await drag(page, handle, [target[0] + handle[0] - center[0], target[1] + handle[1] - center[1]]);
    const exported = await app.save();
    const expected = swapped.replace(/(    block:backend:[\s\S]+?    end)\n(    store\["Database"\])/, '$2\n$1');
    assert.equal(exported, app.original.replace(original, expected));
    await app.reopen(exported);
    await app.editLabel((await locate(expected))('api'), 'Public API');
  } finally {
    await browser.close();
  }
});
