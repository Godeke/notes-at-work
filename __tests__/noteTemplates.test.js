const { templateName, expandTemplate } = require('../renderer/noteTemplates');

test('expands supported variables literally using local calendar values', () => {
  const now = new Date(2026, 0, 2, 3, 4);
  expect(expandTemplate('{{title}} {{ date }} {{time}} {{unknown}} {{date:YYYY}}', '$& {{date}}', now))
    .toBe('$& {{date}} 2026-01-02 03:04 {{unknown}} {{date:YYYY}}');
});

test('identifies explicit template notes without matching ordinary titles', () => {
  expect(templateName('Template: Meeting')).toBe('Meeting');
  expect(templateName('Meeting Template:')).toBeNull();
  expect(templateName('Template:')).toBe('');
  expect(templateName(null)).toBeNull();
});
