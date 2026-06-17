const path = require('path');
const fs = require('fs').promises;
const NotesService = require('../src/notesService');
const { NotesMcpServer } = require('../src/mcpNotesServer');

function parseToolPayload(result) {
  return JSON.parse(result.content[0].text);
}

describe('NotesMcpServer', () => {
  const testBase = path.join(process.cwd(), 'tmp-mcp-test');
  const notesDir = path.join(testBase, 'data', 'notes');
  const indexesDir = path.join(testBase, 'data', 'indexes');
  const attachmentsDir = path.join(testBase, 'data', 'attachments');
  const historyDir = path.join(testBase, 'data', 'history');

  let service;
  let server;

  beforeEach(async () => {
    await fs.rm(testBase, { recursive: true, force: true });
    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(indexesDir, { recursive: true });
    await fs.mkdir(attachmentsDir, { recursive: true });
    await fs.mkdir(historyDir, { recursive: true });

    service = new NotesService({
      notes_directory: notesDir,
      indexes_directory: indexesDir,
      attachments_directory: attachmentsDir,
      history_directory: historyDir,
      collection_root: testBase,
      enable_search_enrichment: false,
      enable_search_semantics: false
    });
    await service.initialize();
    server = new NotesMcpServer({ service });
  });

  afterEach(async () => {
    await fs.rm(testBase, { recursive: true, force: true });
  });

  test('lists notes MCP tools', async () => {
    const response = await server.handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list'
    });

    expect(response.result.tools.map(tool => tool.name)).toEqual([
      'search_notes',
      'fetch_note',
      'add_note'
    ]);
  });

  test('adds, searches, and fetches notes through service-backed tools', async () => {
    const added = parseToolPayload(await server.callTool('add_note', {
      title: 'MCP Runbook',
      content: '# Deploy\n\nUse sf deploy metadata.'
    }));

    expect(added).toEqual(expect.objectContaining({
      ok: true,
      action: 'created',
      slug: 'mcp-runbook'
    }));

    const search = parseToolPayload(await server.callTool('search_notes', {
      query: 'deploy metadata'
    }));

    expect(search.results[0]).toEqual(expect.objectContaining({
      path: 'data/notes/mcp-runbook.md',
      title: 'MCP Runbook'
    }));

    const fetched = parseToolPayload(await server.callTool('fetch_note', {
      slug: 'mcp-runbook'
    }));

    expect(fetched).toEqual(expect.objectContaining({
      slug: 'mcp-runbook',
      title: 'MCP Runbook',
      content: expect.stringContaining('sf deploy metadata')
    }));
  });

  test('updates existing explicit slug through updateNote and creates revision history', async () => {
    await server.callTool('add_note', {
      title: 'Existing MCP Note',
      slug: 'existing-mcp-note',
      content: 'Original content'
    });

    const updated = parseToolPayload(await server.callTool('add_note', {
      title: 'Existing MCP Note',
      slug: 'existing-mcp-note',
      content: 'Updated content',
      ifExists: 'update'
    }));

    expect(updated).toEqual(expect.objectContaining({
      ok: true,
      action: 'updated',
      slug: 'existing-mcp-note'
    }));
    expect(updated.history).toHaveLength(1);
    expect(updated.history[0]).toEqual(expect.objectContaining({
      reason: 'mcp-update',
      title: 'Existing MCP Note'
    }));

    const fetched = parseToolPayload(await server.callTool('fetch_note', {
      slug: 'existing-mcp-note'
    }));
    expect(fetched.content).toBe('Updated content');
  });

  test('rejects explicit slug collisions by default', async () => {
    await server.callTool('add_note', {
      title: 'Collision',
      slug: 'collision',
      content: 'first'
    });

    await expect(server.callTool('add_note', {
      title: 'Collision',
      slug: 'collision',
      content: 'second'
    })).rejects.toThrow('Note already exists for slug: collision');
  });
});
