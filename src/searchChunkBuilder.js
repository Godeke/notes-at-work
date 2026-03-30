const { buildSemanticTerms } = require('./searchSemanticUtils');

function cleanChunkText(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*[-*]\s+\[[ xX]\]\s+/gm, '')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitSections(content) {
  const lines = String(content || '').replace(/\r/g, '').split('\n');
  const sections = [];
  let currentHeading = '';
  let buffer = [];

  const pushSection = () => {
    const text = buffer.join('\n').trim();
    if (!text) return;
    sections.push({ heading: currentHeading, text });
    buffer = [];
  };

  lines.forEach((line) => {
    const headingMatch = line.match(/^#{1,6}\s+(.+?)\s*$/);
    if (headingMatch) {
      pushSection();
      currentHeading = headingMatch[1].trim();
      return;
    }
    buffer.push(line);
  });

  pushSection();
  return sections;
}

function chunkSection(section = {}, maxParagraphs = 2) {
  const paragraphs = String(section.text || '')
    .split(/\n\s*\n/)
    .map(value => cleanChunkText(value))
    .filter(Boolean);
  const chunks = [];

  for (let index = 0; index < paragraphs.length; index += maxParagraphs) {
    const text = paragraphs.slice(index, index + maxParagraphs).join('\n\n').trim();
    if (!text) continue;
    chunks.push({
      heading: section.heading || '',
      text
    });
  }

  return chunks;
}

function buildSearchChunks({ slug, path, title, content, noteType }) {
  const sections = splitSections(content);
  const rawChunks = [];

  if (sections.length === 0) {
    rawChunks.push(...chunkSection({ heading: title || '', text: String(content || '') }, 2));
  } else {
    sections.forEach((section) => {
      rawChunks.push(...chunkSection(section, 2));
    });
  }

  return rawChunks
    .map((chunk, index) => {
      const chunkText = cleanChunkText(chunk.text);
      if (!chunkText) return null;
      return {
        slug,
        path,
        noteType: noteType || 'mixed',
        chunkId: `${slug || 'note'}#${index + 1}`,
        heading: chunk.heading || '',
        text: chunkText,
        semanticTerms: buildSemanticTerms(`${chunk.heading || ''}\n${chunkText}`),
        embedding: null
      };
    })
    .filter(Boolean);
}

module.exports = {
  buildSearchChunks
};
