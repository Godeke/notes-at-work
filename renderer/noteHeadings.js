(function (root) {
  function extractHeadings(content, parser) {
    const text = String(content || '');
    const offsets = [0];
    for (let index = 0; index < text.length; index += 1) {
      if (text[index] === '\n') offsets.push(index + 1);
    }
    const tokens = parser.parse(text, {});
    return tokens.flatMap((token, index) => {
      if (token.type !== 'heading_open' || !token.map) return [];
      const inline = tokens[index + 1];
      return [{
        title: inline ? inline.content : '',
        level: Number(token.tag.slice(1)),
        line: token.map[0] + 1,
        start: offsets[token.map[0]] || 0
      }];
    });
  }
  const api = { extractHeadings };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NoteHeadings = api;
})(typeof window !== 'undefined' ? window : globalThis);
