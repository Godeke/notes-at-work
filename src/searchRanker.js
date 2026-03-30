const { boundedLevenshtein } = require('./searchTextUtils');

class SearchRanker {
  scoreDocument(document, analysis, options = {}) {
    if (!document || !analysis || !analysis.raw) return null;

    const enrichment = options.enrichment || {};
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
    const enrichmentSources = {
      alias: new Set((enrichment.aliases || []).map(value => String(value || '').toLowerCase())),
      keyword: new Set((enrichment.keywords || []).map(value => String(value || '').toLowerCase())),
      summary: new Set(enrichment.summary ? [String(enrichment.summary).toLowerCase()] : [])
    };
    const lexicalTerms = Object.values(termSources).flatMap(set => Array.from(set || []));
    const rawFieldValues = {
      title: lowerTitle,
      body: lowerContent,
      heading: lowerHeadings.join('\n'),
      task: lowerTasks.join('\n'),
      link: lowerLinks.join('\n'),
      command: lowerCommands.join('\n'),
      code: lowerCodeBlocks.join('\n'),
      identifier: (fields.identifierTerms || []).join('\n').toLowerCase(),
      alias: Array.from(enrichmentSources.alias).join('\n'),
      keyword: Array.from(enrichmentSources.keyword).join('\n'),
      summary: Array.from(enrichmentSources.summary).join('\n')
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
      const values = Array.from(sourceMap[field] || []);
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
