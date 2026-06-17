const path = require('path');
const NotesService = require('./notesService');
const ConfigManager = require('./configManager');

const SERVER_NAME = 'notes-at-work-copilot';
const SERVER_VERSION = '1.0.0';
const PROTOCOL_VERSION = '2024-11-05';

function textResult(payload) {
  return {
    content: [
      {
        type: 'text',
        text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2)
      }
    ]
  };
}

function toolDefinition(name, description, inputSchema) {
  return {
    name,
    description,
    inputSchema
  };
}

function getToolDefinitions() {
  return [
    toolDefinition(
      'search_notes',
      'Search notes by title, content, headings, tasks, links, commands, and indexed enrichment data.',
      {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query text.'
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 100,
            default: 20,
            description: 'Maximum ranked results to return.'
          }
        },
        required: ['query']
      }
    ),
    toolDefinition(
      'fetch_note',
      'Fetch one note by collection-relative path, slug, or title.',
      {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Collection-relative note path such as data/notes/example.md or notes/example.md.'
          },
          slug: {
            type: 'string',
            description: 'Note slug without the .md extension.'
          },
          title: {
            type: 'string',
            description: 'Exact note title to fetch.'
          }
        },
        anyOf: [
          { required: ['path'] },
          { required: ['slug'] },
          { required: ['title'] }
        ]
      }
    ),
    toolDefinition(
      'add_note',
      'Create a note through the same NotesService path used by the app, updating indexes and search state. Existing explicit slugs can be rejected, uniquely renamed, or updated with revision history.',
      {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'New note title.'
          },
          content: {
            type: 'string',
            default: '',
            description: 'Markdown body without frontmatter.'
          },
          slug: {
            type: 'string',
            description: 'Optional preferred slug. When omitted, the app generates a unique slug from the title.'
          },
          ifExists: {
            type: 'string',
            enum: ['error', 'update', 'create_unique'],
            default: 'error',
            description: 'Behavior when an explicit slug already exists. update routes through updateNote and creates normal revision history.'
          }
        },
        required: ['title']
      }
    )
  ];
}

async function createDefaultNotesService(options = {}) {
  const collectionPath = options.collectionPath || process.env.NOTES_COLLECTION || process.env.NOTES_AT_WORK_COLLECTION;
  const configPath = options.configPath || process.env.NOTES_AT_WORK_CONFIG;
  const configManager = new ConfigManager(configPath || null);

  let collectionPaths;
  if (collectionPath) {
    collectionPaths = configManager.getCollectionPaths(path.resolve(collectionPath));
  } else {
    await configManager.loadConfig();
    const currentCollection = configManager.getCurrentCollection();
    if (currentCollection) {
      collectionPaths = configManager.getCollectionPaths(currentCollection);
    } else {
      const cwd = process.cwd();
      collectionPaths = configManager.getCollectionPaths(cwd);
    }
  }

  const service = new NotesService({
    ...collectionPaths,
    enable_search_enrichment: true,
    enable_search_semantics: true
  });
  await service.initialize({ deferHealthCheck: true });
  return service;
}

class NotesMcpServer {
  constructor({ service = null, serviceFactory = createDefaultNotesService } = {}) {
    this.service = service;
    this.serviceFactory = serviceFactory;
  }

  async getService() {
    if (!this.service) {
      this.service = await this.serviceFactory();
    }
    return this.service;
  }

  async handleRequest(message) {
    const { id, method, params = {} } = message || {};

    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params.protocolVersion || PROTOCOL_VERSION,
          capabilities: {
            tools: {}
          },
          serverInfo: {
            name: SERVER_NAME,
            version: SERVER_VERSION
          }
        }
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: getToolDefinitions()
        }
      };
    }

    if (method === 'tools/call') {
      try {
        const result = await this.callTool(params.name, params.arguments || {});
        return { jsonrpc: '2.0', id, result };
      } catch (error) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32000,
            message: error.message || 'Tool call failed'
          }
        };
      }
    }

    if (id === undefined || id === null) {
      return null;
    }

    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32601,
        message: `Method not found: ${method}`
      }
    };
  }

  async callTool(name, args) {
    switch (name) {
      case 'search_notes':
        return this.searchNotes(args);
      case 'fetch_note':
        return this.fetchNote(args);
      case 'add_note':
        return this.addNote(args);
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }

  async searchNotes(args = {}) {
    const query = String(args.query || '').trim();
    if (!query) {
      throw new Error('query is required');
    }

    const limit = Math.min(Math.max(Number(args.limit || 20), 1), 100);
    const service = await this.getService();
    const search = await service.search(query);
    const results = (search.results || []).slice(0, limit);

    return textResult({
      query,
      count: results.length,
      results
    });
  }

  async fetchNote(args = {}) {
    const service = await this.getService();
    const relPath = await this.resolveNoteRelPath(service, args);
    const note = await service.readNote(relPath);
    const slug = path.basename(relPath, '.md');

    return textResult({
      slug,
      path: relPath,
      title: note.metadata && note.metadata.title || slug,
      metadata: note.metadata || {},
      content: note.content || '',
      freshness: note.freshness || null,
      history: await service.listNoteHistory(relPath)
    });
  }

  async addNote(args = {}) {
    const title = String(args.title || '').trim();
    if (!title) {
      throw new Error('title is required');
    }

    const content = typeof args.content === 'string' ? args.content : '';
    const ifExists = args.ifExists || 'error';
    const service = await this.getService();
    const requestedSlug = args.slug ? service.slugManager.slugify(String(args.slug)) : '';

    if (args.slug && !requestedSlug) {
      throw new Error('slug must contain at least one alphanumeric character');
    }

    if (requestedSlug && service.indexManager.titleIndex[requestedSlug]) {
      const existingPath = service.indexManager.titleIndex[requestedSlug];

      if (ifExists === 'update') {
        const updateResult = await service.updateNote(existingPath, content, { saveReason: 'mcp-update' });
        if (updateResult.ok === false) {
          return textResult(updateResult);
        }
        return textResult({
          ok: true,
          action: 'updated',
          slug: requestedSlug,
          path: existingPath,
          currentPath: updateResult.currentPath || existingPath,
          freshness: updateResult.freshness || null,
          history: await service.listNoteHistory(existingPath),
          linkStats: updateResult.linkStats || null
        });
      }

      if (ifExists === 'create_unique') {
        const uniqueSlug = await service.slugManager.ensureUniqueSlug(requestedSlug);
        const created = await service.createNoteWithSlug(title, uniqueSlug, content);
        return textResult({
          ok: true,
          action: 'created',
          slug: created.slug,
          path: created.path,
          currentPath: created.currentPath,
          history: await service.listNoteHistory(created.path),
          linkStats: created.linkStats
        });
      }

      throw new Error(`Note already exists for slug: ${requestedSlug}`);
    }

    const created = requestedSlug
      ? await service.createNoteWithSlug(title, requestedSlug, content)
      : await service.createNote(title, content);

    return textResult({
      ok: true,
      action: 'created',
      slug: created.slug,
      path: created.path,
      currentPath: created.currentPath,
      history: await service.listNoteHistory(created.path),
      linkStats: created.linkStats
    });
  }

  async resolveNoteRelPath(service, args = {}) {
    if (args.path) {
      const requested = String(args.path).replace(/\\/g, '/');
      const normalized = path.posix.normalize(requested);
      if (normalized.startsWith('../') || normalized === '..' || path.isAbsolute(requested)) {
        throw new Error('path must be collection-relative');
      }
      return normalized;
    }

    if (args.slug) {
      const slug = service.slugManager.slugify(String(args.slug));
      if (!slug) {
        throw new Error('slug must contain at least one alphanumeric character');
      }
      const relPath = service.indexManager.titleIndex[slug];
      if (!relPath) {
        throw new Error(`No note found for slug: ${slug}`);
      }
      return relPath;
    }

    if (args.title) {
      const title = String(args.title).trim();
      const match = Object.entries(service.indexManager.searchDocuments || {})
        .find(([, document]) => document && document.title === title);
      if (!match) {
        throw new Error(`No note found for title: ${title}`);
      }
      return match[1].path;
    }

    throw new Error('path, slug, or title is required');
  }
}

module.exports = {
  NotesMcpServer,
  createDefaultNotesService,
  getToolDefinitions
};
