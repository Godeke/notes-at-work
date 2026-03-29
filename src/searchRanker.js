class SearchRanker {
  scoreDocument(document, analysis) {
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

    if (analysis.lower && lowerTitle.includes(analysis.lower)) {
      addSignal('title', 120, analysis.lower);
    }

    if (analysis.lower && lowerContent.includes(analysis.lower)) {
      addSignal('body', 35, analysis.lower);
    }

    if (analysis.isExactish) {
      if (lowerCommands.some(line => line.includes(analysis.lower))) {
        addSignal('command', 100, analysis.lower);
      }
      if (lowerCodeBlocks.some(block => block.includes(analysis.lower))) {
        addSignal('code', 85, analysis.lower);
      }
      if ((fields.identifierTerms || []).some(term => term.includes(analysis.lower))) {
        addSignal('identifier', 95, analysis.lower);
      }
    }

    const weights = {
      title: 24,
      heading: 18,
      tag: 18,
      command: 18,
      code: 16,
      identifier: 16,
      body: 10,
      task: 14,
      link: 12
    };

    for (const term of analysis.normalizedTerms || []) {
      let matched = false;
      Object.entries(termSources).forEach(([field, set]) => {
        if (set.has(term)) {
          addSignal(field, weights[field] || 10, term);
          matched = true;
        }
      });
      if (!matched && analysis.isExactish && analysis.exactTerms.includes(term)) {
        if (lowerTitle.includes(term) || lowerContent.includes(term)) {
          addSignal('body', 6, term);
          matched = true;
        }
      }
      if (!matched) {
        return null;
      }
    }

    if (!score) return null;

    const matchType = bestField ? bestField.name : 'body';
    return {
      score,
      matchType,
      matchedTerms: Array.from(matchedTerms)
    };
  }
}

module.exports = SearchRanker;
