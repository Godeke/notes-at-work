const { resolveLinkSuggestPlacement } = require('../renderer/linkSuggestPosition.js');

describe('linkSuggestPosition', () => {
  test('keeps the menu below the caret when there is enough room', () => {
    const placement = resolveLinkSuggestPlacement(
      { top: 100, bottom: 118, left: 120 },
      { width: 180, height: 120 },
      { width: 1000, height: 700 },
      { margin: 8, gap: 2, defaultMaxHeight: 200 }
    );

    expect(placement.placement).toBe('below');
    expect(placement.top).toBe(120);
    expect(placement.left).toBe(120);
    expect(placement.maxHeight).toBe(200);
  });

  test('flips the menu above the caret when below space is too small and above has more room', () => {
    const placement = resolveLinkSuggestPlacement(
      { top: 560, bottom: 578, left: 120 },
      { width: 180, height: 180 },
      { width: 1000, height: 600 },
      { margin: 8, gap: 2, defaultMaxHeight: 200 }
    );

    expect(placement.placement).toBe('above');
    expect(placement.top).toBe(378);
    expect(placement.left).toBe(120);
    expect(placement.maxHeight).toBe(200);
  });

  test('shrinks the menu height to the available space on the chosen side', () => {
    const placement = resolveLinkSuggestPlacement(
      { top: 40, bottom: 58, left: 120 },
      { width: 180, height: 200 },
      { width: 1000, height: 150 },
      { margin: 8, gap: 2, defaultMaxHeight: 200 }
    );

    expect(placement.placement).toBe('below');
    expect(placement.top).toBe(60);
    expect(placement.maxHeight).toBe(82);
  });
});
