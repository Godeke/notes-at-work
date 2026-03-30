const path = require('path');
const {
  extractExactTerms,
  normalizeTextToTerms,
  uniqueTerms
} = require('./searchTextUtils');

function extractHeadings(content) {
  return String(content || '')
    .split(/\r?\n/)
    .map(line => {
      const match = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*$/);
      return match ? match[1].trim() : null;
    })
    .filter(Boolean);
}

function extractCodeBlocks(content) {
  const blocks = [];
  const pattern = /```([^\n`]*)\n([\s\S]*?)```/g;
  let match;
  while ((match = pattern.exec(String(content || ''))) !== null) {
    blocks.push({
      language: String(match[1] || '').trim().toLowerCase(),
      text: String(match[2] || '').trim()
    });
  }
  return blocks;
}

function extractCommandLines(content) {
  const lines = String(content || '').split(/\r?\n/);
  const commandPattern = /^\s*(\$|git\b|npm\b|npx\b|node\b|pnpm\b|yarn\b|sfdx\b|sf\b|curl\b|sqlcmd\b|select\b|with\b|create\b|alter\b|update\b|insert\b|delete\b|drop\b|go\b)/i;
  const commands = [];
  let inCodeBlock = false;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    const trimmed = line.trim();
    if (trimmed && commandPattern.test(trimmed)) {
      commands.push(trimmed);
    }
  }

  return commands;
}

function extractTasks(content) {
  return String(content || '')
    .split(/\r?\n/)
    .map(line => {
      const match = line.match(/^(\s*)([-*+]|\d+\.)\s+\[( |x|X)\]\s+(.*)$/);
      return match ? { text: match[4] } : null;
    })
    .filter(Boolean);
}

function extractLinks(content) {
  const links = [];
  const pattern = /\[\[([^\]]+)\]\]/g;
  let match;
  while ((match = pattern.exec(String(content || ''))) !== null) {
    const slug = String(match[1] || '').trim();
    if (slug) links.push(slug);
  }
  return Array.from(new Set(links));
}

function detectNoteType(content, headings, commandLines, codeBlocks, links, tasks) {
  const normalizedContent = String(content || '');
  const lineCount = normalizedContent ? normalizedContent.split(/\r?\n/).length : 0;
  const symbolCount = (normalizedContent.match(/[{}()[\].,;:=<>\\/*+-]/g) || []).length;
  const symbolDensity = normalizedContent.length ? symbolCount / normalizedContent.length : 0;

  if (codeBlocks.length > 0 || symbolDensity > 0.08) {
    return 'code';
  }

  if (commandLines.length > 0 && normalizedContent.length < 1200) {
    return 'operational';
  }

  if ((links.length > 1 || tasks.length > 0) && headings.length <= 1 && lineCount <= 30) {
    return 'link-task';
  }

  if (headings.length > 0 || normalizedContent.length > 400) {
    return 'prose';
  }

  return 'mixed';
}

function buildSearchDocument({
  notePath,
  collectionRoot,
  title,
  content,
  metadata = {},
  links = [],
  tasks = []
}) {
  const slug = path.basename(notePath, '.md');
  const relPath = path.relative(collectionRoot, notePath).replace(/\\/g, '/');
  const headings = extractHeadings(content);
  const codeBlocks = extractCodeBlocks(content);
  const commandLines = extractCommandLines(content);
  const tagValues = Array.isArray(metadata.tags) ? metadata.tags.map(tag => String(tag)) : [];
  const plainContent = String(content || '').replace(/\r/g, '').trim();
  const normalizedTasks = Array.isArray(tasks) && tasks.length > 0 ? tasks : extractTasks(content);
  const normalizedLinks = Array.isArray(links) && links.length > 0 ? Array.from(new Set(links)) : extractLinks(content);
  const noteType = detectNoteType(plainContent, headings, commandLines, codeBlocks, normalizedLinks, normalizedTasks);
  const codeText = codeBlocks.map(block => block.text).join('\n');
  const taskText = normalizedTasks.map(task => task.text).join('\n');
  const linkText = normalizedLinks.join('\n');
  const commandText = commandLines.join('\n');
  const identifierTerms = uniqueTerms([
    ...extractExactTerms(title),
    ...extractExactTerms(linkText),
    ...extractExactTerms(commandText),
    ...extractExactTerms(codeText)
  ]);
  const searchView = {
    lowerTitle: String(title || slug).toLowerCase(),
    lowerContent: plainContent.toLowerCase(),
    lowerHeadings: headings.map(heading => String(heading || '').toLowerCase()),
    lowerTasks: normalizedTasks.map(task => String(task.text || '').toLowerCase()),
    lowerLinks: normalizedLinks.map(link => String(link || '').toLowerCase()),
    lowerCommands: commandLines.map(line => String(line || '').toLowerCase()),
    lowerCodeBlocks: codeBlocks.map(block => String(block.text || '').toLowerCase()),
    lexicalTerms: uniqueTerms([
      ...normalizeTextToTerms(title),
      ...normalizeTextToTerms(plainContent),
      ...normalizeTextToTerms(headings.join('\n')),
      ...normalizeTextToTerms(tagValues.join('\n')),
      ...normalizeTextToTerms(linkText),
      ...normalizeTextToTerms(taskText),
      ...normalizeTextToTerms(commandText),
      ...normalizeTextToTerms(codeText),
      ...identifierTerms
    ]),
    rawFieldValues: {
      title: String(title || slug).toLowerCase(),
      body: plainContent.toLowerCase(),
      heading: headings.map(heading => String(heading || '').toLowerCase()).join('\n'),
      task: normalizedTasks.map(task => String(task.text || '').toLowerCase()).join('\n'),
      link: normalizedLinks.map(link => String(link || '').toLowerCase()).join('\n'),
      command: commandLines.map(line => String(line || '').toLowerCase()).join('\n'),
      code: codeBlocks.map(block => String(block.text || '').toLowerCase()).join('\n'),
      identifier: identifierTerms.join('\n').toLowerCase()
    }
  };

  return {
    slug,
    path: relPath,
    title: title || slug,
    noteType,
    headings,
    tags: tagValues,
    links: normalizedLinks,
    tasks: normalizedTasks.map(task => task.text),
    commandLines,
    codeBlocks,
    plainContent,
    fields: {
      titleTerms: normalizeTextToTerms(title),
      titleExactTerms: extractExactTerms(title),
      bodyTerms: normalizeTextToTerms(plainContent),
      headingTerms: normalizeTextToTerms(headings.join('\n')),
      tagTerms: normalizeTextToTerms(tagValues.join('\n')),
      linkTerms: normalizeTextToTerms(linkText),
      taskTerms: normalizeTextToTerms(taskText),
      commandTerms: normalizeTextToTerms(commandText),
      codeTerms: normalizeTextToTerms(codeText),
      identifierTerms
    },
    searchView
  };
}

module.exports = {
  buildSearchDocument,
  extractCodeBlocks,
  extractCommandLines,
  extractHeadings,
  extractLinks,
  extractTasks
};
