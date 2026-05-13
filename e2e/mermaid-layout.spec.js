const { test, expect } = require('./fixtures');

function buildWideMermaidFixture() {
  const longLabel = 'A deliberately long diagram node label that should stay inside the preview pane';
  return [
    '# Mermaid Layout Fixture',
    '',
    '```mermaid',
    'flowchart LR',
    `  A["${longLabel} A"] --> B["${longLabel} B"]`,
    `  B --> C["${longLabel} C"]`,
    `  C --> D["${longLabel} D"]`,
    `  D --> E["${longLabel} E"]`,
    '```',
    '',
    'Typing below the diagram should not resize the split layout.'
  ].join('\n');
}

test('typing with a wide Mermaid diagram keeps the editor and preview split stable', async ({ page, createNote }) => {
  const content = buildWideMermaidFixture();
  await createNote('Mermaid Layout Fixture', content);

  const openResult = await page.evaluate(() => window.api.uiOpenNote('mermaid-layout-fixture'));
  expect(openResult.success).toBe(true);

  await expect(page.locator('#preview .mermaid-diagram svg')).toBeVisible();

  await page.evaluate(() => {
    window.__mermaidLayoutSamples = [];
    window.__mermaidLayoutObserver?.disconnect();
    window.__mermaidLayoutSampling = true;

    const editorPane = document.getElementById('editorPane');
    const previewPane = document.getElementById('previewPane');
    const contentWrap = document.getElementById('contentWrap');
    const toolbar = document.getElementById('toolbar');

    const sample = () => {
      window.__mermaidLayoutSamples.push({
        editorWidth: editorPane.getBoundingClientRect().width,
        previewWidth: previewPane.getBoundingClientRect().width,
        wrapWidth: contentWrap.getBoundingClientRect().width,
        toolbarLeft: toolbar.getBoundingClientRect().left,
        bodyChildCount: document.body.children.length
      });
    };

    const observer = new ResizeObserver(sample);
    observer.observe(editorPane);
    observer.observe(previewPane);
    window.__mermaidLayoutObserver = observer;

    const sampleFrame = () => {
      if (!window.__mermaidLayoutSampling) return;
      sample();
      window.requestAnimationFrame(sampleFrame);
    };
    sample();
    window.requestAnimationFrame(sampleFrame);
  });

  for (const suffix of ['a', 'b', 'c']) {
    const typed = await page.evaluate((text) => window.api.uiTypeInEditor(text, true), suffix);
    expect(typed.success).toBe(true);
    await expect(page.locator('#preview .mermaid-diagram svg')).toBeVisible();
    await page.waitForTimeout(100);
  }

  const samples = await page.evaluate(() => {
    window.__mermaidLayoutSampling = false;
    window.__mermaidLayoutObserver?.disconnect();
    return window.__mermaidLayoutSamples || [];
  });

  expect(samples.length).toBeGreaterThan(0);
  const toolbarLeft = samples[0].toolbarLeft;
  const maxBodyChildCount = samples[0].bodyChildCount + 1;
  for (const sample of samples) {
    expect(Math.abs(sample.editorWidth - sample.previewWidth)).toBeLessThanOrEqual(2);
    expect(sample.previewWidth).toBeLessThanOrEqual((sample.wrapWidth / 2) + 2);
    expect(Math.abs(sample.toolbarLeft - toolbarLeft)).toBeLessThanOrEqual(2);
    expect(sample.bodyChildCount).toBeLessThanOrEqual(maxBodyChildCount);
  }

  await expect(page.locator('#mermaidRenderSandbox')).toHaveCount(1);
});
