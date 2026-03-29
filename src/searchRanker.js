const { boundedLevenshtein } = require('./searchTextUtils');

class SearchRanker {
  scoreDocument(document, analysis, options = {}) {
    if (!document || !analysis || !analysis.raw) return null;

    const title = String(document.title || '');
    const lowerTitle = title.toLowerCase();
    const lowerContent = String(document.plainContent || '').toLowerCase();
    const lowerHeadings = (document.headings || []).map(heading => heading.toLowerCase());
    const lowerTasks = (document.tasks || []).map(task => task.toLowerCase());
    const lowerLinks = (document.links || []).map(link => link.toLowerCase());
    const lowerCommands = (document.commandLines || []).map(line => line.toLowerCase());
    const lowerCodeBlocks = (document.codeBlocks || []).map(block => String(block.text || '').toLowerCase());

    const fields = document.fields || {};
    const termSources = {
      title: new Set(fields.titleTerms || []),
      body: new Set(fields.bodyTerms || []),
      heading: new Set(fields.headingTerms || []),
      tag: new Set(fields.tagTerms || []),
      link: new Set(fields.linkTerms || []),
      task: new Set(fields.taskTerms || []),
      command: new Set(fields.commandTerms || []),
      code: new Set(fields.codeTerms || []),
      identifier: new Set(fields.identifierTerms || [])
    };
    const allTerms = Object.values(termSources).flatMap(set => Array.from(set || []));
    const rawFieldValues = {
      title: lowerTitle,
      body: lowerContent,
      heading: lowerHeadings.join('\n'),
      task: lowerTasks.join('\n'),
      link: lowerLinks.join('\n'),
      command: lowerCommands.join('\n'),
      code: lowerCodeBlocks.join('\n'),
      identifier: (fields.identifierTerms || []).join('\n').toLowerCase()
    };

    let score = 0;
    let bestField = null;
    const matchedTerms = new Set();

    const addSignal = (field, amount, term) => {
      score += amount;
      if (!bestField || amount > bestField.score) {
        bestField = { name: field, score: amount };
      }
      if (term) matchedTerms.add(term);
    };

    const phraseSignals = [
      ['title', lowerTitle.includes(analysis.lower), 120],
      ['heading', lowerHeadings.some(line => line.includes(analysis.lower)), 96],
      ['task', lowerTasks.some(line => line.includes(analysis.lower)), 82],
      ['link', lowerLinks.some(line => line.includes(analysis.lower)), 78],
      ['command', lowerCommands.some(line => line.includes(analysis.lower)), 100],
      ['code', lowerCodeBlocks.some(block => block.includes(analysis.lower)), 85],
      ['identifier', (fields.identifierTerms || []).some(term => term.includes(analysis.lower)), 95],
      ['body', lowerContent.includes(analysis.lower), 35]
    ];
    phraseSignals.forEach(([field, matched, amount]) => {
      if (matched) addSignal(field, amount, analysis.lower);
    });

    const weights = {
      title: { exact: 24, prefix: 18, substring: 12 },
      heading: { exact: 18, prefix: 14, substring: 10 },
      tag: { exact: 18, prefix: 14, substring: 10 },
      command: { exact: 18, prefix: 15, substring: 11 },
      code: { exact: 16, prefix: 13, substring: 10 },
      identifier: { exact: 16, prefix: 15, substring: 12 },
      body: { exact: 10, prefix: 7, substring: 5 },
      task: { exact: 14, prefix: 11, substring: 8 },
      link: { exact: 12, prefix: 10, substring: 8 }
    };
    const prefixMinimumLength = 3;
    const substringMinimumLength = 4;

    const findFieldMatch = (field, term) => {
      const values = Array.from(termSources[field] || []);
      if (values.includes(term)) return 'exact';
      if (term.length >= prefixMinimumLength && values.some(value => value.startsWith(term))) {
        return 'prefix';
      }
      if (term.length >= substringMinimumLength && values.some(value => value.includes(term))) {
        return 'substring';
      }
      return null;
    };

    for (const term of analysis.normalizedTerms || []) {
      let matched = false;
      Object.entries(termSources).forEach(([field, set]) => {
        const matchKind = findFieldMatch(field, term);
        if (matchKind) {
          addSignal(field, (weights[field] && weights[field][matchKind]) || 10, term);
          matched = true;
        }
      });
      if (!matched && analysis.isExactish && analysis.exactTerms.includes(term)) {
        if (Object.values(rawFieldValues).some(value => value.includes(term))) {
          addSignal('identifier', 12, term);
          matched = true;
        }
      }
      if (!matched) {
        if (options.fuzzyMatched) {
          const maxDistance = term.length >= 5 ? 2 : 1;
          const fuzzyHit = allTerms.some(candidate => (
            candidate.length >= 4 &&
            Math.abs(candidate.length - term.length) <= maxDistance &&
            boundedLevenshtein(candidate, term, maxDistance) <= maxDistance
          ));
          if (fuzzyHit) {
            addSignal('body', 4, term);
            matched = true;
          }
        }
      }
      if (!matched) {
        return null;
      }
    }

    if (!score) return null;

    const matchType = bestField ? bestField.name : 'body';
    let explanation = bestField ? bestField.name : 'body';
    if (options.fuzzyMatched) {
      explanation = `fuzzy ${explanation}`;
      score -= 8;
    }

    return {
      score,
      matchType,
      explanation,
      matchedTerms: Array.from(matchedTerms)
    };
  }
}

module.exports = SearchRanker;
