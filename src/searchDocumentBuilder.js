const path = require('path');
const {
  extractExactTerms,
  normalizeTextToTerms,
  uniqueTerms
} = require('./searchTextUtils');

const HEADING_PATTERN = /^\s{0,3}(#{1,6})\s+(.+?)\s*$/;
const TASK_PATTERN = /^(\s*)([-*+]|\d+\.)\s+\[( |x|X)\]\s+(.*)$/;
const COMMAND_PATTERN = /^\s*(\$|git\b|npm\b|npx\b|node\b|pnpm\b|yarn\b|sfdx\b|sf\b|curl\b|sqlcmd\b|select\b|with\b|create\b|alter\b|update\b|insert\b|delete\b|drop\b|go\b)/i;

function normalizeContent(content) {
  return String(content || '').replace(/\r/g, '');
}

function buildLineRecords(content) {
  const normalized = normalizeContent(content);
  const lines = normalized.split('\n');
  const records = [];
  let offset = 0;

  lines.forEach((text, line) => {
    const start = offset;
    const end = start + text.length;
    records.push({
      line,
      text,
      start,
      end
    });
    offset = end + 1;
  });

  return records;
}

function findLineIndexForOffset(lineRecords, offset) {
  if (!Array.isArray(lineRecords) || lineRecords.length === 0) return 0;
  for (let index = 0; index < lineRecords.length; index += 1) {
    const record = lineRecords[index];
    if (offset <= record.end || index === lineRecords.length - 1) {
      return record.line;
    }
  }
  return lineRecords[lineRecords.length - 1].line;
}

function trimWithOffsets(rawText, absoluteStart) {
  const text = String(rawText || '');
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      text: '',
      start: absoluteStart,
      end: absoluteStart
    };
  }

  const leading = text.indexOf(trimmed);
  const start = absoluteStart + Math.max(leading, 0);
  return {
    text: trimmed,
    start,
    end: start + trimmed.length
  };
}

function extractHeadingEntries(content, lineRecords = buildLineRecords(content)) {
  return lineRecords
    .map((lineRecord) => {
      const match = lineRecord.text.match(HEADING_PATTERN);
      if (!match) return null;

      const headingInfo = trimWithOffsets(match[2], lineRecord.start + lineRecord.text.indexOf(match[2]));
      return {
        text: headingInfo.text,
        level: match[1].length,
        line: lineRecord.line,
        lineEnd: lineRecord.line,
        start: lineRecord.start,
        end: lineRecord.end,
        contentStart: headingInfo.start,
        contentEnd: headingInfo.end
      };
    })
    .filter(Boolean);
}

function extractHeadings(content) {
  return extractHeadingEntries(content).map(entry => entry.text);
}

function extractCodeBlockEntries(content, lineRecords = buildLineRecords(content)) {
  const normalized = normalizeContent(content);
  const blocks = [];
  const pattern = /```([^\n`]*)\n([\s\S]*?)```/g;
  let match;

  while ((match = pattern.exec(normalized)) !== null) {
    const fullText = String(match[0] || '');
    const rawBlockText = String(match[2] || '');
    const trimmedInfo = trimWithOffsets(rawBlockText, match.index + fullText.indexOf(rawBlockText));
    const fullStart = match.index;
    const fullEnd = fullStart + fullText.length;
    const line = findLineIndexForOffset(lineRecords, fullStart);
    const lineEnd = findLineIndexForOffset(lineRecords, Math.max(fullEnd - 1, fullStart));

    blocks.push({
      language: String(match[1] || '').trim().toLowerCase(),
      text: trimmedInfo.text,
      line,
      lineEnd,
      start: fullStart,
      end: fullEnd,
      contentStart: trimmedInfo.start,
      contentEnd: trimmedInfo.end
    });
  }

  return blocks;
}

function extractCodeBlocks(content) {
  return extractCodeBlockEntries(content).map(entry => ({
    language: entry.language,
    text: entry.text
  }));
}

function extractCommandEntries(content, lineRecords = buildLineRecords(content)) {
  const commands = [];
  let inCodeBlock = false;

  for (const lineRecord of lineRecords) {
    if (/^\s*```/.test(lineRecord.text)) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    const trimmed = lineRecord.text.trim();
    if (!trimmed || !COMMAND_PATTERN.test(trimmed)) continue;

    const contentStart = lineRecord.start + lineRecord.text.indexOf(trimmed);
    commands.push({
      text: trimmed,
      line: lineRecord.line,
      lineEnd: lineRecord.line,
      start: lineRecord.start,
      end: lineRecord.end,
      contentStart,
      contentEnd: contentStart + trimmed.length
    });
  }

  return commands;
}

function extractCommandLines(content) {
  return extractCommandEntries(content).map(entry => entry.text);
}

function extractTaskEntries(content, lineRecords = buildLineRecords(content)) {
  let fence = null;
  return lineRecords
    .map((lineRecord) => {
      const marker = lineRecord.text.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (marker) {
        if (!fence) fence = { char: marker[1][0], length: marker[1].length };
        else if (marker[1][0] === fence.char && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
        return null;
      }
      if (fence) return null;
      const match = lineRecord.text.match(TASK_PATTERN);
      if (!match) return null;

      const text = String(match[4] || '');
      const contentStart = lineRecord.start + lineRecord.text.indexOf(text);

      return {
        id: `task-${lineRecord.line}`,
        line: lineRecord.line,
        lineEnd: lineRecord.line,
        checked: match[3].toLowerCase() === 'x',
        text,
        marker: match[2],
        indent: match[1].length,
        start: lineRecord.start,
        end: lineRecord.end,
        contentStart,
        contentEnd: contentStart + text.length
      };
    })
    .filter(Boolean);
}

function extractTasks(content) {
  return extractTaskEntries(content).map(task => ({
    text: task.text
  }));
}

function extractLinkEntries(content, lineRecords = buildLineRecords(content)) {
  const normalized = normalizeContent(content);
  const links = [];
  const pattern = /\[\[([^\]]+)\]\]/g;
  let match;

  while ((match = pattern.exec(normalized)) !== null) {
    const slug = String(match[1] || '').trim();
    if (!slug) continue;

    const fullStart = match.index;
    const fullEnd = fullStart + match[0].length;
    const contentStart = fullStart + 2;
    const line = findLineIndexForOffset(lineRecords, fullStart);
    links.push({
      slug,
      text: slug,
      line,
      lineEnd: line,
      start: fullStart,
      end: fullEnd,
      contentStart,
      contentEnd: contentStart + slug.length
    });
  }

  return links;
}

function extractLinks(content) {
  const seen = new Set();
  const links = [];
  extractLinkEntries(content).forEach((entry) => {
    if (seen.has(entry.slug)) return;
    seen.add(entry.slug);
    links.push(entry.slug);
  });
  return links;
}

function flushBodyEntry(entries, normalizedContent, startLineRecord, endLineRecord) {
  if (!startLineRecord || !endLineRecord) return;
  const text = normalizedContent.slice(startLineRecord.start, endLineRecord.end).trim();
  if (!text) return;
  entries.push({
    text,
    line: startLineRecord.line,
    lineEnd: endLineRecord.line,
    start: startLineRecord.start,
    end: endLineRecord.end,
    contentStart: startLineRecord.start,
    contentEnd: endLineRecord.end
  });
}

function extractBodyEntries(content, lineRecords = buildLineRecords(content)) {
  const normalized = normalizeContent(content);
  const entries = [];
  let inCodeBlock = false;
  let startLineRecord = null;
  let endLineRecord = null;

  const flush = () => {
    flushBodyEntry(entries, normalized, startLineRecord, endLineRecord);
    startLineRecord = null;
    endLineRecord = null;
  };

  for (const lineRecord of lineRecords) {
    const text = lineRecord.text;
    const trimmed = text.trim();

    if (/^\s*```/.test(text)) {
      flush();
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    if (!trimmed) {
      flush();
      continue;
    }

    if (HEADING_PATTERN.test(text) || TASK_PATTERN.test(text) || COMMAND_PATTERN.test(trimmed)) {
      flush();
      continue;
    }

    if (!startLineRecord) {
      startLineRecord = lineRecord;
    }
    endLineRecord = lineRecord;
  }

  flush();
  return entries;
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
  const normalizedContent = normalizeContent(content);
  const lineRecords = buildLineRecords(normalizedContent);
  const headingEntries = extractHeadingEntries(normalizedContent, lineRecords);
  const codeBlockEntries = extractCodeBlockEntries(normalizedContent, lineRecords);
  const commandEntries = extractCommandEntries(normalizedContent, lineRecords);
  const extractedTaskEntries = extractTaskEntries(normalizedContent, lineRecords);
  const taskEntries = Array.isArray(tasks) && tasks.length > 0
    ? extractedTaskEntries.map((entry) => {
        const externalTask = tasks.find(task => Number(task.line) === entry.line && String(task.text || '') === entry.text);
        return externalTask ? { ...entry, ...externalTask } : entry;
      })
    : extractedTaskEntries;
  const linkEntries = extractLinkEntries(normalizedContent, lineRecords);
  const bodyEntries = extractBodyEntries(normalizedContent, lineRecords);
  const headings = headingEntries.map(entry => entry.text);
  const codeBlocks = codeBlockEntries.map(entry => ({
    language: entry.language,
    text: entry.text
  }));
  const commandLines = commandEntries.map(entry => entry.text);
  const tagValues = Array.isArray(metadata.tags) ? metadata.tags.map(tag => String(tag)) : [];
  const plainContent = normalizedContent.trim();
  const normalizedTasks = taskEntries;
  const normalizedLinks = Array.isArray(links) && links.length > 0
    ? Array.from(new Set(links))
    : Array.from(new Set(linkEntries.map(entry => entry.slug)));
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
    filterSchemaVersion: 1,
    createdAt: metadata.created_at || null,
    updatedAt: metadata.updated_at || null,
    noteType,
    headings,
    headingEntries,
    tags: tagValues,
    links: normalizedLinks,
    linkEntries,
    tasks: normalizedTasks.map(task => task.text),
    taskEntries: normalizedTasks,
    commandLines,
    commandEntries,
    codeBlocks,
    codeBlockEntries,
    bodyEntries,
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
