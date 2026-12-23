const MarkdownIt = require('markdown-it');
const {
  DEFAULT_RENDER_LIMITS,
  assessMarkdownRender: assess,
  createLatestRenderScheduler,
  withTimeout
} = require('../renderer/renderSecurity');

const parser = new MarkdownIt({ html: false, linkify: true, typographer: true });
const assessMarkdownRender = (markdown) => assess(markdown, source => parser.parse(source, {}));

describe('preview rendering security limits', () => {
  test('allows normal Markdown with code and Mermaid content', () => {
    const result = assessMarkdownRender([
      '# Note',
      '```js',
      'const value = 1;',
      '```',
      '```mermaid',
      'graph TD; A-->B;',
      '```'
    ].join('\n'));

    expect(result.allowed).toBe(true);
    expect(result.codeBlockCount).toBe(2);
    expect(result.mermaidDiagramCount).toBe(1);
  });

  test.each([
    ['Markdown characters', 'x'.repeat(DEFAULT_RENDER_LIMITS.markdownChars + 1)],
    ['code block count', Array(DEFAULT_RENDER_LIMITS.codeBlocks + 1).fill('```js\nx\n```').join('\n')],
    ['Mermaid diagram count', Array(DEFAULT_RENDER_LIMITS.mermaidDiagrams + 1).fill('```mermaid\ngraph TD; A-->B;\n```').join('\n')]
  ])('rejects work exceeding the %s limit', (_label, markdown) => {
    expect(assessMarkdownRender(markdown)).toMatchObject({ allowed: false });
  });

  const diagrams = (open, close, prefix = '') => Array(DEFAULT_RENDER_LIMITS.mermaidDiagrams + 1)
    .fill([open, 'graph TD; A-->B;', close].map(line => prefix + line).join('\n')).join('\n\n');
  test.each([
    ['tildes', diagrams('~~~mermaid', '~~~')],
    ['longer fences', diagrams('`````mermaid', '`````')],
    ['indented fences', diagrams('```mermaid', '```', '  ')],
    ['quoted fences', diagrams('```mermaid', '```', '> ')],
    ['extra words after the language', diagrams('```mermaid wide', '```')]
  ])('counts diagrams written with %s', (_label, markdown) => {
    expect(assessMarkdownRender(markdown)).toMatchObject({ allowed: false });
  });

  test('does not parse a note that is already too large', () => {
    const parse = jest.fn();
    expect(assess('x'.repeat(DEFAULT_RENDER_LIMITS.markdownChars + 1), parse).allowed).toBe(false);
    expect(parse).not.toHaveBeenCalled();
  });

  test('cancels pending preview work and runs only the latest callback', () => {
    const callbacks = new Map();
    const cancelled = [];
    let nextId = 0;
    const scheduler = createLatestRenderScheduler({
      requestFrame: (callback) => {
        const id = ++nextId;
        callbacks.set(id, callback);
        return id;
      },
      cancelFrame: (id) => cancelled.push(id)
    });
    const calls = [];

    scheduler.schedule(() => calls.push('old'));
    scheduler.schedule(() => calls.push('latest'));
    callbacks.get(2)();

    expect(cancelled).toEqual([1]);
    expect(calls).toEqual(['latest']);
  });

  test('rejects renderer work that exceeds its deadline', async () => {
    jest.useFakeTimers();
    const never = new Promise(() => {});
    const timed = withTimeout(never, 100, 'Mermaid render timed out');
    jest.advanceTimersByTime(100);

    await expect(timed).rejects.toThrow('Mermaid render timed out');
    jest.useRealTimers();
  });
});
