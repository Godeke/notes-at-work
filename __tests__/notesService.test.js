const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;
const { buildSearchEnrichment } = require('../src/searchEnrichmentBuilder');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('NotesService Integration Tests', () => {
  const testBase = path.join(process.cwd(), 'tmp-service-test');
  const notesDir = path.join(testBase, 'notes');
  const indexesDir = path.join(testBase, 'indexes');
  const attachmentsDir = path.join(testBase, 'attachments');
  const historyDir = path.join(testBase, 'history');
  
  let service;

  beforeEach(async () => {
    // Clean up and create fresh test directories
    try { await fs.rm(testBase, { recursive: true, force: true }); } catch(e) {}
    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(indexesDir, { recursive: true });
    await fs.mkdir(attachmentsDir, { recursive: true });
    await fs.mkdir(historyDir, { recursive: true });
    
    service = new NotesService({
      notes_directory: notesDir,
      indexes_directory: indexesDir,
      attachments_directory: attachmentsDir,
      history_directory: historyDir
    });
    
    await service.initialize();
  });

  afterEach(async () => {
    try { await fs.rm(testBase, { recursive: true, force: true }); } catch(e) {}
  });

  describe('Note Creation', () => {
    test('creates note with auto-generated slug', async () => {
      const result = await service.createNote('My Test Note', 'This is test content.');
      
      expect(result.slug).toBe('my-test-note');
      expect(result.path).toMatch(/my-test-note\.md$/);
      expect(result.linkStats).toBeDefined();
      
      // Verify file was created
      const noteContent = await service.readNote(result.path);
      expect(noteContent.content).toContain('This is test content.');
      expect(noteContent.metadata.title).toBe('My Test Note');
    });

    test('creates note with specific slug', async () => {
      const result = await service.createNoteWithSlug('Custom Title', 'custom-slug', 'Custom content.');
      
      expect(result.slug).toBe('custom-slug');
      expect(result.path).toMatch(/custom-slug\.md$/);
      
      // Verify indexes were updated
      const state = service._getInternalState();
      expect(state.titleIndex['custom-slug']).toBeDefined();
      expect(state.contentIndex['custom']).toContain(result.path);
      expect(state.noteFreshness['custom-slug']).toEqual(
        expect.objectContaining({
          mtimeMs: expect.any(Number),
          size: expect.any(Number)
        })
      );
    });

    test('handles duplicate titles with unique slugs', async () => {
      await service.createNote('Same Title', 'Content 1');
      const result2 = await service.createNote('Same Title', 'Content 2');
      
      expect(result2.slug).not.toBe('same-title');
      expect(result2.slug).toMatch(/same-title-\d+/);
    });
  });

  describe('Note Updates', () => {
    test('updates note content and indexes', async () => {
      const created = await service.createNote('Update Test', 'Original content');
      
      const updated = await service.updateNote(created.path, 'Updated content with new keywords');
      
      expect(updated.ok).toBe(true);
      
      // Verify content was updated
      const note = await service.readNote(created.path);
      expect(note.content).toContain('Updated content with new keywords');
      
      // Verify indexes were updated
      const state = service._getInternalState();
      expect(state.contentIndex['keywords']).toContain(created.path);
      expect(state.contentIndex['original']).toBeUndefined(); // Key should not exist since no files contain 'original' anymore
    });

    test('coalesces frequent autosave revisions but preserves explicit saves', async () => {
      const created = await service.createNote('Autosave Revision Noise', 'Original content');

      await service.updateNote(created.path, 'First autosave content', { saveReason: 'autosave' });
      await service.updateNote(created.path, 'Second autosave content', { saveReason: 'autosave' });

      let history = await service.listNoteHistory(created.path);
      expect(history).toHaveLength(1);
      expect(history[0].reason).toBe('autosave');

      await service.updateNote(created.path, 'Manual save content', { saveReason: 'manual' });

      history = await service.listNoteHistory(created.path);
      expect(history).toHaveLength(2);
      expect(history[0].reason).toBe('manual');
    });

    test('tracks per-note tokens and removes only stale tokens on update', async () => {
      const created = await service.createNote('Incremental Update Test', 'alpha beta');

      let state = service._getInternalState();
      expect(state.noteTokens[created.slug]).toEqual(expect.arrayContaining(['incremental', 'update', 'test', 'alpha', 'beta']));
      expect(state.contentIndex['alpha']).toContain(created.path);
      expect(state.contentIndex['beta']).toContain(created.path);

      await service.updateNote(created.path, 'alpha gamma');

      state = service._getInternalState();
      expect(state.noteTokens[created.slug]).toEqual(expect.arrayContaining(['incremental', 'update', 'test', 'alpha', 'gamma']));
      expect(state.noteTokens[created.slug]).not.toContain('beta');
      expect(state.contentIndex['alpha']).toContain(created.path);
      expect(state.contentIndex['gamma']).toContain(created.path);
      expect(state.contentIndex['beta']).toBeUndefined();
      expect(state.noteFreshness[created.slug]).toEqual(
        expect.objectContaining({
          mtimeMs: expect.any(Number),
          size: expect.any(Number)
        })
      );
    });

    test('preserves metadata during updates', async () => {
      const created = await service.createNote('Metadata Test', 'Original');
      
      // Read the original to verify metadata
      const original = await service.readNote(created.path);
      expect(original.metadata.title).toBe('Metadata Test');
      expect(original.metadata.created_at).toBeDefined();
      
      await service.updateNote(created.path, 'Updated content');
      
      const updated = await service.readNote(created.path);
      expect(updated.metadata.title).toBe('Metadata Test');
      expect(updated.metadata.created_at).toBeDefined();
      expect(updated.metadata.updated_at).not.toBe(original.metadata.updated_at);
      expect(new Date(updated.metadata.updated_at) > new Date(original.metadata.updated_at)).toBe(true);
    });

    test('stores revisions only when note content actually changes', async () => {
      const created = await service.createNote('History Test', 'Original content');

      let history = await service.listNoteHistory(created.path);
      expect(history).toEqual([]);

      await service.updateNote(created.path, 'Updated content once');
      history = await service.listNoteHistory(created.path);
      expect(history).toHaveLength(1);
      expect(history[0]).toEqual(
        expect.objectContaining({
          reason: 'update',
          title: 'History Test'
        })
      );

      const revision = await service.readNoteRevision(created.path, history[0].revisionId);
      expect(revision.content).toContain('Original content');

      await service.updateNote(created.path, 'Updated content once');
      history = await service.listNoteHistory(created.path);
      expect(history).toHaveLength(1);
    });

    test('rejects stale saves with a structured conflict result instead of overwriting disk content', async () => {
      const created = await service.createNote('Conflict Test', 'Version one');
      const opened = await service.readNote(created.path);
      const fullPath = path.join(service.collectionRoot, created.path);

      await new Promise(resolve => setTimeout(resolve, 20));
      await service.fileManager.updateNote(fullPath, 'Disk version');

      const result = await service.updateNote(created.path, 'Editor version', {
        expectedFreshness: opened.freshness
      });

      expect(result.ok).toBe(false);
      expect(result.conflict).toBe(true);
      expect(result.code).toBe('save-conflict');
      expect(result.currentPath).toBe(created.path);
      expect(result.diskNote.content).toBe('Disk version');

      const note = await service.readNote(created.path);
      expect(note.content).toBe('Disk version');
    });

    test('restores a prior revision and snapshots the pre-restore state', async () => {
      const created = await service.createNote('Restore Test', 'Version one');
      await service.updateNote(created.path, 'Version two');
      await service.updateNote(created.path, 'Version three');

      const historyBeforeRestore = await service.listNoteHistory(created.path);
      expect(historyBeforeRestore).toHaveLength(2);

      const oldestRevision = historyBeforeRestore[historyBeforeRestore.length - 1];
      const restored = await service.restoreNoteRevision(created.path, oldestRevision.revisionId);
      expect(restored.ok).toBe(true);

      const note = await service.readNote(created.path);
      expect(note.content).toContain('Version one');

      const historyAfterRestore = await service.listNoteHistory(created.path);
      expect(historyAfterRestore).toHaveLength(3);
      expect(historyAfterRestore[0].reason).toBe('restore-backup');

      const backupRevision = await service.readNoteRevision(created.path, historyAfterRestore[0].revisionId);
      expect(backupRevision.content).toContain('Version three');
    });

    test('builds and updates the virtual incomplete tasks note', async () => {
      const note = await service.createNoteWithSlug(
        'Task Source',
        'task-source',
        '- [ ] first item\n- [x] done item\n- [ ] second item'
      );

      const list = await service.listNotes();
      expect(list.notes[0]).toEqual(
        expect.objectContaining({
          path: '__virtual__/incomplete-tasks.md',
          title: 'Incomplete Tasks',
          virtual: true
        })
      );

      const virtualNote = await service.readNote('__virtual__/incomplete-tasks.md');
      expect(virtualNote.metadata.title).toBe('Incomplete Tasks');
      expect(virtualNote.content).toContain('## [[task-source]]');
      expect(virtualNote.content).toContain('- [ ] first item');
      expect(virtualNote.content).toContain('- [ ] second item');
      expect(virtualNote.content).not.toContain('done item');

      const toggled = await service.toggleTask(note.path, virtualNote.virtual.taskRefs[0].line, true);
      expect(toggled.ok).toBe(true);
      expect(toggled.note.content).not.toContain('first item');
      expect(toggled.note.content).toContain('second item');

      const source = await service.readNote(note.path);
      expect(source.content).toContain('- [x] first item');
    });

    test('lists notes by most recently edited first after the virtual note and pinned home note', async () => {
      await service.createNoteWithSlug('Home', 'home', 'welcome');
      await new Promise(resolve => setTimeout(resolve, 20));
      const first = await service.createNoteWithSlug('First', 'first', 'alpha');
      await new Promise(resolve => setTimeout(resolve, 20));
      const second = await service.createNoteWithSlug('Second', 'second', 'beta');
      await new Promise(resolve => setTimeout(resolve, 20));
      await service.updateNote(first.path, 'alpha updated');

      const list = await service.listNotes();
      const slugs = list.notes.map(note => note.slug);

      expect(slugs[0]).toBe('__incomplete-tasks__');
      expect(slugs[1]).toBe('home');
      expect(slugs.indexOf('first')).toBeLessThan(slugs.indexOf('second'));
    });
  });

  describe('Note Deletion', () => {
    test('deletes note and updates indexes', async () => {
      const created = await service.createNote('Delete Test', 'Content to delete');
      
      // Verify note exists
      expect(await service.readNote(created.path)).toBeDefined();
      
      const result = await service.deleteNote(created.path);
      expect(result.ok).toBe(true);
      
      // Verify file was deleted
      const fullPath = path.join(service.collectionRoot, created.path);
      await expect(fs.access(fullPath)).rejects.toThrow();
      
      // Verify indexes were updated
      const state = service._getInternalState();
      expect(state.titleIndex[created.slug]).toBeUndefined();
    });

    test('deletes note token metadata and token buckets for deleted note', async () => {
      const created = await service.createNote('Delete Tokens Test', 'orphan-token shared-token');
      await service.createNote('Shared Tokens Test', 'shared-token');

      let state = service._getInternalState();
      expect(state.noteTokens[created.slug]).toEqual(expect.arrayContaining(['orphan', 'token', 'shared']));

      const result = await service.deleteNote(created.path);
      expect(result.ok).toBe(true);

      state = service._getInternalState();
      expect(state.noteTokens[created.slug]).toBeUndefined();
      expect(state.contentIndex['orphan']).toBeUndefined();
      expect(state.contentIndex['shared']).toBeDefined();
      expect(state.contentIndex['token']).toBeDefined();
    });

    test('creates a delete revision and lists deleted notes for recovery', async () => {
      const created = await service.createNote('Trash Test', 'Content to recover');

      const result = await service.deleteNote(created.path);
      expect(result.ok).toBe(true);
      expect(result.deletedRevision).toEqual(expect.objectContaining({
        reason: 'delete',
        content: expect.stringContaining('Content to recover')
      }));

      const deletedNotes = await service.listDeletedNotes();
      expect(deletedNotes).toHaveLength(1);
      expect(deletedNotes[0]).toEqual(expect.objectContaining({
        path: created.path,
        title: 'Trash Test',
        revisionId: result.deletedRevision.revisionId
      }));

      const restore = await service.restoreNoteRevision(created.path, result.deletedRevision.revisionId);
      expect(restore.ok).toBe(true);

      const restored = await service.readNote(created.path);
      expect(restored.content).toContain('Content to recover');
      await expect(service.listDeletedNotes()).resolves.toEqual([]);
    });

    test('cleans up deleted note history after retention expires', async () => {
      service = new NotesService({
        notes_directory: notesDir,
        indexes_directory: indexesDir,
        attachments_directory: attachmentsDir,
        history_directory: historyDir,
        deleted_note_retention_ms: 1000
      });
      await service.initialize();

      const created = await service.createNote('Old Trash Test', 'Old content');
      await service.deleteNote(created.path);

      const cleanup = await service.cleanupDeletedNotes({
        now: new Date(Date.now() + 2000)
      });

      expect(cleanup.ok).toBe(true);
      expect(cleanup.removedCount).toBe(1);
      await expect(service.listDeletedNotes({ cleanup: false })).resolves.toEqual([]);
    });
  });

  describe('Link Graph Management', () => {
    test('builds link graph correctly', async () => {
      const note1 = await service.createNoteWithSlug('First Note', 'note-1', 'This is the first note.');
      const note2 = await service.createNoteWithSlug('Second Note', 'note-2', 'This links to [[note-1]] and mentions it.');
      const note3 = await service.createNoteWithSlug('Third Note', 'note-3', 'This also links to [[note-1]] for testing.');
      
      const linkStats = service.getLinkStats();
      
      // note-1 should have 2 inbound links
      expect(linkStats['note-1'].inbound).toBe(2);
      expect(linkStats['note-1'].inboundFrom).toContain('note-2');
      expect(linkStats['note-1'].inboundFrom).toContain('note-3');
      
      // note-2 should have 1 outbound link
      expect(linkStats['note-2'].outbound).toBe(1);
      expect(linkStats['note-2'].outboundTo).toContain('note-1');
      
      // note-3 should have 1 outbound link
      expect(linkStats['note-3'].outbound).toBe(1);
      expect(linkStats['note-3'].outboundTo).toContain('note-1');
    });

    test('updates link graph when note content changes', async () => {
      const note1 = await service.createNoteWithSlug('Target Note', 'target', 'Target content.');
      const note2 = await service.createNoteWithSlug('Linking Note', 'linker', 'This links to [[target]].');
      
      let linkStats = service.getLinkStats();
      expect(linkStats['target'].inbound).toBe(1);
      
      // Update note2 to remove the link
      await service.updateNote(note2.path, 'This no longer links anywhere.');
      
      linkStats = service.getLinkStats();
      expect(linkStats['target'].inbound).toBe(0);
      expect(linkStats['linker'].outbound).toBe(0);
    });

    test('maintains link graph consistency when notes are deleted', async () => {
      const note1 = await service.createNoteWithSlug('Target Note', 'target', 'Target content.');
      const note2 = await service.createNoteWithSlug('Linking Note', 'linker', 'This links to [[target]].');
      
      let linkStats = service.getLinkStats();
      expect(linkStats['target'].inbound).toBe(1);
      expect(linkStats['linker'].outbound).toBe(1);
      
      // Delete the linking note
      await service.deleteNote(note2.path);
      
      linkStats = service.getLinkStats();
      expect(linkStats['target'].inbound).toBe(0);
      expect(linkStats['linker']).toBeUndefined();
    });
  });

  describe('Search Functionality', () => {
    beforeEach(async () => {
      await service.createNoteWithSlug('Project Alpha', 'project-alpha', 'This is about the alpha project with deadlines.');
      await service.createNoteWithSlug('Meeting Notes', 'meeting-notes', 'Sprint planning for the project discussed deadlines.');
      await service.createNoteWithSlug('Random Thoughts', 'random', 'Some thoughts about life and happiness.');
    });

    test('searches by title', async () => {
      const results = await service.search('project');
      
      expect(results.titleMatches).toContain('notes/project-alpha.md');
      expect(results.contentMatches).toContain('notes/meeting-notes.md');
    });

    test('searches by content', async () => {
      const results = await service.search('deadlines');
      
      // Both notes contain "deadlines"
      expect(results.contentMatches.length).toBeGreaterThanOrEqual(2);
      expect(results.contentMatches).toContain('notes/project-alpha.md');
      expect(results.contentMatches).toContain('notes/meeting-notes.md');
    });

    test('returns empty results for non-existent terms', async () => {
      const results = await service.search('nonexistent');
      
      expect(results.titleMatches).toHaveLength(0);
      expect(results.contentMatches).toHaveLength(0);
    });

    test('matches terms split across title and body', async () => {
      const results = await service.search('alpha deadlines');

      expect(results.results[0]).toEqual(
        expect.objectContaining({
          path: 'notes/project-alpha.md'
        })
      );
    });

    test('searches headings, tasks, and links through structured search documents', async () => {
      await service.createNoteWithSlug(
        'Ops Runbook',
        'ops-runbook',
        '# Deploy Checklist\n- [ ] verify backup\nSee [[project-alpha]] before deploy.'
      );

      const headingResults = await service.search('deploy checklist');
      const taskResults = await service.search('verify backup');
      const linkResults = await service.search('project alpha');

      expect(headingResults.results.some(result => result.path === 'notes/ops-runbook.md')).toBe(true);
      expect(taskResults.results.some(result => result.path === 'notes/ops-runbook.md')).toBe(true);
      expect(linkResults.results.some(result => result.path === 'notes/ops-runbook.md')).toBe(true);
    });

    test('prefers exact identifier and command matches over prose partial matches', async () => {
      await service.createNoteWithSlug(
        'SQL View',
        'sql-view',
        '```sql\nselect PolicyProspectGuid from Policy.PolicyProspect;\n```'
      );
      await service.createNoteWithSlug(
        'Prose Mention',
        'prose-mention',
        'This note mentions policy prospect guidance in prose.'
      );

      const identifierResults = await service.search('PolicyProspectGuid');
      expect(identifierResults.results[0].path).toBe('notes/sql-view.md');

      await service.createNoteWithSlug(
        'Deploy Command',
        'deploy-command',
        '$ sf deploy metadata --target-org prod'
      );
      await service.createNoteWithSlug(
        'Deploy Reminder',
        'deploy-reminder',
        'Remember the target org before you deploy.'
      );

      const commandResults = await service.search('--target-org');
      expect(commandResults.results[0].path).toBe('notes/deploy-command.md');
    });
  });

  describe('Search Enrichment', () => {
    test('save updates deterministic search state before enrichment completes', async () => {
      const pending = deferred();
      const enrichedService = new NotesService({
        notes_directory: notesDir,
        indexes_directory: indexesDir,
        attachments_directory: attachmentsDir,
        enable_search_enrichment: true,
        search_enrichment_runner: jest.fn(() => pending.promise)
      });
      await enrichedService.initialize();

      const created = await enrichedService.createNoteWithSlug('Alpha Plan', 'alpha-plan', 'Delivery deadlines live here.');
      const searchResults = await enrichedService.search('alpha deadlines');
      const stateBeforeFlush = enrichedService._getInternalState();

      expect(searchResults.results[0].path).toBe('notes/alpha-plan.md');
      expect(stateBeforeFlush.searchEnrichment['alpha-plan']).toBeUndefined();

      pending.resolve({ summary: 'Delivery deadlines live here.' });
      await enrichedService._flushSearchEnrichmentQueue();

      const stateAfterFlush = enrichedService._getInternalState();
      expect(stateAfterFlush.searchEnrichment['alpha-plan']).toEqual(
        expect.objectContaining({ summary: 'Delivery deadlines live here.' })
      );
    });

    test('worker failure does not break note save or search', async () => {
      const enrichedService = new NotesService({
        notes_directory: notesDir,
        indexes_directory: indexesDir,
        attachments_directory: attachmentsDir,
        enable_search_enrichment: true,
        search_enrichment_runner: jest.fn(async () => {
          throw new Error('runner failed');
        })
      });
      await enrichedService.initialize();

      const created = await enrichedService.createNoteWithSlug('Failure Note', 'failure-note', 'Search should still work.');
      await enrichedService._flushSearchEnrichmentQueue();

      const searchResults = await enrichedService.search('failure search');
      expect(searchResults.results[0].path).toBe(created.path);
      expect(enrichedService._getInternalState().searchEnrichment['failure-note']).toBeUndefined();
    });

    test('code-heavy notes skip broad summaries', async () => {
      const enrichedService = new NotesService({
        notes_directory: notesDir,
        indexes_directory: indexesDir,
        attachments_directory: attachmentsDir,
        enable_search_enrichment: true,
        search_enrichment_runner: jest.fn(async (job) => buildSearchEnrichment(job))
      });
      await enrichedService.initialize();

      await enrichedService.createNoteWithSlug(
        'SQL View',
        'sql-view',
        '```sql\nselect PolicyProspectGuid from Policy.PolicyProspect;\n```'
      );
      await enrichedService._flushSearchEnrichmentQueue();

      expect(enrichedService._getInternalState().searchEnrichment['sql-view']).toEqual(
        expect.objectContaining({
          summary: null,
          noteType: 'code'
        })
      );
    });
  });

  describe('Attachment Management', () => {
    test('saves and lists attachments', async () => {
      const note = await service.createNote('Attachment Test', 'Content with attachments.');
      
      // Create a simple test file buffer
      const testContent = 'This is a test file content';
      const buffer = Buffer.from(testContent, 'utf8');
      
      const attachment = await service.saveAttachment(note.path, 'test.txt', buffer);
      
      expect(attachment.path).toMatch(/test\.txt$/);
      expect(attachment.fileUrl).toMatch(/file:\/\/\//);
      
      // List attachments
      const attachments = await service.listAttachments(note.path);
      expect(attachments).toHaveLength(1);
      expect(attachments[0].name).toBe('test.txt');
    });

    test('rejects oversized attachments', async () => {
      const note = await service.createNote('Size Test', 'Content.');
      
      // Create a buffer larger than 5MB
      const largeBuffer = Buffer.alloc(6 * 1024 * 1024, 'a');
      
      await expect(service.saveAttachment(note.path, 'large.txt', largeBuffer))
        .rejects.toThrow('File too large');
    });
  });

  describe('External File Change Handling', () => {
    test('handles external file additions', async () => {
      // Manually create a file
      const filePath = path.join(notesDir, 'external.md');
      await fs.writeFile(filePath, '---\ntitle: External Note\n---\nExternally created content.');
      
      const result = await service.handleExternalFileChange(filePath, 'add');
      
      expect(result.updated).toBe(true);
      expect(result.linkStats).toBeDefined();
      
      // Verify it's in the index
      const state = service._getInternalState();
      expect(state.titleIndex['external']).toBeDefined();
      expect(state.noteFreshness['external']).toEqual(
        expect.objectContaining({
          mtimeMs: expect.any(Number),
          size: expect.any(Number)
        })
      );
    });

    test('skips external change processing when freshness metadata is unchanged', async () => {
      const note = await service.createNote('Skip Test', 'Stable content.');
      const fullPath = path.join(service.collectionRoot, note.path);
      const readSpy = jest.spyOn(service.fileManager, 'readNote');

      const result = await service.handleExternalFileChange(fullPath, 'change');

      expect(result).toEqual({
        skipped: true,
        reason: 'unchanged-freshness'
      });
      expect(readSpy).not.toHaveBeenCalled();

      readSpy.mockRestore();
    });

    test('reprocesses external changes when file metadata changes', async () => {
      const note = await service.createNote('External Update', 'alpha');
      const fullPath = path.join(service.collectionRoot, note.path);

      await fs.writeFile(
        fullPath,
        '---\ntitle: External Update\ncreated_at: 2026-01-01T00:00:00.000Z\nupdated_at: 2026-01-01T00:00:00.000Z\n---\nalpha beta',
        'utf8'
      );

      const result = await service.handleExternalFileChange(fullPath, 'change');

      expect(result.updated).toBe(true);
      expect(result.linkStats).toBeDefined();
      expect(service._getInternalState().contentIndex['beta']).toContain(note.path);
    });

    test('skips harmless rewrites when content hashing is enabled', async () => {
      const hashedService = new NotesService({
        notes_directory: notesDir,
        indexes_directory: indexesDir,
        attachments_directory: attachmentsDir,
        enable_content_hashing: true
      });
      await hashedService.initialize();

      const note = await hashedService.createNote('Hash Test', 'Stable content.');
      const fullPath = path.join(hashedService.collectionRoot, note.path);
      const originalFreshness = hashedService._getInternalState().noteFreshness[note.slug];
      const raw = await fs.readFile(fullPath, 'utf8');
      const rewritten = raw.replace(
        /updated_at:\s+\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/,
        'updated_at: 2026-12-31T23:59:59.999Z'
      );

      await fs.writeFile(fullPath, rewritten, 'utf8');

      const result = await hashedService.handleExternalFileChange(fullPath, 'change');
      const nextFreshness = hashedService._getInternalState().noteFreshness[note.slug];

      expect(result).toEqual({
        skipped: true,
        reason: 'unchanged-content-hash'
      });
      expect(nextFreshness.contentHash).toBe(originalFreshness.contentHash);
      expect(nextFreshness.mtimeMs).not.toBe(originalFreshness.mtimeMs);
    });

    test('handles external file deletions', async () => {
      const note = await service.createNote('Will Be Deleted', 'Content.');
      const fullPath = path.join(service.collectionRoot, note.path);
      
      // Verify it exists in index
      let state = service._getInternalState();
      expect(state.titleIndex[note.slug]).toBeDefined();
      
      const result = await service.handleExternalFileChange(fullPath, 'unlink');
      
      expect(result.removed).toBe(true);
      
      // Verify it's removed from index
      state = service._getInternalState();
      expect(state.titleIndex[note.slug]).toBeUndefined();
      expect(state.noteFreshness[note.slug]).toBeUndefined();
    });
  });

  describe('Index Rebuilding', () => {
    test('rebuilds indexes from existing files', async () => {
      // Create some notes
      await service.createNote('Rebuild Test 1', 'Content one with keywords.');
      await service.createNote('Rebuild Test 2', 'Content two with different keywords.');
      
      // Clear indexes manually
      service._getInternalState().titleIndex = {};
      service._getInternalState().contentIndex = {};
      service._getInternalState().linkGraph = { outbound: {}, inbound: {} };
      
      // Rebuild
      await service.rebuildIndexes();
      
      const state = service._getInternalState();
      expect(Object.keys(state.titleIndex)).toHaveLength(2);
      expect(state.contentIndex['keywords']).toHaveLength(2);
      expect(Object.keys(state.noteTokens)).toHaveLength(2);
    });
  });

  describe('Collection Root Paths', () => {
    test('returns collection-relative paths for data/notes collections', async () => {
      const collectionBase = path.join(testBase, 'collection-rooted');
      const rootedService = new NotesService({
        notes_directory: path.join(collectionBase, 'data', 'notes'),
        indexes_directory: path.join(collectionBase, 'data', 'indexes'),
        attachments_directory: path.join(collectionBase, 'data', 'attachments')
      });

      await rootedService.initialize();
      const created = await rootedService.createNote('Scoped Note', 'Content');

      expect(rootedService.collectionRoot).toBe(collectionBase);
      expect(created.path).toBe('data/notes/scoped-note.md');

      const renamed = await rootedService.renameNote(created.path, 'Scoped Note Renamed');
      expect(renamed.newPath).toBe('data/notes/scoped-note-renamed.md');
      expect(renamed.currentPath).toBe('data/notes/scoped-note-renamed.md');

      const attachment = await rootedService.saveAttachment(renamed.newPath, 'doc.txt', Buffer.from('test'));
      expect(attachment.path).toBe('data/attachments/scoped-note-renamed/doc.txt');
    });
  });

  describe('Data Consistency', () => {
    test('maintains consistency between file operations and indexes', async () => {
      const note1 = await service.createNoteWithSlug('Source', 'source', 'Source content.');
      const note2 = await service.createNoteWithSlug('Linker', 'linker', 'Links to [[source]] here.');
      
      // Verify initial state
      let linkStats = service.getLinkStats();
      expect(linkStats['source'].inbound).toBe(1);
      
      // Update the linking note
      await service.updateNote(note2.path, 'Links to [[source]] and adds more content.');
      
      // Should still have the link
      linkStats = service.getLinkStats();
      expect(linkStats['source'].inbound).toBe(1);
      
      // Remove the link
      await service.updateNote(note2.path, 'No longer links anywhere.');
      
      // Should have no links
      linkStats = service.getLinkStats();
      expect(linkStats['source'].inbound).toBe(0);
    });

    test('rename preserves inbound backlinks on the renamed note', async () => {
      const target = await service.createNoteWithSlug('Example', 'example', 'Original note body.');
      const linkerA = await service.createNoteWithSlug('Linker A', 'linker-a', 'Points at [[example]].');
      const linkerB = await service.createNoteWithSlug('Linker B', 'linker-b', 'Also points at [[example]].');

      let linkStats = service.getLinkStats();
      expect(linkStats['example'].inbound).toBe(2);
      expect(linkStats['example'].inboundFrom).toEqual(['linker-a', 'linker-b']);

      const renamed = await service.renameNote(target.path, 'Xample');

      expect(renamed.ok).toBe(true);
      expect(renamed.oldSlug).toBe('example');
      expect(renamed.newSlug).toBe('xample');

      linkStats = service.getLinkStats();
      expect(linkStats['xample'].inbound).toBe(2);
      expect(linkStats['xample'].inboundFrom).toEqual(['linker-a', 'linker-b']);

      const linkerAContent = await service.readNote(linkerA.path);
      const linkerBContent = await service.readNote(linkerB.path);
      expect(linkerAContent.content).toContain('[[xample]]');
      expect(linkerAContent.content).not.toContain('[[example]]');
      expect(linkerBContent.content).toContain('[[xample]]');
      expect(linkerBContent.content).not.toContain('[[example]]');
    });
  });

  describe('LinkStats Validation', () => {
    test('validates valid linkStats', async () => {
      // Create some notes with links
      await service.createNoteWithSlug('Note A', 'note-a', 'Content for note A.');
      await service.createNoteWithSlug('Note B', 'note-b', 'Links to [[note-a]].');
      
      const linkStats = service.getLinkStats();
      const validation = service.validateLinkStats(linkStats);
      
      expect(validation.valid).toBe(true);
      expect(validation.errors).toHaveLength(0);
    });

    test('updateNote validates linkStats before returning', async () => {
      // Create notes with links
      const noteA = await service.createNoteWithSlug('Note A', 'note-a', 'Content for note A.');
      await service.createNoteWithSlug('Note B', 'note-b', 'Links to [[note-a]].');
      
      // Update note-a
      const result = await service.updateNote(noteA.path, 'Updated content for note A.');
      
      // Should return valid linkStats
      expect(result.ok).toBe(true);
      expect(result.linkStats).toBeDefined();
      
      // Verify linkStats are valid
      const validation = service.validateLinkStats(result.linkStats);
      expect(validation.valid).toBe(true);
      expect(validation.errors).toHaveLength(0);
      
      // Verify backlinks are preserved
      expect(result.linkStats['note-a'].inbound).toBe(1);
      expect(result.linkStats['note-a'].inboundFrom).toContain('note-b');
    });

    test('updateNote attempts recovery when validation fails', async () => {
      const noteA = await service.createNoteWithSlug('Note A', 'note-a', 'Content.');
      
      // Mock validateLinkStats to fail once, then succeed after recovery
      const originalValidate = service.validateLinkStats.bind(service);
      let callCount = 0;
      service.validateLinkStats = jest.fn((linkStats) => {
        callCount++;
        if (callCount === 1) {
          // First call (before recovery) - return failure
          return {
            valid: false,
            errors: ['Simulated validation failure']
          };
        } else {
          // Second call (after recovery) - use real validation
          return originalValidate(linkStats);
        }
      });
      
      const result = await service.updateNote(noteA.path, 'Updated content.');
      
      // Should attempt recovery and succeed
      expect(result.ok).toBe(true);
      expect(result.recovered).toBe(true);
      expect(result.linkStats).toBeDefined();
      
      // Verify recovered linkStats are valid
      const validation = originalValidate(result.linkStats);
      expect(validation.valid).toBe(true);
      
      // Restore original method
      service.validateLinkStats = originalValidate;
    });

    test('updateNote returns error when validation fails and recovery fails', async () => {
      const noteA = await service.createNoteWithSlug('Note A', 'note-a', 'Content.');
      
      // Mock validateLinkStats to always fail
      const originalValidate = service.validateLinkStats.bind(service);
      service.validateLinkStats = jest.fn().mockReturnValue({
        valid: false,
        errors: ['Persistent validation failure']
      });
      
      // Mock rebuildIndexes to fail
      const originalRebuild = service.indexManager.rebuildIndexes.bind(service.indexManager);
      service.indexManager.rebuildIndexes = jest.fn().mockRejectedValue(new Error('Rebuild failed'));
      
      const result = await service.updateNote(noteA.path, 'Updated content.');
      
      // Should return error
      expect(result.ok).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.validationErrors).toBeDefined();
      expect(result.recoveryError).toBeDefined();
      
      // Restore original methods
      service.validateLinkStats = originalValidate;
      service.indexManager.rebuildIndexes = originalRebuild;
    });

    test('validates linkStats without providing argument (uses current)', async () => {
      await service.createNoteWithSlug('Test Note', 'test-note', 'Test content.');
      
      const validation = service.validateLinkStats();
      
      expect(validation.valid).toBe(true);
      expect(validation.errors).toHaveLength(0);
    });

    test('detects missing linkStats entries for notes in titleIndex', async () => {
      await service.createNoteWithSlug('Note A', 'note-a', 'Content.');
      
      // Create incomplete linkStats (missing note-a)
      const incompleteLinkStats = {};
      
      const validation = service.validateLinkStats(incompleteLinkStats);
      
      expect(validation.valid).toBe(false);
      expect(validation.errors).toContain('Missing linkStats entry for note: note-a');
    });

    test('detects invalid structure - missing outbound field', async () => {
      await service.createNoteWithSlug('Note A', 'note-a', 'Content.');
      
      const invalidLinkStats = {
        'note-a': {
          // outbound missing
          outboundTo: [],
          inbound: 0,
          inboundFrom: []
        }
      };
      
      const validation = service.validateLinkStats(invalidLinkStats);
      
      expect(validation.valid).toBe(false);
      expect(validation.errors.some(e => e.includes('outbound field is missing or not a number'))).toBe(true);
    });

    test('detects invalid structure - outboundTo not an array', async () => {
      await service.createNoteWithSlug('Note A', 'note-a', 'Content.');
      
      const invalidLinkStats = {
        'note-a': {
          outbound: 0,
          outboundTo: 'not-an-array',
          inbound: 0,
          inboundFrom: []
        }
      };
      
      const validation = service.validateLinkStats(invalidLinkStats);
      
      expect(validation.valid).toBe(false);
      expect(validation.errors.some(e => e.includes('outboundTo field is missing or not an array'))).toBe(true);
    });

    test('detects invalid structure - missing inbound field', async () => {
      await service.createNoteWithSlug('Note A', 'note-a', 'Content.');
      
      const invalidLinkStats = {
        'note-a': {
          outbound: 0,
          outboundTo: [],
          // inbound missing
          inboundFrom: []
        }
      };
      
      const validation = service.validateLinkStats(invalidLinkStats);
      
      expect(validation.valid).toBe(false);
      expect(validation.errors.some(e => e.includes('inbound field is missing or not a number'))).toBe(true);
    });

    test('detects invalid structure - inboundFrom not an array', async () => {
      await service.createNoteWithSlug('Note A', 'note-a', 'Content.');
      
      const invalidLinkStats = {
        'note-a': {
          outbound: 0,
          outboundTo: [],
          inbound: 0,
          inboundFrom: null
        }
      };
      
      const validation = service.validateLinkStats(invalidLinkStats);
      
      expect(validation.valid).toBe(false);
      expect(validation.errors.some(e => e.includes('inboundFrom field is missing or not an array'))).toBe(true);
    });

    test('detects inconsistent outbound count and array length', async () => {
      await service.createNoteWithSlug('Note A', 'note-a', 'Content.');
      
      const invalidLinkStats = {
        'note-a': {
          outbound: 2,  // Says 2 outbound links
          outboundTo: ['note-b'],  // But only 1 in array
          inbound: 0,
          inboundFrom: []
        }
      };
      
      const validation = service.validateLinkStats(invalidLinkStats);
      
      expect(validation.valid).toBe(false);
      expect(validation.errors.some(e => 
        e.includes('outbound count (2) does not match outboundTo array length (1)')
      )).toBe(true);
    });

    test('detects inconsistent inbound count and array length', async () => {
      await service.createNoteWithSlug('Note A', 'note-a', 'Content.');
      
      const invalidLinkStats = {
        'note-a': {
          outbound: 0,
          outboundTo: [],
          inbound: 3,  // Says 3 inbound links
          inboundFrom: ['note-b', 'note-c']  // But only 2 in array
        }
      };
      
      const validation = service.validateLinkStats(invalidLinkStats);
      
      expect(validation.valid).toBe(false);
      expect(validation.errors.some(e => 
        e.includes('inbound count (3) does not match inboundFrom array length (2)')
      )).toBe(true);
    });

    test('detects multiple validation errors at once', async () => {
      await service.createNoteWithSlug('Note A', 'note-a', 'Content.');
      await service.createNoteWithSlug('Note B', 'note-b', 'Content.');
      
      const invalidLinkStats = {
        'note-a': {
          outbound: 2,
          outboundTo: ['note-b'],  // Count mismatch
          inbound: 0,
          inboundFrom: []
        }
        // note-b is missing entirely
      };
      
      const validation = service.validateLinkStats(invalidLinkStats);
      
      expect(validation.valid).toBe(false);
      expect(validation.errors.length).toBeGreaterThanOrEqual(2);
      expect(validation.errors.some(e => e.includes('Missing linkStats entry for note: note-b'))).toBe(true);
      expect(validation.errors.some(e => e.includes('outbound count'))).toBe(true);
    });

    test('validates complex link graph correctly', async () => {
      // Create a complex graph
      await service.createNoteWithSlug('Hub', 'hub', 'Links to [[spoke-1]] and [[spoke-2]].');
      await service.createNoteWithSlug('Spoke 1', 'spoke-1', 'Links back to [[hub]].');
      await service.createNoteWithSlug('Spoke 2', 'spoke-2', 'Links to [[hub]] and [[spoke-1]].');
      
      const linkStats = service.getLinkStats();
      const validation = service.validateLinkStats(linkStats);
      
      expect(validation.valid).toBe(true);
      expect(validation.errors).toHaveLength(0);
      
      // Verify the structure is correct
      expect(linkStats['hub'].outbound).toBe(2);
      expect(linkStats['hub'].inbound).toBe(2);
      expect(linkStats['spoke-1'].outbound).toBe(1);
      expect(linkStats['spoke-1'].inbound).toBe(2);
      expect(linkStats['spoke-2'].outbound).toBe(2);
      expect(linkStats['spoke-2'].inbound).toBe(1);
    });
  });

  describe('Initialize Validation and Repair', () => {
    test('initialize returns a healthy status result for a valid graph', async () => {
      // Create notes with links
      await service.createNoteWithSlug('Note A', 'note-a', 'Content for note A.');
      await service.createNoteWithSlug('Note B', 'note-b', 'Links to [[note-a]].');
      
      // Save indexes
      await service.indexManager.saveIndexes();
      
      // Create a new service instance and initialize
      const newService = new NotesService({
        notes_directory: notesDir,
        indexes_directory: indexesDir,
        attachments_directory: attachmentsDir,
        history_directory: historyDir
      });

      const result = await newService.initialize();

      expect(result).toEqual(
        expect.objectContaining({
          ok: true,
          valid: true,
          rebuilt: false
        })
      );
    });

    test('ensureIndexHealth uses targeted repair first and persists changed repairs', async () => {
      const validateSpy = jest.spyOn(service.indexManager, 'validateLinkGraph')
        .mockReturnValueOnce({ valid: false, errors: ['broken'], warnings: [] })
        .mockReturnValueOnce({ valid: true, errors: [], warnings: [] });
      const repairSpy = jest.spyOn(service.indexManager, 'repairLinkGraphFromValidation')
        .mockResolvedValue({
          changed: true,
          repairedSources: 1,
          duplicateBackTargets: [],
          removedDanglingSources: []
        });
      const saveSpy = jest.spyOn(service.indexManager, 'saveIndexes').mockResolvedValue(undefined);
      const rebuildSpy = jest.spyOn(service, 'rebuildIndexes').mockResolvedValue(undefined);

      const result = await service.ensureIndexHealth({ allowFullRebuild: true });

      expect(result).toEqual(
        expect.objectContaining({
          ok: true,
          valid: true,
          repaired: true,
          rebuilt: false,
          changed: true
        })
      );
      expect(repairSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          valid: false,
          errors: ['broken']
        })
      );
      expect(saveSpy).toHaveBeenCalled();
      expect(rebuildSpy).not.toHaveBeenCalled();

      validateSpy.mockRestore();
      repairSpy.mockRestore();
      saveSpy.mockRestore();
      rebuildSpy.mockRestore();
    });

    test('ensureIndexHealth falls back to full rebuild only when targeted repair is insufficient', async () => {
      const validateSpy = jest.spyOn(service.indexManager, 'validateLinkGraph')
        .mockReturnValueOnce({ valid: false, errors: ['broken'], warnings: [] })
        .mockReturnValueOnce({ valid: false, errors: ['still broken'], warnings: [] })
        .mockReturnValueOnce({ valid: true, errors: [], warnings: [] });
      const repairSpy = jest.spyOn(service.indexManager, 'repairLinkGraphFromValidation')
        .mockResolvedValue({
          changed: false,
          repairedSources: 0,
          duplicateBackTargets: [],
          removedDanglingSources: []
        });
      const rebuildSpy = jest.spyOn(service, 'rebuildIndexes').mockResolvedValue(undefined);

      const result = await service.ensureIndexHealth({ allowFullRebuild: true });

      expect(result).toEqual(
        expect.objectContaining({
          ok: true,
          valid: true,
          rebuilt: true
        })
      );
      expect(repairSpy).toHaveBeenCalled();
      expect(rebuildSpy).toHaveBeenCalled();

      validateSpy.mockRestore();
      repairSpy.mockRestore();
      rebuildSpy.mockRestore();
    });

    test('ensureIndexHealth returns invalid without rebuild when full rebuild is disabled', async () => {
      const validateSpy = jest.spyOn(service.indexManager, 'validateLinkGraph')
        .mockReturnValueOnce({ valid: false, errors: ['broken'], warnings: [] })
        .mockReturnValueOnce({ valid: false, errors: ['still broken'], warnings: [] });
      const repairSpy = jest.spyOn(service.indexManager, 'repairLinkGraphFromValidation')
        .mockResolvedValue({
          changed: false,
          repairedSources: 0,
          duplicateBackTargets: [],
          removedDanglingSources: []
        });
      const rebuildSpy = jest.spyOn(service, 'rebuildIndexes').mockResolvedValue(undefined);

      const result = await service.ensureIndexHealth({ allowFullRebuild: false });

      expect(result).toEqual(
        expect.objectContaining({
          ok: false,
          valid: false,
          rebuilt: false
        })
      );
      expect(repairSpy).toHaveBeenCalled();
      expect(rebuildSpy).not.toHaveBeenCalled();

      validateSpy.mockRestore();
      repairSpy.mockRestore();
      rebuildSpy.mockRestore();
    });

    test('initialize persists structural repairs reported by loadIndexes', async () => {
      const newService = new NotesService({
        notes_directory: notesDir,
        indexes_directory: indexesDir,
        attachments_directory: attachmentsDir,
        history_directory: historyDir
      });
      const loadSpy = jest.spyOn(newService.indexManager, 'loadIndexes').mockResolvedValue({
        repairedFastBacklinks: true,
        repairedSearchIndexes: false
      });
      const saveSpy = jest.spyOn(newService.indexManager, 'saveIndexes').mockResolvedValue(undefined);
      const healthSpy = jest.spyOn(newService, 'ensureIndexHealth').mockResolvedValue({
        ok: true,
        valid: true,
        rebuilt: false
      });

      const result = await newService.initialize();

      expect(saveSpy).toHaveBeenCalled();
      expect(healthSpy).toHaveBeenCalledWith({ allowFullRebuild: true });
      expect(result).toEqual(
        expect.objectContaining({
          ok: true,
          valid: true
        })
      );

      loadSpy.mockRestore();
      saveSpy.mockRestore();
      healthSpy.mockRestore();
    });

    test('initialize handles empty indexes gracefully', async () => {
      // Create a new service with no existing notes
      const emptyService = new NotesService({
        notes_directory: notesDir,
        indexes_directory: indexesDir,
        attachments_directory: attachmentsDir,
        history_directory: historyDir
      });

      const result = await emptyService.initialize();

      expect(result).toEqual(
        expect.objectContaining({
          ok: true,
          valid: true
        })
      );
    });

    test('initialize repairs a corrupted persisted link graph to a valid state', async () => {
      // Create notes with links
      await service.createNoteWithSlug('Note A', 'note-a', 'Content for note A.');
      await service.createNoteWithSlug('Note B', 'note-b', 'Links to [[note-a]].');
      
      // Manually corrupt the link graph before saving
      service.indexManager.backLinks['note-a'] = []; // Remove backlink (corruption)
      await service.indexManager.saveIndexes();
      
      // Create a new service instance and initialize
      const newService = new NotesService({
        notes_directory: notesDir,
        indexes_directory: indexesDir,
        attachments_directory: attachmentsDir,
        history_directory: historyDir
      });

      const result = await newService.initialize();

      expect(result).toEqual(
        expect.objectContaining({
          ok: true,
          valid: true
        })
      );
      
      // Verify the link graph is now correct
      const linkStats = newService.getLinkStats();
      expect(linkStats['note-a'].inbound).toBe(1);
      expect(linkStats['note-a'].inboundFrom).toContain('note-b');
    });
  });
});
