const fs = require('fs').promises;
const { porterStem } = require('./porterStemmer');
const { normalizeTextToTerms } = require('./searchTextUtils');

const SYNONYMS_FILE_NAME = 'synonyms.txt';

// General vocabulary for work notes. Words that depend on a trade or a team
// belong in the collection's own synonyms file instead.
const BUILT_IN_GROUPS = [
  ['release', 'rollout', 'deployment', 'deploy', 'launch', 'ship'],
  ['schedule', 'timeline', 'milestone', 'roadmap', 'plan', 'calendar'],
  ['deadline', 'due', 'target', 'date'],
  ['incident', 'outage', 'failure', 'disruption'],
  ['customer', 'client', 'account', 'tenant'],
  ['meeting', 'discussion', 'sync', 'review'],
  ['design', 'architecture', 'approach', 'pattern'],
  ['task', 'checklist', 'todo', 'action'],
  ['summary', 'overview', 'purpose', 'context'],
  ['risk', 'issue', 'problem', 'concern'],
  ['missing', 'absent', 'lacking', 'omitted'],
  ['error', 'bug', 'defect', 'fault', 'failure'],
  ['crash', 'hang', 'freeze'],
  ['wrong', 'incorrect', 'inaccurate', 'invalid'],
  ['correct', 'accurate', 'valid'],
  ['fix', 'repair', 'resolve', 'correct', 'patch'],
  ['workaround', 'mitigation', 'stopgap'],
  ['cause', 'reason'],
  ['change', 'modify', 'edit', 'update', 'alter', 'revise'],
  ['create', 'add'],
  ['delete', 'remove', 'erase'],
  ['begin', 'start', 'commence', 'kickoff'],
  ['finish', 'complete', 'done'],
  ['stop', 'halt', 'cancel', 'abort'],
  ['delay', 'postpone', 'defer', 'late', 'overdue'],
  ['pending', 'waiting', 'blocked', 'stuck'],
  ['approve', 'authorize', 'signoff', 'consent'],
  ['reject', 'decline', 'refuse', 'deny'],
  ['decide', 'decision', 'choose', 'choice'],
  ['price', 'cost', 'fee', 'charge', 'expense'],
  ['bill', 'invoice'],
  ['pay', 'payment', 'remittance'],
  ['refund', 'reimburse', 'credit'],
  ['budget', 'forecast', 'estimate', 'projection'],
  ['income', 'revenue', 'sales'],
  ['purchase', 'buy', 'procure'],
  ['vendor', 'supplier', 'provider'],
  ['contract', 'agreement'],
  ['document', 'paperwork'],
  ['report', 'writeup', 'findings'],
  ['email', 'mail', 'message'],
  ['call', 'phone', 'telephone'],
  ['employee', 'staff', 'personnel', 'worker'],
  ['manager', 'supervisor', 'boss'],
  ['hire', 'recruit', 'onboard'],
  ['vacation', 'holiday', 'pto'],
  ['question', 'query', 'ask', 'inquiry'],
  ['answer', 'reply', 'response', 'respond'],
  ['help', 'support', 'assist'],
  ['guide', 'tutorial', 'howto', 'instructions', 'manual'],
  ['requirement', 'spec', 'specification'],
  ['idea', 'suggestion', 'proposal', 'recommendation'],
  ['goal', 'objective', 'aim'],
  ['test', 'check', 'verify', 'validate'],
  ['find', 'search', 'lookup', 'locate'],
  ['setup', 'install', 'configure', 'configuration'],
  ['setting', 'preference', 'option'],
  ['password', 'credential', 'login', 'signin'],
  ['permission', 'access', 'privilege'],
  ['backup', 'snapshot', 'archive'],
  ['restore', 'recover', 'rollback', 'revert'],
  ['slow', 'sluggish', 'latency', 'performance'],
  ['fast', 'quick', 'rapid', 'speedy'],
  ['big', 'large', 'huge'],
  ['small', 'little', 'tiny'],
  ['important', 'critical', 'urgent', 'priority'],
  ['duplicate', 'copy', 'clone'],
  ['picture', 'image', 'photo', 'screenshot'],
  ['database', 'db'],
  ['application', 'app', 'program', 'software']
];

function buildSynonymLookup(extraGroups = []) {
  const lookup = new Map();
  [...BUILT_IN_GROUPS, ...extraGroups].forEach((group) => {
    const stems = Array.from(new Set(group.map(porterStem)));
    stems.forEach((stem) => {
      const related = lookup.get(stem) || new Set();
      stems.forEach((other) => {
        if (other !== stem) related.add(other);
      });
      lookup.set(stem, related);
    });
  });
  return lookup;
}

// One group per line, words separated by commas. Blank lines and # comments
// are ignored. Matching is word by word, so entries must be single words.
function parseSynonymGroups(text) {
  return String(text || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map(line => line.replace(/#.*$/, ''))
    .map(line => line.split(',')
      .map(normalizeTextToTerms)
      .filter(terms => terms.length === 1)
      .map(([term]) => term))
    .filter(group => group.length > 1);
}

const BUILT_IN_LOOKUP = buildSynonymLookup();

class SearchSynonyms {
  constructor({ filePath = null, logger = console } = {}) {
    this.filePath = filePath;
    this.logger = logger;
    this.lookup = BUILT_IN_LOOKUP;
    this.loadedVersion = null;
  }

  // Runs before each search, so edits apply without restarting or reindexing.
  async refresh() {
    if (!this.filePath) return;

    try {
      const stat = await fs.stat(this.filePath);
      const version = `${stat.mtimeMs}:${stat.size}`;
      if (version === this.loadedVersion) return;
      const groups = parseSynonymGroups(await fs.readFile(this.filePath, 'utf8'));
      this.lookup = buildSynonymLookup(groups);
      this.loadedVersion = version;
    } catch (error) {
      if (error.code === 'ENOENT') {
        this.lookup = BUILT_IN_LOOKUP;
        this.loadedVersion = null;
        return;
      }
      this.logger.warn(`SEARCH-SYNONYMS: could not read ${this.filePath}: ${error.message}`);
    }
  }
}

module.exports = {
  BUILT_IN_LOOKUP,
  SYNONYMS_FILE_NAME,
  SearchSynonyms,
  buildSynonymLookup,
  parseSynonymGroups
};
