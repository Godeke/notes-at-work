// Measures the synchronous part of a preview refresh: checking limits, parsing
// and producing HTML. Usage: npm run benchmark:preview [iterations]
const { performance } = require('perf_hooks');
const MarkdownIt = require('markdown-it');
const { assessMarkdownRender } = require('../../renderer/renderSecurity');

const iterations = Number(process.argv[2] || 30);
if (!Number.isInteger(iterations) || iterations < 1 || iterations > 1000) throw new Error('Iterations must be between 1 and 1000.');

const section = '## Section\n\nA *normal* paragraph with `code` and a [link](other.md).\n\n- one\n- two\n\n```js\nconst a = 1;\n```\n\n';
const notes = {
  small: section.repeat(5),
  large: section.repeat(190),
  prose: 'word '.repeat(190000),
  backticks: Array.from({ length: 900 }, (_, index) => `${'`'.repeat(index + 1)}a`).join(' ')
};
const parser = new MarkdownIt({ html: false, linkify: true, typographer: true });

const results = {};
for (const [name, markdown] of Object.entries(notes)) {
  const times = [];
  for (let run = 0; run < iterations; run += 1) {
    const env = {};
    const start = performance.now();
    const assessment = assessMarkdownRender(markdown, source => parser.parse(source, env));
    if (!assessment.allowed) throw new Error(`${name}: ${assessment.reasons.join('; ')}`);
    parser.renderer.render(assessment.tokens, parser.options, env);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  results[name] = {
    characters: markdown.length,
    medianMs: +times[Math.floor(times.length / 2)].toFixed(2),
    p95Ms: +times[Math.floor(times.length * 0.95)].toFixed(2)
  };
}
console.log(JSON.stringify(results, null, 2));
