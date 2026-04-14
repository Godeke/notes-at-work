const { createTrackedRevision } = require('../renderer/trackedRevision.js');

describe('trackedRevision', () => {
  test('invalidates an in-flight save when the editor changes again', () => {
    const revision = createTrackedRevision();

    revision.bump(); // initial edit
    const saveRevision = revision.bump(); // save begins against the current editor state

    expect(revision.isCurrent(saveRevision)).toBe(true);

    revision.bump(); // user keeps typing while the save is in flight

    expect(revision.isCurrent(saveRevision)).toBe(false);
  });

  test('keeps the save revision current when no newer edit arrives', () => {
    const revision = createTrackedRevision();

    revision.bump(); // initial edit
    const saveRevision = revision.bump(); // save begins

    expect(revision.isCurrent(saveRevision)).toBe(true);
    expect(revision.current).toBe(saveRevision);
  });
});
