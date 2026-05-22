#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const DEFAULT_TOP = 50;

function parseArgs(argv) {
  const args = {
    input: null,
    markdownOutput: null,
    csvOutput: null,
    top: DEFAULT_TOP,
    limitOnly: false,
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--output' || arg === '-o') {
      args.markdownOutput = argv[++i];
    } else if (arg === '--csv-output') {
      args.csvOutput = argv[++i];
    } else if (arg === '--top') {
      args.top = Number.parseInt(argv[++i], 10);
    } else if (arg === '--limit-only') {
      args.limitOnly = true;
    } else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else if (!args.input) {
      args.input = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  if (!args.input) {
    throw new Error('CSV input path is required.');
  }
  if (!Number.isFinite(args.top) || args.top <= 0) {
    throw new Error('--top must be a positive number.');
  }

  return args;
}

function printUsage() {
  console.log(`Usage:
  node scripts/summarize-api-usage-by-endpoint.js <usage.csv> [options]

Options:
  -o, --output <path>      Write a Markdown report.
  --csv-output <path>      Write endpoint summary rows as CSV.
  --top <number>           Number of endpoint rows in the Markdown report. Default: ${DEFAULT_TOP}
  --limit-only             Only include rows where COUNTS_AGAINST_API_LIMIT is 1.
  -h, --help               Show this help.
`);
}

function parseCsvLine(line) {
  const fields = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      fields.push(field);
      field = '';
    } else {
      field += char;
    }
  }

  fields.push(field);
  return fields;
}

function csvEscape(value) {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function addCount(map, key, amount = 1) {
  const normalizedKey = String(key || '').trim() || '(blank)';
  map.set(normalizedKey, (map.get(normalizedKey) || 0) + amount);
}

function topEntries(map, limit = 3) {
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key, count]) => `${key} (${count})`)
    .join('; ');
}

function getEndpoint(row) {
  const resource = String(row.API_RESOURCE || '').trim() || '(blank resource)';
  const entity = String(row.ENTITY_NAME || '').trim();
  return entity ? `${resource} | ${entity}` : resource;
}

function createEndpointSummary(endpoint) {
  return {
    endpoint,
    totalCalls: 0,
    limitCountingCalls: 0,
    nonLimitCalls: 0,
    failureCalls: 0,
    statusCodes: new Map(),
    users: new Map(),
    apps: new Map(),
    clients: new Map(),
    apiFamilies: new Map(),
    clientIps: new Map(),
  };
}

async function summarizeUsage(inputPath, options) {
  const input = fs.createReadStream(inputPath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  let headers = null;
  let rowCount = 0;
  let includedRows = 0;
  let limitCountingRows = 0;
  let failedRows = 0;
  const endpoints = new Map();

  for await (const line of rl) {
    if (!headers) {
      headers = parseCsvLine(line);
      continue;
    }
    if (!line.trim()) {
      continue;
    }

    rowCount += 1;
    const values = parseCsvLine(line);
    const row = {};
    for (let i = 0; i < headers.length; i += 1) {
      row[headers[i]] = values[i] || '';
    }

    const countsAgainstLimit = row.COUNTS_AGAINST_API_LIMIT === '1';
    if (options.limitOnly && !countsAgainstLimit) {
      continue;
    }

    includedRows += 1;
    if (countsAgainstLimit) {
      limitCountingRows += 1;
    }

    const statusCode = row.STATUS_CODE || '(blank)';
    const numericStatus = Number.parseInt(statusCode, 10);
    const failed = Number.isFinite(numericStatus) && numericStatus >= 400;
    if (failed) {
      failedRows += 1;
    }

    const endpointName = getEndpoint(row);
    if (!endpoints.has(endpointName)) {
      endpoints.set(endpointName, createEndpointSummary(endpointName));
    }

    const summary = endpoints.get(endpointName);
    summary.totalCalls += 1;
    if (countsAgainstLimit) {
      summary.limitCountingCalls += 1;
    } else {
      summary.nonLimitCalls += 1;
    }
    if (failed) {
      summary.failureCalls += 1;
    }

    addCount(summary.statusCodes, statusCode);
    addCount(summary.users, row.USER_NAME);
    addCount(summary.apps, row.CONNECTED_APP_NAME);
    addCount(summary.clients, row.CLIENT_NAME);
    addCount(summary.apiFamilies, row.API_FAMILY);
    addCount(summary.clientIps, row.CLIENT_IP);
  }

  const endpointRows = Array.from(endpoints.values())
    .map((summary) => ({
      endpoint: summary.endpoint,
      totalCalls: summary.totalCalls,
      limitCountingCalls: summary.limitCountingCalls,
      nonLimitCalls: summary.nonLimitCalls,
      failureCalls: summary.failureCalls,
      failureRate: summary.totalCalls ? summary.failureCalls / summary.totalCalls : 0,
      limitShare: includedRows ? summary.limitCountingCalls / includedRows : 0,
      totalShare: includedRows ? summary.totalCalls / includedRows : 0,
      apiFamilies: topEntries(summary.apiFamilies),
      statusCodes: topEntries(summary.statusCodes, 5),
      topUsers: topEntries(summary.users),
      topApps: topEntries(summary.apps),
      topClients: topEntries(summary.clients),
      topClientIps: topEntries(summary.clientIps),
    }))
    .sort((a, b) => b.limitCountingCalls - a.limitCountingCalls || b.totalCalls - a.totalCalls || a.endpoint.localeCompare(b.endpoint));

  return {
    inputPath,
    rowCount,
    includedRows,
    limitCountingRows,
    failedRows,
    endpointRows,
    limitOnly: options.limitOnly,
  };
}

function formatPct(value) {
  return `${(value * 100).toFixed(2)}%`;
}

function formatInt(value) {
  return new Intl.NumberFormat('en-US').format(value);
}

function toMarkdown(report, top) {
  const limitRows = report.endpointRows.slice(0, top);
  const totalRows = [...report.endpointRows]
    .sort((a, b) => b.totalCalls - a.totalCalls || b.limitCountingCalls - a.limitCountingCalls || a.endpoint.localeCompare(b.endpoint))
    .slice(0, top);
  const lines = [];
  lines.push('# API Usage by Endpoint');
  lines.push('');
  lines.push(`Source: \`${report.inputPath}\``);
  lines.push(`Scope: ${report.limitOnly ? 'Only rows that count against the API limit' : 'All rows'}`);
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('|---|---:|');
  lines.push(`| Source rows | ${formatInt(report.rowCount)} |`);
  lines.push(`| Included rows | ${formatInt(report.includedRows)} |`);
  lines.push(`| Limit-counting rows | ${formatInt(report.limitCountingRows)} |`);
  lines.push(`| Failed rows | ${formatInt(report.failedRows)} |`);
  lines.push(`| Distinct endpoints | ${formatInt(report.endpointRows.length)} |`);
  lines.push('');
  appendEndpointTable(lines, `Top ${Math.min(top, report.endpointRows.length)} Endpoints by API-Limit Calls`, limitRows, 'limit');
  lines.push('');
  appendEndpointTable(lines, `Top ${Math.min(top, report.endpointRows.length)} Endpoints by Total Calls`, totalRows, 'total');

  lines.push('');
  return `${lines.join('\n')}\n`;
}

function appendEndpointTable(lines, title, rows, shareColumn) {
  lines.push(`## ${title}`);
  lines.push('');
  lines.push('| Rank | Endpoint | Total calls | Limit calls | Share | Failures | Statuses | Top users | Top apps | Top IPs |');
  lines.push('|---:|---|---:|---:|---:|---:|---|---|---|---|');

  rows.forEach((row, index) => {
    const share = shareColumn === 'total' ? row.totalShare : row.limitShare;
    lines.push([
      index + 1,
      row.endpoint,
      formatInt(row.totalCalls),
      formatInt(row.limitCountingCalls),
      formatPct(share),
      formatInt(row.failureCalls),
      row.statusCodes,
      row.topUsers,
      row.topApps,
      row.topClientIps,
    ].map((value) => String(value).replaceAll('|', '\\|')).join(' | ').replace(/^/, '| ').replace(/$/, ' |'));
  });
}

function toCsv(report) {
  const headers = [
    'endpoint',
    'total_calls',
    'limit_counting_calls',
    'non_limit_calls',
    'failure_calls',
    'failure_rate',
    'limit_share',
    'total_share',
    'api_families',
    'status_codes',
    'top_users',
    'top_apps',
    'top_clients',
    'top_client_ips',
  ];
  const lines = [headers.join(',')];
  for (const row of report.endpointRows) {
    lines.push([
      row.endpoint,
      row.totalCalls,
      row.limitCountingCalls,
      row.nonLimitCalls,
      row.failureCalls,
      row.failureRate.toFixed(6),
      row.limitShare.toFixed(6),
      row.totalShare.toFixed(6),
      row.apiFamilies,
      row.statusCodes,
      row.topUsers,
      row.topApps,
      row.topClients,
      row.topClientIps,
    ].map(csvEscape).join(','));
  }
  return `${lines.join('\n')}\n`;
}

async function writeFileIfRequested(outputPath, contents) {
  if (!outputPath) {
    return;
  }
  await fs.promises.mkdir(path.dirname(path.resolve(outputPath)), { recursive: true });
  await fs.promises.writeFile(outputPath, contents, 'utf8');
}

async function main() {
  const args = parseArgs(process.argv);
  const report = await summarizeUsage(args.input, args);
  const markdown = toMarkdown(report, args.top);

  if (args.markdownOutput) {
    await writeFileIfRequested(args.markdownOutput, markdown);
  } else {
    process.stdout.write(markdown);
  }

  if (args.csvOutput) {
    await writeFileIfRequested(args.csvOutput, toCsv(report));
  }
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
