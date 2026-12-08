import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { openDocument } from '../../packages/mermaid_draw_core/src/diagramDocument.ts';
import { exampleNamed, examplePath } from '../diagrams/examples.ts';

const entry = new URL('../../packages/mermaid_draw_web/dist/index.html', import.meta.url);
type ToolResult = {
  diagrams?: { id: number; title: string; selected: boolean; shared: boolean }[];
  error?: string | null;
  status?: string;
  awaitingUserReview?: boolean;
  changedLines?: number[];
};
type ToolDocument = Document & {
  modelContext: {
    getTools(): Promise<{ name: string }[]>;
    executeTool(tool: { name: string }, input: object): Promise<ToolResult | string>;
  };
};

test('native WebMCP tools require opt-in and preview a scoped rename before a user applies it', { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ args: ['--enable-blink-features=WebMCP,WebMCPTesting'] });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    const url = 'http://localhost:8212/';
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', path: fileURLToPath(entry) }));
    await page.goto(url);
    const toolCount = () => page.evaluate(async () => (await (document as ToolDocument).modelContext.getTools()).length);
    const call = (name: string, input: object = {}) => page.evaluate(async ({ name, input }) => {
      const context = (document as ToolDocument).modelContext;
      const tool = (await context.getTools()).find((entry) => entry.name === `mermaid_draw_${name}`);
      if (!tool) throw new Error(`Missing WebMCP tool ${name}`);
      const result = await context.executeTool(tool, input);
      return typeof result === 'string' ? JSON.parse(result) as ToolResult : result;
    }, { name, input });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const tab = (name: string) => page.getByRole('tab', { name, exact: true });
    const source = page.getByRole('textbox', { name: 'Document source' });
    const upload = page.getByLabel('Open Markdown or Mermaid file');

    const path = examplePath('flowchart');
    const original = openDocument(path, await readFile(path, 'utf8'));
    const slot = exampleNamed(original, 'Receive the order');
    const route = '{"points":[{"x":0,"y":0},{"x":30,"y":0}],"start":true,"end":true,"stroke":"#111","width":2}';
    const extras = '{"elements":[{"id":"spare","type":"arrow","x":0,"y":0,"width":80,"height":20,"points":[[0,0],[80,20]],'
      + '"startBinding":{"elementId":"Start","focus":0,"gap":5},"endBinding":null}],"files":{}}';
    const diagram = `${slot.source}style Start fill:#abc\n%% layout Start {"x":10,"y":20}\n%% arrow Start Done ${route}\n%% excalidraw ${extras}\n`;
    const markdown = original.save(new Map([[slot.id, diagram]]));
    await upload.setInputFiles({ name: 'orders.md', mimeType: 'text/plain', buffer: Buffer.from(markdown) });
    await page.getByRole('heading', { name: 'orders.md', exact: true }).waitFor();
    await page.locator('summary').filter({ hasText: 'WebMCP' }).click();
    assert.equal(await toolCount(), 0);
    await button('Enable WebMCP').click();
    await button('Share active diagram').waitFor();
    assert.equal(await toolCount(), 4);

    const tabs = (await call('list_diagrams')).diagrams ?? [];
    const target = tabs.find(({ title }) => title === slot.title);
    const other = tabs.find(({ title }) => title === 'Prepare the package');
    assert.ok(target && other);
    assert.match((await call('get_diagnostics', { diagramId: target.id })).error ?? '', /share this diagram/);
    await call('select_diagram', { diagramId: target.id });
    assert.equal(await tab(slot.title).getAttribute('aria-selected'), 'true');
    await button('Share active diagram').click();
    assert.notEqual(target.id, 1, 'opening a file replaces the sample diagram that used ID 1');
    const wrongId = await call('preview_node_rename', { diagramId: 1, oldId: 'Start', newId: 'ReceiveOrder' });
    assert.match(wrongId.error ?? '', /Diagram ID 1 is unavailable/);
    assert.match(wrongId.error ?? '', new RegExp(`shared diagram uses ID ${target.id}\\b`));
    await page.getByRole('status').filter({ hasText: `Sharing ${slot.title} with diagram ID ${target.id}.` }).waitFor();
    assert.match((await call('get_diagnostics', { diagramId: other.id })).error ?? '', /share this diagram/);
    assert.equal((await call('list_diagrams')).diagrams?.find(({ id }) => id === target.id)?.shared, true);
    await page.getByRole('tabpanel', { name: slot.title }).locator('.excalidraw').waitFor();
    assert.equal((await call('get_diagnostics', { diagramId: target.id })).error, null);

    await tab('SOURCE').click();
    const beforePreview = await source.inputValue();
    const preview = (newId: string) => call('preview_node_rename', { diagramId: target.id, oldId: 'Start', newId });
    assert.match((await preview('Done')).error ?? '', /already in use/);
    assert.match((await preview('spare')).error ?? '', /canvas-only element/);
    const result = await preview('ReceiveOrder');
    assert.equal(result.awaitingUserReview, true, result.error ?? undefined);
    assert.equal(result.changedLines?.length, 5);
    assert.equal(await source.inputValue(), beforePreview);
    await source.fill(`${await source.inputValue()}\nDraft`);
    assert.equal(await button('Apply rename').isDisabled(), true);
    assert.match((await call('select_diagram', { diagramId: other.id })).error ?? '', /source draft/);
    await button('Discard draft').click();
    await button('Dismiss preview').click();
    assert.equal((await preview('ReceiveOrder')).awaitingUserReview, true);
    await button('Apply rename').click();
    assert.equal(await tab(slot.title).getAttribute('aria-selected'), 'true');
    const [download] = await Promise.all([page.waitForEvent('download'), button('Download').click()]);
    const expected = diagram.replace('Start[', 'ReceiveOrder[').replace('style Start', 'style ReceiveOrder')
      .replace('layout Start', 'layout ReceiveOrder').replace('arrow Start', 'arrow ReceiveOrder');
    const downloaded = await readFile(await download.path(), 'utf8');
    const comment = /^%% excalidraw (.+)$/m;
    const stored = JSON.parse(downloaded.match(comment)?.[1] ?? '{}');
    assert.equal(stored.elements?.[0]?.id, 'spare');
    assert.equal(stored.elements?.[0]?.startBinding?.elementId, 'ReceiveOrder');
    assert.equal(stored.elements?.[0]?.endBinding, null);
    // Excalidraw may normalize element versions on canvas mount. Everything outside its payload stays exact.
    assert.equal(downloaded.replace(comment, '%% excalidraw'),
      original.save(new Map([[slot.id, expected]])).replace(comment, '%% excalidraw'));
    assert.match((await call('get_diagnostics', { diagramId: target.id })).error ?? '', /Diagram ID \d+ is unavailable/);
    await button('Disable WebMCP').click();
    assert.equal(await toolCount(), 0);
    await button('Enable WebMCP').click();
    await button('Share active diagram').waitFor();
    const invalid = `${slot.source}%% layout Missing {"x":0,"y":0}\n`;
    await upload.setInputFiles({ name: 'next.mermaid', mimeType: 'text/plain', buffer: Buffer.from(invalid) });
    await page.getByRole('heading', { name: 'next.mermaid', exact: true }).waitFor();
    assert.equal(await toolCount(), 0);
    await button('Enable WebMCP').click();
    await button('Share active diagram').click();
    await page.getByRole('alert').filter({ hasText: 'references missing node Missing' }).waitFor();
    const [active] = (await call('list_diagrams')).diagrams ?? [];
    const diagnostics = await call('get_diagnostics', { diagramId: active.id });
    assert.equal(diagnostics.status, 'Error');
    assert.match(diagnostics.error ?? '', /references missing node Missing/);
  } finally {
    await browser.close();
  }
});
