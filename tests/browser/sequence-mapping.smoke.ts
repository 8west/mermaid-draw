import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { openDocument } from '../../packages/mermaid_draw_core/src/diagramDocument.ts';
import { readMappedDiagram } from '../../packages/mermaid_draw_core/src/mappedDiagram.ts';
import { exampleNamed, examplePath } from '../diagrams/examples.ts';

const feature = 'Message order and notes';

test('sequence participant box and critical option labels save without changing lifetimes or numbering', { timeout: 35_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1550 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const path = examplePath('sequence');
    const title = 'Critical work and participant lifetimes';
    const source = exampleNamed(openDocument(path, await readFile(path, 'utf8')), title).source;
    const open = page.getByLabel('Open Markdown or Mermaid file');
    await open.setInputFiles({ name: 'critical.mermaid', mimeType: 'text/plain', buffer: Buffer.from(source) });
    await page.getByRole('heading', { name: 'critical.mermaid', exact: true }).waitFor();
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    await download.waitFor();
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const bounds = await canvas.boundingBox();
    const { elements } = readMappedDiagram(source)!;
    const boxes = elements.filter(({ type }) => type === 'rectangle');
    assert.ok(bounds);
    const x = bounds.x + (bounds.width - Math.min(...boxes.map(({ x }) => x)) -
      Math.max(...boxes.map(({ x, width }) => x + width!))) / 2;
    const y = bounds.y + (bounds.height - Math.min(...boxes.map(({ y }) => y)) -
      Math.max(...boxes.map(({ y, height }) => y + height!))) / 2;
    const editor = canvas.locator('textarea:visible');
    for (const [before, after] of [['Clients', 'Web clients'], ['Recover', 'Retry']]) {
      const label = elements.find((element) => element.type === 'text' && element.text === before)!;
      await page.mouse.dblclick(x + label.x + 12, y + label.y + 8);
      assert.equal(await editor.inputValue({ timeout: 4000 }), before);
      await editor.fill(after);
      await page.keyboard.press('Escape');
      await editor.waitFor({ state: 'hidden' });
    }
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
    assert.equal(await readFile(await file.path(), 'utf8'), source.replace('Aqua Clients', 'Aqua Web clients').replace('option Recover', 'option Retry'));
  } finally {
    await browser.close();
  }
});

test('sequence labels open on double-click and edits and reordering reach Mermaid', { timeout: 20_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    await page.getByLabel('Open Markdown or Mermaid file').setInputFiles(examplePath('sequence'));
    await page.getByRole('tab', { name: feature, exact: true }).click();
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    await canvas.waitFor();
    await page.locator('button:not(:disabled)').and(page.getByRole('button', { name: 'Download', exact: true })).waitFor();
    const edit = canvas.locator('textarea:visible');
    for (const [x, y, before, after] of [
      [530, 365, 'Customer', 'Buyer'], [640, 441, 'Place order', 'Submit order'], [640, 531, 'Checkout', 'Payment'],
    ] as const) {
      await page.mouse.dblclick(x, y);
      await edit.waitFor({ timeout: 2000 });
      assert.equal(await edit.inputValue(), before);
      await edit.fill(after);
      await page.keyboard.press('Escape');
      await edit.waitFor({ state: 'hidden' });
    }
    await page.mouse.move(640, 581);
    await page.mouse.down();
    await page.mouse.move(640, 396, { steps: 10 });
    await page.mouse.up();
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    assert.match((await page.getByRole('textbox', { name: 'Document source' }).inputValue()).replace(/^\s*%% sequence-layout.*$/gm, ''),
      /actor C as Buyer\s+participant S as Shop\s+S-->>C: Order confirmed\s+C->>S: Submit order\s+Note over C,S: Payment/);
  } finally {
    await browser.close();
  }
});

test('sequence position and color survive reopening and can be reset', { timeout: 20_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const open = page.getByLabel('Open Markdown or Mermaid file');
    await open.setInputFiles(examplePath('sequence'));
    const featureTab = page.getByRole('tab', { name: feature, exact: true });
    await featureTab.click();
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    await canvas.waitFor();
    await page.locator('button:not(:disabled)').and(page.getByRole('button', { name: 'Download', exact: true })).waitFor();
    const edit = canvas.locator('textarea:visible');
    await page.mouse.dblclick(530, 365);
    await edit.waitFor({ timeout: 2500 });
    assert.equal(await edit.inputValue(), 'Customer');
    await page.keyboard.press('Escape');
    await edit.waitFor({ state: 'hidden' });
    await page.mouse.click(465, 305);
    await page.mouse.move(530, 365);
    await page.mouse.down();
    await page.mouse.move(565, 390, { steps: 10 });
    await page.mouse.up();
    const reset = page.getByRole('button', { name: 'Reset styles' });
    await page.locator('button:not(:disabled)').and(reset).waitFor({ timeout: 2500 });
    const source = page.getByRole('textbox', { name: 'Document source' });
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    assert.match(await source.inputValue(), /%% sequence-layout participant C 67 25/);
    await featureTab.click();
    await page.mouse.click(565, 390);
    await page.getByTestId('color-top-pick-#ffc9c9').click({ timeout: 2000 });
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    const saved = await source.inputValue();
    assert.match(saved, /%% sequence-style participant C fill:#ffc9c9/);
    await open.setInputFiles({ name: 'saved.md', mimeType: 'text/markdown', buffer: Buffer.from(saved) });
    await page.getByRole('heading', { name: 'saved.md', exact: true }).waitFor();
    await featureTab.click();
    await page.locator('button:not(:disabled)').and(reset).waitFor({ timeout: 2500 });
    const fillRendered = await canvas.locator('canvas.static').evaluate((surface: HTMLCanvasElement) => {
      const bounds = surface.getBoundingClientRect();
      const x = Math.round((520 - bounds.left) * surface.width / bounds.width);
      const y = Math.round((380 - bounds.top) * surface.height / bounds.height);
      const rgba = surface.getContext('2d')!.getImageData(x, y, 20, 20).data;
      return rgba.some((red, i) => i % 4 === 0 && red === 255 &&
        rgba[i + 1] === 201 && rgba[i + 2] === 201 && rgba[i + 3] === 255);
    });
    assert.ok(fillRendered, 'the reopened participant should render the saved fill');
    await page.mouse.dblclick(565, 390);
    await edit.waitFor({ timeout: 2000 });
    assert.equal(await edit.inputValue(), 'Customer');
    await page.keyboard.press('Escape');
    await reset.click({ timeout: 2000 });
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    assert.doesNotMatch(await source.inputValue(), /%% sequence-(?:layout|style)/);
    assert.match(await source.inputValue(), /actor C as Customer/);
  } finally {
    await browser.close();
  }
});

test('sequence activations stay editable and survive a message label edit', { timeout: 20_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    await page.getByLabel('Open Markdown or Mermaid file').setInputFiles(examplePath('sequence'));
    await page.getByRole('tab', { name: 'Activations', exact: true }).click();
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    await canvas.waitFor();
    await page.locator('button:not(:disabled)').and(page.getByRole('button', { name: 'Download', exact: true })).waitFor();
    const edit = canvas.locator('textarea:visible');
    await page.mouse.dblclick(640, 476);
    await edit.waitFor({ timeout: 2000 });
    assert.equal(await edit.inputValue(), 'Token');
    await edit.fill('Access token');
    await page.keyboard.press('Escape');
    await edit.waitFor({ state: 'hidden' });
    await page.getByRole('tab', { name: 'SOURCE', exact: true }).click();
    const source = await page.getByRole('textbox', { name: 'Document source' }).inputValue();
    assert.match(source, /C->>S: Login\s+activate S\s+S-->>C: Access token\s+deactivate S\s+C->>\+S: Fetch\s+S-->>-C: Data/);
  } finally {
    await browser.close();
  }
});

test('sequence fragment conditions and branch membership survive canvas edits, download, and reopen', { timeout: 40_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1440 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const fixture = examplePath('sequence');
    const example = exampleNamed(openDocument(fixture, await readFile(fixture, 'utf8')), 'Nested loop and alternatives');
    const mapping = readMappedDiagram(example.source);
    assert.ok(mapping);
    const open = page.getByLabel('Open Markdown or Mermaid file');
    const load = async (name: string, source: string) => {
      await open.setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(source) });
      await page.getByRole('heading', { name, exact: true }).waitFor();
    };
    await load('fragments.mermaid', example.source);
    const downloadButton = page.getByRole('button', { name: 'Download', exact: true });
    await page.locator('button:not(:disabled)').and(downloadButton).waitFor();
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const bounds = await canvas.boundingBox();
    const [frame] = mapping.elements.filter((element) => element.type === 'rectangle' && element.id?.startsWith('fragment:'))
      .sort((a, b) => a.y - b.y);
    const lifeline = mapping.elements.find(({ id }) => id === 'participant:C:lifeline');
    assert.ok(bounds && frame?.type === 'rectangle' && frame.width && lifeline?.type === 'line' && lifeline.height);
    const originX = bounds.x + bounds.width / 2 - (frame.x + frame.width / 2);
    const originY = bounds.y + bounds.height / 2 - ((lifeline.y + lifeline.height) / 2);
    const condition = mapping.elements.find((element) => element.type === 'text' && element.text === 'Try again');
    assert.ok(condition);
    const edit = canvas.locator('textarea:visible');
    const conditionPoint = [originX + condition.x + 8, originY + condition.y + 8] as const;
    await page.mouse.dblclick(...conditionPoint);
    await edit.waitFor({ timeout: 4000 });
    assert.equal(await edit.inputValue(), 'Try again');
    await edit.fill('Service is busy');
    await page.keyboard.press('Escape');
    await edit.waitFor({ state: 'hidden' });

    const arrow = (label: string) => mapping.elements.find((element) => element.type === 'arrow' && element.label?.text === label);
    const drag = async (label: string, y: number) => {
      const message = arrow(label);
      assert.ok(message?.type === 'arrow');
      const x = originX + message.x + (message.points?.at(-1)?.[0] ?? 0) / 2;
      await page.mouse.move(x, originY + message.y);
      await page.mouse.down();
      await page.mouse.move(x, originY + y, { steps: 10 });
      await page.mouse.up();
    };
    await drag('Acknowledge', arrow('Send request')!.y - 18);
    await drag('Retry later', arrow('Get result')!.y);

    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
    const saved = await readFile(await download.path(), 'utf8');
    assert.match(saved, /loop Retry request\s+S-->>C: Acknowledge[\s\S]+C->>S: Send request\s+%% sequence-layout row/);
    assert.match(saved, /alt Service is ready\s+C->>S: Get result[\s\S]+else Service is busy\s+S-->>C: Retry later[\s\S]+else Give up/);
    await load('reopened-fragments.mermaid', saved);
    await page.locator('button:not(:disabled)').and(downloadButton).waitFor();
    await page.mouse.dblclick(...conditionPoint);
    await edit.waitFor({ timeout: 4000 });
    assert.equal(await edit.inputValue(), 'Service is busy');
  } finally {
    await browser.close();
  }
});

test('optional and parallel branch labels can be edited without crossing a divider', { timeout: 35_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    await page.goto(process.env.MERMAID_DRAW_TEST_URL ?? new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url).href);
    const path = examplePath('sequence');
    const name = 'Optional and parallel work';
    const snapshot = (value: string) => exampleNamed(openDocument(path, value), name).source;
    const source = snapshot(await readFile(path, 'utf8'));
    await page.getByLabel('Open Markdown or Mermaid file').setInputFiles(path);
    await page.getByRole('tab', { name, exact: true }).click();
    const download = page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'));
    await download.waitFor();
    const canvas = page.getByRole('tabpanel').locator('.excalidraw');
    const bounds = await canvas.boundingBox();
    const { elements } = readMappedDiagram(source)!;
    const frame = elements.filter((element) => element.type === 'rectangle' && element.id?.startsWith('fragment:'))
      .sort((a, b) => a.y - b.y)[0];
    const lifeline = elements.find((element) => element.type === 'line' && element.id === 'participant:C:lifeline');
    assert.ok(bounds && frame?.width && lifeline?.height);
    const x = bounds.x + (bounds.width - frame.width) / 2 - frame.x;
    const y = bounds.y + (bounds.height - lifeline.y - lifeline.height) / 2;
    const editor = canvas.locator('textarea:visible');
    for (const [before, after] of [['Report progress', 'Show progress'], ['Write audit log', 'Record audit entry']]) {
      const label = elements.find((element) => element.type === 'text' && element.text === before)!;
      await page.mouse.dblclick(x + label.x + 8, y + label.y + 8);
      assert.equal(await editor.inputValue({ timeout: 4000 }), before);
      await editor.fill(after);
      await page.keyboard.press('Escape');
      await editor.waitFor({ state: 'hidden' });
    }
    const arrow = elements.find((element) => element.type === 'arrow' && element.label?.text === 'Log status');
    assert.ok(arrow?.type === 'arrow' && arrow.points?.length);
    const arrowX = x + arrow.x + arrow.points.at(-1)![0] / 2;
    await page.mouse.move(arrowX, y + arrow.y);
    await page.mouse.down();
    await page.mouse.move(arrowX, y + arrow.y - 180, { steps: 10 });
    await page.mouse.up();
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
    const saved = snapshot(await readFile(await file.path(), 'utf8'));
    assert.match(saved, /opt Show progress\s+par Read status\s+C->>S: Request status\s+S-->>C: Return status\s+and Record audit entry\s+C->>S: Log status\s+%% sequence-layout row/);
  } finally {
    await browser.close();
  }
});
