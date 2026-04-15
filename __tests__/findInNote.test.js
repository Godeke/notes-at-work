const {
  collectFindMatches,
  resolveActiveFindIndex,
  resolveFindStepFocusElement
} = require('../renderer/findInNote.js');

describe('findInNote', () => {
  test('collects matches case-insensitively so in-note find works with mixed-case note text', () => {
    expect(collectFindMatches('Alpha beta ALPHA gamma', 'alpha')).toEqual([
      { start: 0, end: 5 },
      { start: 11, end: 16 }
    ]);
  });

  test('preserves the active match index when requested during editor updates', () => {
    const matches = [
      { start: 0, end: 5 },
      { start: 10, end: 15 },
      { start: 20, end: 25 }
    ];

    expect(resolveActiveFindIndex(matches, 0, { preserveIndex: true, previousIndex: 2 })).toBe(2);
  });

  test('returns the next button as the focus target for forward stepping', () => {
    const controls = {
      findPrevBtn: { id: 'prev' },
      findNextBtn: { id: 'next' }
    };

    expect(resolveFindStepFocusElement(1, controls)).toBe(controls.findNextBtn);
  });

  test('returns the previous button as the focus target for reverse stepping', () => {
    const controls = {
      findPrevBtn: { id: 'prev' },
      findNextBtn: { id: 'next' }
    };

    expect(resolveFindStepFocusElement(-1, controls)).toBe(controls.findPrevBtn);
  });
});
