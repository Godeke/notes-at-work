const MarkdownIt = require('markdown-it');
const { assessMarkdownRender } = require('../renderer/renderSecurity');

function buildNoteClipboard(markdown) {
  if (typeof markdown !== 'string') throw new Error('Note content must be text');
  const parser = new MarkdownIt({ html: false, linkify: true, typographer: true });
  const env = {};
  const assessment = assessMarkdownRender(markdown, source => parser.parse(source, env));
  if (!assessment.allowed) throw new Error(assessment.reasons.join('. '));
  const fence = parser.renderer.rules.fence;
  parser.renderer.rules.fence = (tokens, index, options, env, renderer) => {
    return fence(tokens, index, options, env, renderer)
      .replace('<pre>', '<pre style="white-space:pre-wrap;font-family:monospace;">');
  };
  parser.renderer.rules.table_open = () => '<table style="border-collapse:collapse;">\n';
  for (const tag of ['th', 'td']) {
    parser.renderer.rules[`${tag}_open`] = (tokens, index) => {
      const alignment = tokens[index].attrGet('style') || '';
      return `<${tag} style="border:1px solid #ccc;padding:6px;${alignment}">`;
    };
  }
  // Plain-text recipients retain editable Markdown. No preview UI or local
  // file URL rewriting is included in the portable HTML fragment.
  return { html: parser.renderer.render(assessment.tokens, parser.options, env), text: markdown };
}

module.exports = { buildNoteClipboard };
