const MarkdownIt = require('markdown-it');
const { extractHeadings } = require('../renderer/noteHeadings');

test('finds ATX and setext headings with exact CRLF offsets, excluding code', () => {
  const text = '# First\r\n\r\n```md\r\n# Not a heading\r\n```\r\n\r\nSecond\r\n------\r\n\r\n## First\r\n';
  expect(extractHeadings(text, new MarkdownIt())).toEqual([
    { title: 'First', level: 1, line: 1, start: 0 },
    { title: 'Second', level: 2, line: 7, start: text.indexOf('Second') },
    { title: 'First', level: 2, line: 10, start: text.indexOf('## First') }
  ]);
});

test('handles empty notes and nested Markdown headings', () => {
  const parser = new MarkdownIt();
  expect(extractHeadings('', parser)).toEqual([]);
  expect(extractHeadings('> ### Quoted\n\n    # Code\n', parser)).toEqual([
    { title: 'Quoted', level: 3, line: 1, start: 0 }
  ]);
});
