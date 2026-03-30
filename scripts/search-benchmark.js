const fs = require('fs').promises;
const path = require('path');
const { performance } = require('perf_hooks');
const NotesService = require('../src/notesService');

const PROFILES = {
  small: {
    noteCount: 250,
    searchIterations: 200,
    updateIterations: 25,
    repeats: 3,
    noteShape: 'mixed'
  },
  medium: {
    noteCount: 1000,
    searchIterations: 500,
    updateIterations: 100,
    repeats: 3,
    noteShape: 'mixed'
  },
  large: {
    noteCount: 5000,
    searchIterations: 1000,
    updateIterations: 250,
    repeats: 2,
    noteShape: 'mixed'
  },
  prose: {
    noteCount: 1200,
    searchIterations: 500,
    updateIterations: 100,
    repeats: 3,
    noteShape: 'prose-heavy'
  }
};

const SEARCH_QUERIES = [
  'release rollout',
  'customer timeline',
  'incident recovery checklist',
  '--target-org',
  'architecture tradeoffs',
  'milestone deadlines',
  'deployment validation',
  'communication plan'
];

function parseCount(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function percentile(values, ratio) {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * ratio)));
  return sorted[index];
}

function summarizeMetric(values) {
  return {
    min: Math.min(...values),
    median: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    max: Math.max(...values)
  };
}

function formatMs(durationMs) {
  return `${durationMs.toFixed(2)}ms`;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function pickTopic(index) {
  const topics = [
    'release rollout schedule milestones and deadlines',
    'customer communication planning and timeline alignment',
    'incident response recovery checklist and follow-up actions',
    'deployment command references and production validation',
    'design notes covering architecture decisions and tradeoffs',
    'program roadmap dependencies and delivery sequencing',
    'production support notes with triage and escalation details'
  ];
  return topics[index % topics.length];
}

function buildLongParagraph(seed, topic) {
  return [
    `Paragraph ${seed} documents ${topic}.`,
    'It explains context, alternatives, risks, and the effect on downstream milestones.',
    'The narrative intentionally repeats related terminology so search chunks, enrichment, and postings all have realistic work to do.',
    'Teams use these notes to align launch readiness, incident prevention, and customer communication without relying on exact wording.'
  ].join(' ');
}

function buildNoteContent(index, noteShape = 'mixed') {
  const topic = pickTopic(index);
  const previousSlug = `benchmark-note-${Math.max(0, index - 1)}`;
  const command = `sf deploy metadata --target-org bench-${index % 17}`;

  if (noteShape === 'prose-heavy') {
    return [
      '---',
      `title: Benchmark Note ${index}`,
      'tags:',
      '  - planning',
      '  - roadmap',
      '---',
      '# Purpose',
      '',
      buildLongParagraph(index, topic),
      '',
      buildLongParagraph(index + 1000, `${topic} with customer readiness and operational risk`),
      '',
      '# Detailed Notes',
      '',
      buildLongParagraph(index + 2000, `${topic} and architecture tradeoffs for timeline shifts`),
      '',
      buildLongParagraph(index + 3000, `${topic} plus follow-up actions and mitigation plans`),
      '',
      '# Checklist',
      '',
      '- [ ] validate release checklist',
      '- [ ] confirm communication plan',
      '',
      `See [[${previousSlug}]].`
    ].join('\n');
  }

  return [
    '---',
    `title: Benchmark Note ${index}`,
    'tags:',
    `  - batch-${index % 10}`,
    '  - benchmark',
    '---',
    index % 3 === 0 ? '# Timeline' : index % 3 === 1 ? '# Checklist' : '# Context',
    '',
    `Benchmark note ${index} covers ${topic}.`,
    '',
    `The plan tracks release readiness, rollout ownership, and milestone changes for batch ${index}.`,
    '',
    '- [ ] validate deployment checklist',
    '- [ ] confirm customer communication',
    '',
    '```bash',
    command,
    '```',
    '',
    `See [[${previousSlug}]].`
  ].join('\n');
}

function buildUpdatedContent(index, backend, noteShape = 'mixed') {
  if (noteShape === 'prose-heavy') {
    return [
      '# Purpose',
      '',
      `Updated prose benchmark content ${index} for ${backend}.`,
      '',
      buildLongParagraph(index + 4000, 'release rollout schedule and roadmap updates'),
      '',
      '# Checklist',
      '',
      '- [ ] validate deployment checklist',
      '- [ ] confirm communication plan'
    ].join('\n');
  }

  return [
    '# Timeline',
    '',
    `Updated benchmark content ${index} for ${backend}.`,
    '',
    'Release rollout schedule remains active.',
    '',
    '- [ ] validate deployment checklist'
  ].join('\n');
}

async function createFixtureCollection(baseDir, noteCount, noteShape) {
  const notesDir = path.join(baseDir, 'notes');
  const indexesDir = path.join(baseDir, 'indexes');
  const attachmentsDir = path.join(baseDir, 'attachments');

  await fs.rm(baseDir, { recursive: true, force: true });
  await fs.mkdir(notesDir, { recursive: true });
  await fs.mkdir(indexesDir, { recursive: true });
  await fs.mkdir(attachmentsDir, { recursive: true });

  await Promise.all(
    Array.from({ length: noteCount }, async (_, index) => {
      const slug = `benchmark-note-${index}`;
      await fs.writeFile(path.join(notesDir, `${slug}.md`), buildNoteContent(index, noteShape), 'utf8');
    })
  );

  return { notesDir, indexesDir, attachmentsDir };
}

async function createService(paths, backend) {
  return new NotesService({
    notes_directory: paths.notesDir,
    indexes_directory: paths.indexesDir,
    attachments_directory: paths.attachmentsDir,
    enable_search_enrichment: false,
    enable_search_semantics: true,
    search_index_store_backend: backend
  });
}

async function withSilencedConsole(runner) {
  const original = {
    log: console.log,
    warn: console.warn,
    error: console.error
  };

  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};

  try {
    return await runner();
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    console.error = original.error;
  }
}

async function getIndexFootprint(indexesDir) {
  const entries = await fs.readdir(indexesDir, { withFileTypes: true });
  let totalBytes = 0;

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const stat = await fs.stat(path.join(indexesDir, entry.name));
    totalBytes += stat.size;
  }

  return totalBytes;
}

async function measure(runner) {
  const started = performance.now();
  await runner();
  return performance.now() - started;
}

async function runSingleBenchmark(tmpRoot, backend, config, runNumber) {
  const baseDir = path.join(tmpRoot, `${config.profileName}-${backend}-run-${runNumber}`);
  const paths = await createFixtureCollection(baseDir, config.noteCount, config.noteShape);

  return withSilencedConsole(async () => {
    const rebuildMs = await measure(async () => {
      const service = await createService(paths, backend);
      await service.initialize();
      await service.rebuildIndexes();
    });

    const warmLoadService = await createService(paths, backend);
    const warmLoadMs = await measure(async () => {
      await warmLoadService.initialize();
    });

    const searchMs = await measure(async () => {
      for (let index = 0; index < config.searchIterations; index += 1) {
        await warmLoadService.search(SEARCH_QUERIES[index % SEARCH_QUERIES.length]);
      }
    });

    const saveMs = await measure(async () => {
      await warmLoadService.indexManager.saveIndexes();
    });

    const updateMs = await measure(async () => {
      for (let index = 0; index < config.updateIterations; index += 1) {
        const slug = `benchmark-note-${index % config.noteCount}`;
        await warmLoadService.updateNote(
          `notes/${slug}.md`,
          buildUpdatedContent(index, backend, config.noteShape)
        );
      }
    });

    const footprintBytes = await getIndexFootprint(paths.indexesDir);

    await fs.rm(baseDir, { recursive: true, force: true });

    return {
      rebuildMs,
      warmLoadMs,
      searchMs,
      saveMs,
      updateMs,
      footprintBytes
    };
  });
}

function summarizeRuns(backend, config, runs) {
  return {
    backend,
    profileName: config.profileName,
    noteCount: config.noteCount,
    searchIterations: config.searchIterations,
    updateIterations: config.updateIterations,
    noteShape: config.noteShape,
    repeats: config.repeats,
    rawRuns: runs,
    rebuild: summarizeMetric(runs.map(run => run.rebuildMs)),
    warmLoad: summarizeMetric(runs.map(run => run.warmLoadMs)),
    search: summarizeMetric(runs.map(run => run.searchMs)),
    save: summarizeMetric(runs.map(run => run.saveMs)),
    update: summarizeMetric(runs.map(run => run.updateMs)),
    footprint: summarizeMetric(runs.map(run => run.footprintBytes))
  };
}

async function benchmarkBackend(tmpRoot, backend, config) {
  const runs = [];
  for (let runNumber = 1; runNumber <= config.repeats; runNumber += 1) {
    runs.push(await runSingleBenchmark(tmpRoot, backend, config, runNumber));
  }
  return summarizeRuns(backend, config, runs);
}

function printProfileSummary(profileName, results) {
  const sample = results[0];
  console.log('');
  console.log(`Profile: ${profileName}`);
  console.log(
    `notes=${sample.noteCount}, searches=${sample.searchIterations}, updates=${sample.updateIterations}, ` +
    `repeats=${sample.repeats}, shape=${sample.noteShape}`
  );
  console.log('');
  console.log('backend | rebuild median | warm median | search median | save median | update median | footprint median');
  console.log('--- | ---: | ---: | ---: | ---: | ---: | ---:');

  results.forEach((result) => {
    console.log(
      `${result.backend} | ${formatMs(result.rebuild.median)} | ${formatMs(result.warmLoad.median)} | ` +
      `${formatMs(result.search.median)} | ${formatMs(result.save.median)} | ${formatMs(result.update.median)} | ` +
      `${formatBytes(result.footprint.median)}`
    );
  });

  console.log('');
  console.log('backend | rebuild p95 | warm p95 | search p95 | save p95 | update p95');
  console.log('--- | ---: | ---: | ---: | ---: | ---:');

  results.forEach((result) => {
    console.log(
      `${result.backend} | ${formatMs(result.rebuild.p95)} | ${formatMs(result.warmLoad.p95)} | ` +
      `${formatMs(result.search.p95)} | ${formatMs(result.save.p95)} | ${formatMs(result.update.p95)}`
    );
  });
}

function printComparisonSummary(allResults) {
  console.log('');
  console.log('Comparison Summary');
  console.log('');
  console.log('profile | metric | json median | sqlite median | winner');
  console.log('--- | --- | ---: | ---: | ---');

  const metrics = [
    ['rebuild', result => result.rebuild.median],
    ['warm load', result => result.warmLoad.median],
    ['search loop', result => result.search.median],
    ['save', result => result.save.median],
    ['update loop', result => result.update.median],
    ['footprint', result => result.footprint.median]
  ];

  Object.entries(allResults).forEach(([profileName, results]) => {
    const jsonResult = results.find(result => result.backend === 'json');
    const sqliteResult = results.find(result => result.backend === 'sqlite');
    metrics.forEach(([label, picker]) => {
      const jsonValue = picker(jsonResult);
      const sqliteValue = picker(sqliteResult);
      const winner = jsonValue === sqliteValue
        ? 'tie'
        : jsonValue < sqliteValue
          ? 'json'
          : 'sqlite';
      const formatter = label === 'footprint' ? formatBytes : formatMs;
      console.log(`${profileName} | ${label} | ${formatter(jsonValue)} | ${formatter(sqliteValue)} | ${winner}`);
    });
  });
}

function resolveProfiles(args) {
  if (!args.length) {
    return [
      { ...PROFILES.small, profileName: 'small' },
      { ...PROFILES.medium, profileName: 'medium' },
      { ...PROFILES.large, profileName: 'large' }
    ];
  }

  const [first, second, third, fourth, fifth] = args;
  if (PROFILES[first]) {
    return [{ ...PROFILES[first], profileName: first }];
  }

  return [{
    profileName: 'custom',
    noteCount: parseCount(first, 250),
    searchIterations: parseCount(second, 200),
    updateIterations: parseCount(third, 25),
    repeats: parseCount(fourth, 3),
    noteShape: fifth === 'prose-heavy' ? 'prose-heavy' : 'mixed'
  }];
}

async function main() {
  const profiles = resolveProfiles(process.argv.slice(2));
  const tmpRoot = path.join(
    process.cwd(),
    `tmp-bench-search-${process.pid}-${Date.now()}`
  );
  const allResults = {};

  await fs.rm(tmpRoot, { recursive: true, force: true });

  try {
    for (const profile of profiles) {
      const results = [];
      for (const backend of ['json', 'sqlite']) {
        results.push(await benchmarkBackend(tmpRoot, backend, profile));
      }
      allResults[profile.profileName] = results;
      printProfileSummary(profile.profileName, results);
    }

    if (profiles.length > 1) {
      printComparisonSummary(allResults);
    }
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('Search benchmark failed:', error);
  process.exitCode = 1;
});
