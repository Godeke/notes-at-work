const { boundedLevenshtein } = require('./searchTextUtils');

class SearchRanker {
  scoreDocument(document, analysis, options = {}) {
    if (!document || !analysis || !analysis.raw) return null;

    const enrichment = options.enrichment || {};
    const searchView = document.searchView || {};
    const lowerTitle = String(searchView.lowerTitle || document.title || '').toLowerCase();
    const lowerContent = String(searchView.lowerContent || document.plainContent || '').toLowerCase();
    const lowerHeadings = Array.isArray(searchView.lowerHeadings)
      ? searchView.lowerHeadings
      : (document.headings || []).map(heading => String(heading || '').toLowerCase());
    const lowerTasks = Array.isArray(searchView.lowerTasks)
      ? searchView.lowerTasks
      : (document.tasks || []).map(task => String(task || '').toLowerCase());
    const lowerLinks = Array.isArray(searchView.lowerLinks)
      ? searchView.lowerLinks
      : (document.links || []).map(link => String(link || '').toLowerCase());
    const lowerCommands = Array.isArray(searchView.lowerCommands)
      ? searchView.lowerCommands
      : (document.commandLines || []).map(line => String(line || '').toLowerCase());
    const lowerCodeBlocks = Array.isArray(searchView.lowerCodeBlocks)
      ? searchView.lowerCodeBlocks
      : (document.codeBlocks || []).map(block => String(block.text || '').toLowerCase());

    const fields = document.fields || {};
    const termSources = {
      title: fields.titleTerms || [],
      body: fields.bodyTerms || [],
      heading: fields.headingTerms || [],
      tag: fields.tagTerms || [],
      link: fields.linkTerms || [],
      task: fields.taskTerms || [],
      command: fields.commandTerms || [],
      code: fields.codeTerms || [],
      identifier: fields.identifierTerms || []
    };
    const enrichmentSources = {
      alias: (enrichment.aliases || []).map(value => String(value || '').toLowerCase()),
      keyword: (enrichment.keywords || []).map(value => String(value || '').toLowerCase()),
      summary: enrichment.summary ? [String(enrichment.summary).toLowerCase()] : []
    };
    const lexicalTerms = Array.isArray(searchView.lexicalTerms)
      ? searchView.lexicalTerms
      : Object.values(termSources).flatMap(values => values || []);
    const cachedRawFieldValues = searchView.rawFieldValues || {};
    const rawFieldValues = {
      title: String(cachedRawFieldValues.title || lowerTitle),
      body: String(cachedRawFieldValues.body || lowerContent),
      heading: String(cachedRawFieldValues.heading || lowerHeadings.join('\n')),
      task: String(cachedRawFieldValues.task || lowerTasks.join('\n')),
      link: String(cachedRawFieldValues.link || lowerLinks.join('\n')),
      command: String(cachedRawFieldValues.command || lowerCommands.join('\n')),
      code: String(cachedRawFieldValues.code || lowerCodeBlocks.join('\n')),
      identifier: String(cachedRawFieldValues.identifier || (fields.identifierTerms || []).join('\n').toLowerCase()),
      alias: enrichmentSources.alias.join('\n'),
      keyword: enrichmentSources.keyword.join('\n'),
      summary: enrichmentSources.summary.join('\n')
    };

    let score = 0;
    let bestField = null;
    const matchedTerms = new Set();
    let usedEnrichment = false;

    const addSignal = (field, amount, term, kind = 'exact', value = null) => {
      score += amount;
      if (!bestField || amount > bestField.score) {
        bestField = {
          name: field,
          score: amount,
          kind,
          term,
          value
        };
      }
      if (term) matchedTerms.add(term);
      if (field === 'alias' || field === 'keyword' || field === 'summary') {
        usedEnrichment = true;
      }
    };

    const phraseSignals = [
      ['title', lowerTitle.includes(analysis.lower), 120],
      ['heading', lowerHeadings.some(line => line.includes(analysis.lower)), 96],
      ['task', lowerTasks.some(line => line.includes(analysis.lower)), 82],
      ['link', lowerLinks.some(line => line.includes(analysis.lower)), 78],
      ['command', lowerCommands.some(line => line.includes(analysis.lower)), 100],
      ['code', lowerCodeBlocks.some(block => block.includes(analysis.lower)), 85],
      ['identifier', (fields.identifierTerms || []).some(term => term.includes(analysis.lower)), 95],
      ['body', lowerContent.includes(analysis.lower), 35],
      ['alias', rawFieldValues.alias.includes(analysis.lower), 20],
      ['summary', rawFieldValues.summary.includes(analysis.lower), 18]
    ];
    phraseSignals.forEach(([field, matched, amount]) => {
      if (matched) addSignal(field, amount, analysis.lower, 'phrase', analysis.lower);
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
      link: { exact: 12, prefix: 10, substring: 8 },
      alias: { exact: 9, prefix: 7, substring: 5 },
      keyword: { exact: 7, prefix: 5, substring: 4 },
      summary: { exact: 5, prefix: 4, substring: 3 }
    };
    const prefixMinimumLength = 3;
    const substringMinimumLength = 4;

    const findFieldMatch = (sourceMap, field, term) => {
      const values = sourceMap[field] || [];
      const exactValue = values.find(value => value === term);
      if (exactValue) return { kind: 'exact', value: exactValue };

      const prefixValue = term.length >= prefixMinimumLength
        ? values.find(value => value.startsWith(term))
        : null;
      if (prefixValue) return { kind: 'prefix', value: prefixValue };

      const substringValue = term.length >= substringMinimumLength
        ? values.find(value => value.includes(term))
        : null;
      if (substringValue) return { kind: 'substring', value: substringValue };

      return null;
    };

    for (const term of analysis.normalizedTerms || []) {
      let matched = false;

      Object.keys(termSources).forEach((field) => {
        const match = findFieldMatch(termSources, field, term);
        if (match) {
          addSignal(field, (weights[field] && weights[field][match.kind]) || 10, term, match.kind, match.value);
          matched = true;
        }
      });

      if (!matched && analysis.isExactish && analysis.exactTerms.includes(term)) {
        if (Object.values(rawFieldValues).some(value => value.includes(term))) {
          addSignal('identifier', 12, term, 'exactish', term);
          matched = true;
        }
      }

      if (!matched && options.fuzzyMatched) {
        const maxDistance = term.length >= 5 ? 2 : 1;
        const fuzzyHit = lexicalTerms.some(candidate => (
          candidate.length >= 4 &&
          Math.abs(candidate.length - term.length) <= maxDistance &&
          boundedLevenshtein(candidate, term, maxDistance) <= maxDistance
        ));
        if (fuzzyHit) {
          addSignal('body', 4, term, 'fuzzy', term);
          matched = true;
        }
      }

      if (!matched) {
        Object.keys(enrichmentSources).forEach((field) => {
          const match = findFieldMatch(enrichmentSources, field, term);
          if (match) {
            addSignal(field, (weights[field] && weights[field][match.kind]) || 3, term, match.kind, match.value);
            matched = true;
          }
        });
      }

      if (!matched && options.semanticMatch && Array.isArray(options.semanticMatch.matchedTerms)) {
        if (options.semanticMatch.matchedTerms.includes(term)) {
          addSignal(
            'semantic',
            3 + Math.min(Number(options.semanticMatch.score || 0), 9) / 3,
            term,
            'semantic',
            options.semanticMatch.text || options.semanticMatch.heading || term
          );
          matched = true;
        }
      }

      if (!matched) return null;
    }

    if (!score) return null;

    const matchType = bestField ? bestField.name : 'body';
    let explanation = bestField ? `${bestField.kind} ${bestField.name}` : 'exact body';
    if (options.fuzzyMatched) {
      explanation = `fuzzy ${explanation}`;
      score -= 8;
    }

    return {
      score,
      matchType,
      explanation,
      matchedTerms: Array.from(matchedTerms),
      matchKind: bestField ? bestField.kind : 'exact',
      matchValue: bestField ? bestField.value : null,
      matchTerm: bestField ? bestField.term : null,
      usedEnrichment
    };
  }
}

module.exports = SearchRanker;
