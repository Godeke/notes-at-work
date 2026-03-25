const fs = require('fs').promises;
const path = require('path');

function decodeLogseqTitle(name) {
  try {
    return decodeURIComponent(name);
  } catch (error) {
    return name;
  }
}

function stripLogseqImageAnnotations(content) {
  return String(content || '').replace(
    /(!\[[^\]]*\]\([^)]+\))\s*\{:[^}\r\n]+\}/g,
    '$1'
  );
}

function buildTitleLookup(titleToSlug, rawTarget) {
  const trimmed = String(rawTarget || '').trim();
  if (!trimmed) return null;
  return titleToSlug.get(trimmed) || titleToSlug.get(trimmed.toLowerCase()) || null;
}

function rewriteWikiLinks(content, titleToSlug, warnings, noteTitle) {
  return String(content || '').replace(/\[\[([^\]]+)\]\]/g, (match, target) => {
    const mapped = buildTitleLookup(titleToSlug, target);
    if (mapped) {
      return `[[${mapped}]]`;
    }

    warnings.push({
      type: 'unresolved-link',
      noteTitle,
      target: target.trim()
    });
    return match;
  });
}

async function ensureUniqueAttachmentName(dir, filename) {
  const parsed = path.parse(filename);
  let candidate = parsed.base;
  let index = 1;

  while (true) {
    try {
      await fs.access(path.join(dir, candidate));
      candidate = `${parsed.name}-${index++}${parsed.ext}`;
    } catch (error) {
      return candidate;
    }
  }
}

async function rewriteAssetLinks(content, options) {
  const {
    sourceRoot,
    noteSlug,
    attachmentsDirectory,
    warnings,
    noteTitle
  } = options;

  const attachmentDir = path.join(attachmentsDirectory, noteSlug);
  const assetMap = new Map();
  let assetsCopied = 0;

  const rewritten = await replaceAsync(
    String(content || ''),
    /(!?\[[^\]]*?\]\()(\.\.\/assets\/([^)\r\n]+))(\))/g,
    async (match, prefix, relAssetPath, assetRelative, suffix) => {
      if (assetMap.has(relAssetPath)) {
        return `${prefix}${assetMap.get(relAssetPath)}${suffix}`;
      }

      const decodedRelative = decodeLogseqTitle(assetRelative);
      const sourceAssetPath = path.join(sourceRoot, 'assets', decodedRelative);

      try {
        const buffer = await fs.readFile(sourceAssetPath);
        await fs.mkdir(attachmentDir, { recursive: true });
        const attachmentName = await ensureUniqueAttachmentName(
          attachmentDir,
          path.basename(decodedRelative)
        );
        const targetAssetPath = path.join(attachmentDir, attachmentName);
        await fs.writeFile(targetAssetPath, buffer);
        const nativeRelPath = `data/attachments/${noteSlug}/${attachmentName}`.replace(/\\/g, '/');
        assetMap.set(relAssetPath, nativeRelPath);
        assetsCopied += 1;
        return `${prefix}${nativeRelPath}${suffix}`;
      } catch (error) {
        warnings.push({
          type: 'missing-asset',
          noteTitle,
          asset: relAssetPath
        });
        return match;
      }
    }
  );

  return { content: rewritten, assetsCopied };
}

async function replaceAsync(input, regex, asyncReplacer) {
  const matches = [];
  input.replace(regex, (...args) => {
    matches.push(args);
    return args[0];
  });

  if (matches.length === 0) {
    return input;
  }

  const replacements = await Promise.all(
    matches.map(args => asyncReplacer(...args))
  );

  let index = 0;
  return input.replace(regex, () => replacements[index++]);
}

function validateLogseqImportSourceShape(rootPath, stat, entries) {
  if (!stat || !stat.isDirectory()) {
    return { valid: false, error: 'Selected path is not a directory' };
  }

  const hasPages = entries.some(entry => entry.isDirectory() && entry.name === 'pages');
  if (!hasPages) {
    return { valid: false, error: 'Folder does not contain a pages directory' };
  }

  return {
    valid: true,
    format: 'logseq-import-source',
    noteRoot: path.join(rootPath, 'pages'),
    hasAssets: entries.some(entry => entry.isDirectory() && entry.name === 'assets'),
    message: 'Valid Logseq import source with page notes'
  };
}

module.exports = {
  decodeLogseqTitle,
  stripLogseqImageAnnotations,
  rewriteWikiLinks,
  rewriteAssetLinks,
  validateLogseqImportSourceShape
};
