const {
  buildPreviewLineAnchors,
  getBottomVisiblePreviewSourceLine,
  findPreviewAnchorForLine,
  getTopVisiblePreviewSourceLine
} = require('../renderer/previewScrollSync.js');

function createAnchorElement({ startLine, endLine, top, bottom }) {
  const attributes = {
    'data-source-line': String(startLine)
  };

  if (endLine !== undefined) {
    attributes['data-source-line-end'] = String(endLine);
  }

  return {
    getAttribute(name) {
      return attributes[name] ?? null;
    },
    getBoundingClientRect() {
      return {
        top,
        bottom,
        height: bottom - top
      };
    }
  };
}

function createRootElement({ top, bottom, height = (bottom ?? top) - top, anchors }) {
  return {
    querySelectorAll(selector) {
      if (selector !== '[data-source-line]') return [];
      return anchors;
    },
    getBoundingClientRect() {
      return {
        top,
        bottom: bottom ?? top + height,
        height
      };
    }
  };
}

describe('previewScrollSync', () => {
  test('prefers the tightest anchor for the same source line to preserve line-by-line sync', () => {
    const broadAnchor = createAnchorElement({ startLine: 10, endLine: 12, top: 70, bottom: 160 });
    const exactAnchor = createAnchorElement({ startLine: 10, endLine: 10, top: 80, bottom: 100 });
    const laterAnchor = createAnchorElement({ startLine: 11, endLine: 11, top: 110, bottom: 130 });
    const root = createRootElement({ top: 100, anchors: [laterAnchor, broadAnchor, exactAnchor] });

    const anchors = buildPreviewLineAnchors(root);
    const matched = findPreviewAnchorForLine(anchors, 10);

    expect(anchors.map((anchor) => [anchor.startLine, anchor.endLine])).toEqual([
      [10, 10],
      [10, 12],
      [11, 11]
    ]);
    expect(matched.el).toBe(exactAnchor);
    expect(matched.span).toBe(1);
  });

  test('maps the visible position inside a multi-line preview block back to the corresponding source line', () => {
    const anchor = createAnchorElement({ startLine: 20, endLine: 23, top: 90, bottom: 210 });
    const root = createRootElement({ top: 150, anchors: [anchor] });

    const sourceLine = getTopVisiblePreviewSourceLine(root, [
      {
        startLine: 20,
        endLine: 23,
        span: 4,
        el: anchor
      }
    ]);

    expect(sourceLine).toBe(21);
  });

  test('maps the bottom visible position inside a multi-line preview block back to the corresponding source line', () => {
    const anchor = createAnchorElement({ startLine: 20, endLine: 23, top: 90, bottom: 210 });
    const root = createRootElement({ top: 40, bottom: 170, anchors: [anchor] });

    const sourceLine = getBottomVisiblePreviewSourceLine(root, [
      {
        startLine: 20,
        endLine: 23,
        span: 4,
        el: anchor
      }
    ]);

    expect(sourceLine).toBe(22);
  });

  test('prefers the closest preceding anchor when the preview bottom extends past the last anchored block', () => {
    const anchor = createAnchorElement({ startLine: 90, endLine: 90, top: 200, bottom: 240 });
    const laterAnchor = createAnchorElement({ startLine: 95, endLine: 95, top: 280, bottom: 320 });
    const root = createRootElement({ top: 120, bottom: 260, anchors: [anchor, laterAnchor] });

    const sourceLine = getBottomVisiblePreviewSourceLine(root, buildPreviewLineAnchors(root));

    expect(sourceLine).toBe(90);
  });
});
