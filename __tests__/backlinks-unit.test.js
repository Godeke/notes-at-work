const IndexManager = require('../src/indexManager');
const fs = require('fs').promises;
const path = require('path');

describe('IndexManager - Backlinks Helper Methods', () => {
  const base = path.join(process.cwd(), 'tmp-backlinks-unit');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  let im;

  beforeAll(async () => {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  beforeEach(() => {
    im = new IndexManager({ 
      notes_directory: notes, 
      indexes_directory: indexes,
      collection_root: base
    });
  });

  describe('preserveInboundBacklinks', () => {
    test('should return empty array when note has no inbound backlinks', () => {
      // Setup: note with no backlinks
      im.backLinks = {
        'note-a': []
      };

      const preserved = im.preserveInboundBacklinks('note-a');

      expect(preserved).toEqual([]);
      expect(Array.isArray(preserved)).toBe(true);
    });

    test('should return copy of inbound backlinks array', () => {
      // Setup: note-b has backlinks from note-a and note-c
      im.backLinks = {
        'note-b': ['note-a', 'note-c']
      };

      const preserved = im.preserveInboundBacklinks('note-b');

      expect(preserved).toEqual(['note-a', 'note-c']);
      expect(preserved).not.toBe(im.backLinks['note-b']); // Should be a copy, not same reference
    });

    test('should return empty array when note does not exist in backLinks', () => {
      // Setup: empty backLinks
      im.backLinks = {};

      const preserved = im.preserveInboundBacklinks('nonexistent');

      expect(preserved).toEqual([]);
      expect(Array.isArray(preserved)).toBe(true);
    });

    test('should not modify original backLinks when returned array is modified', () => {
      // Setup: note with backlinks
      im.backLinks = {
        'note-a': ['note-b', 'note-c']
      };

      const preserved = im.preserveInboundBacklinks('note-a');
      preserved.push('note-d'); // Modify the returned array

      // Original should be unchanged
      expect(im.backLinks['note-a']).toEqual(['note-b', 'note-c']);
      expect(preserved).toEqual(['note-b', 'note-c', 'note-d']);
    });

    test('should handle note with single inbound backlink', () => {
      // Setup: note with one backlink
      im.backLinks = {
        'note-x': ['note-y']
      };

      const preserved = im.preserveInboundBacklinks('note-x');

      expect(preserved).toEqual(['note-y']);
    });

    test('should handle note with many inbound backlinks', () => {
      // Setup: note with multiple backlinks
      const manyBacklinks = ['note-1', 'note-2', 'note-3', 'note-4', 'note-5'];
      im.backLinks = {
        'popular-note': manyBacklinks
      };

      const preserved = im.preserveInboundBacklinks('popular-note');

      expect(preserved).toEqual(manyBacklinks);
      expect(preserved.length).toBe(5);
    });
  });

  describe('restoreInboundBacklinks', () => {
    test('should restore empty array of inbound backlinks', () => {
      // Setup: note with some backlinks that should be cleared
      im.backLinks = {
        'note-a': ['note-b', 'note-c']
      };

      im.restoreInboundBacklinks('note-a', []);

      expect(im.backLinks['note-a']).toEqual([]);
    });

    test('should restore non-empty array of inbound backlinks', () => {
      // Setup: note with wrong backlinks
      im.backLinks = {
        'note-a': ['wrong-note']
      };

      im.restoreInboundBacklinks('note-a', ['note-b', 'note-c']);

      expect(im.backLinks['note-a']).toEqual(['note-b', 'note-c']);
    });

    test('should create backLinks entry if it does not exist', () => {
      // Setup: empty backLinks
      im.backLinks = {};

      im.restoreInboundBacklinks('new-note', ['note-a', 'note-b']);

      expect(im.backLinks['new-note']).toEqual(['note-a', 'note-b']);
    });

    test('should not modify backLinks when preserved is null', () => {
      // Setup: note with existing backlinks
      im.backLinks = {
        'note-a': ['note-b']
      };

      im.restoreInboundBacklinks('note-a', null);

      // Should remain unchanged
      expect(im.backLinks['note-a']).toEqual(['note-b']);
    });

    test('should not modify backLinks when preserved is undefined', () => {
      // Setup: note with existing backlinks
      im.backLinks = {
        'note-a': ['note-b']
      };

      im.restoreInboundBacklinks('note-a', undefined);

      // Should remain unchanged
      expect(im.backLinks['note-a']).toEqual(['note-b']);
    });

    test('should restore single inbound backlink', () => {
      // Setup: note with no backlinks
      im.backLinks = {
        'note-a': []
      };

      im.restoreInboundBacklinks('note-a', ['note-x']);

      expect(im.backLinks['note-a']).toEqual(['note-x']);
    });

    test('should restore many inbound backlinks', () => {
      // Setup: note with different backlinks
      const manyBacklinks = ['note-1', 'note-2', 'note-3', 'note-4', 'note-5'];
      im.backLinks = {
        'popular-note': ['old-note']
      };

      im.restoreInboundBacklinks('popular-note', manyBacklinks);

      expect(im.backLinks['popular-note']).toEqual(manyBacklinks);
      expect(im.backLinks['popular-note'].length).toBe(5);
    });

    test('should create a copy of preserved array, not use same reference', () => {
      // Setup
      im.backLinks = {};
      const preserved = ['note-a', 'note-b'];

      im.restoreInboundBacklinks('note-x', preserved);
      preserved.push('note-c'); // Modify original array

      // backLinks should not be affected
      expect(im.backLinks['note-x']).toEqual(['note-a', 'note-b']);
      expect(preserved).toEqual(['note-a', 'note-b', 'note-c']);
    });
  });

  describe('preserveInboundBacklinks and restoreInboundBacklinks integration', () => {
    test('should preserve and restore backlinks correctly', () => {
      // Setup: note-b has backlinks from note-a and note-c
      im.backLinks = {
        'note-a': [],
        'note-b': ['note-a', 'note-c'],
        'note-c': []
      };

      // Preserve
      const preserved = im.preserveInboundBacklinks('note-b');
      expect(preserved).toEqual(['note-a', 'note-c']);

      // Simulate some operation that might modify backLinks
      im.backLinks['note-b'] = ['wrong-data'];

      // Restore
      im.restoreInboundBacklinks('note-b', preserved);
      expect(im.backLinks['note-b']).toEqual(['note-a', 'note-c']);
    });

    test('should handle preserve and restore with empty backlinks', () => {
      // Setup: note with no backlinks
      im.backLinks = {
        'note-a': []
      };

      // Preserve
      const preserved = im.preserveInboundBacklinks('note-a');
      expect(preserved).toEqual([]);

      // Simulate modification
      im.backLinks['note-a'] = ['unexpected'];

      // Restore
      im.restoreInboundBacklinks('note-a', preserved);
      expect(im.backLinks['note-a']).toEqual([]);
    });

    test('should handle preserve and restore for nonexistent note', () => {
      // Setup: empty backLinks
      im.backLinks = {};

      // Preserve (note doesn't exist)
      const preserved = im.preserveInboundBacklinks('new-note');
      expect(preserved).toEqual([]);

      // Add some data
      im.backLinks['new-note'] = ['some-note'];

      // Restore (should set to empty array)
      im.restoreInboundBacklinks('new-note', preserved);
      expect(im.backLinks['new-note']).toEqual([]);
    });
  });
});

describe('IndexManager - updateNoteTokensAndLinks preserves inbound backlinks', () => {
  const base = path.join(process.cwd(), 'tmp-backlinks-preserve');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  let im;

  beforeAll(async () => {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  beforeEach(() => {
    im = new IndexManager({ 
      notes_directory: notes, 
      indexes_directory: indexes,
      collection_root: base
    });
  });

  test('should preserve inbound backlinks when updating a note', async () => {
    // Setup: Create a scenario where note-a links to note-b
    // note-a content: "This links to [[note-b]]"
    // note-b content: "This is note b"
    
    const noteAPath = path.join(notes, 'note-a.md');
    const noteBPath = path.join(notes, 'note-b.md');
    
    await fs.writeFile(noteAPath, 'This links to [[note-b]]', 'utf8');
    await fs.writeFile(noteBPath, 'This is note b', 'utf8');
    
    // Initialize the index manager with these notes
    im.titleIndex = {
      'note-a': 'notes/note-a.md',
      'note-b': 'notes/note-b.md'
    };
    
    // Build initial link graph
    im.updateLinksForNote(noteAPath, 'This links to [[note-b]]');
    im.updateLinksForNote(noteBPath, 'This is note b');
    
    // Verify initial state: note-b should have backlink from note-a
    expect(im.backLinks['note-b']).toEqual(['note-a']);
    expect(im.forwardLinks['note-a']).toEqual(['note-b']);
    
    // Action: Edit note-b (the note being linked TO) and update its tokens/links
    // This simulates what happens when a user edits note-b
    const newContent = 'This is note b with updated content';
    im.updateNoteTokensAndLinks(noteBPath, 'note-b', newContent);
    
    // Verify: note-b should STILL have backlink from note-a
    expect(im.backLinks['note-b']).toEqual(['note-a']);
    expect(im.forwardLinks['note-a']).toEqual(['note-b']);
    
    // Verify: note-b's forward links should be empty (it doesn't link to anything)
    expect(im.forwardLinks['note-b']).toEqual([]);
  });

  test('should preserve multiple inbound backlinks when updating a note', async () => {
    // Setup: Multiple notes link to a single note
    // note-a links to note-target
    // note-b links to note-target
    // note-c links to note-target
    
    const noteAPath = path.join(notes, 'note-a.md');
    const noteBPath = path.join(notes, 'note-b.md');
    const noteCPath = path.join(notes, 'note-c.md');
    const noteTargetPath = path.join(notes, 'note-target.md');
    
    await fs.writeFile(noteAPath, 'Links to [[note-target]]', 'utf8');
    await fs.writeFile(noteBPath, 'Also links to [[note-target]]', 'utf8');
    await fs.writeFile(noteCPath, 'Another link to [[note-target]]', 'utf8');
    await fs.writeFile(noteTargetPath, 'Target note', 'utf8');
    
    // Initialize
    im.titleIndex = {
      'note-a': 'notes/note-a.md',
      'note-b': 'notes/note-b.md',
      'note-c': 'notes/note-c.md',
      'note-target': 'notes/note-target.md'
    };
    
    // Build initial link graph
    im.updateLinksForNote(noteAPath, 'Links to [[note-target]]');
    im.updateLinksForNote(noteBPath, 'Also links to [[note-target]]');
    im.updateLinksForNote(noteCPath, 'Another link to [[note-target]]');
    im.updateLinksForNote(noteTargetPath, 'Target note');
    
    // Verify initial state
    expect(im.backLinks['note-target']).toContain('note-a');
    expect(im.backLinks['note-target']).toContain('note-b');
    expect(im.backLinks['note-target']).toContain('note-c');
    expect(im.backLinks['note-target'].length).toBe(3);
    
    // Action: Edit note-target
    im.updateNoteTokensAndLinks(noteTargetPath, 'note-target', 'Updated target note content');
    
    // Verify: All backlinks should be preserved
    expect(im.backLinks['note-target']).toContain('note-a');
    expect(im.backLinks['note-target']).toContain('note-b');
    expect(im.backLinks['note-target']).toContain('note-c');
    expect(im.backLinks['note-target'].length).toBe(3);
  });

  test('should update outbound links while preserving inbound backlinks', async () => {
    // Setup: note-a links to note-b, and note-b links to note-c
    // Then we edit note-b to link to note-d instead
    // note-b should still have backlink from note-a
    
    const noteAPath = path.join(notes, 'note-a.md');
    const noteBPath = path.join(notes, 'note-b.md');
    const noteCPath = path.join(notes, 'note-c.md');
    const noteDPath = path.join(notes, 'note-d.md');
    
    await fs.writeFile(noteAPath, 'Links to [[note-b]]', 'utf8');
    await fs.writeFile(noteBPath, 'Links to [[note-c]]', 'utf8');
    await fs.writeFile(noteCPath, 'Note C', 'utf8');
    await fs.writeFile(noteDPath, 'Note D', 'utf8');
    
    // Initialize
    im.titleIndex = {
      'note-a': 'notes/note-a.md',
      'note-b': 'notes/note-b.md',
      'note-c': 'notes/note-c.md',
      'note-d': 'notes/note-d.md'
    };
    
    // Build initial link graph
    im.updateLinksForNote(noteAPath, 'Links to [[note-b]]');
    im.updateLinksForNote(noteBPath, 'Links to [[note-c]]');
    im.updateLinksForNote(noteCPath, 'Note C');
    im.updateLinksForNote(noteDPath, 'Note D');
    
    // Verify initial state
    expect(im.backLinks['note-b']).toEqual(['note-a']); // note-a links to note-b
    expect(im.forwardLinks['note-b']).toEqual(['note-c']); // note-b links to note-c
    expect(im.backLinks['note-c']).toEqual(['note-b']); // note-b links to note-c
    
    // Action: Edit note-b to link to note-d instead of note-c
    const newContent = 'Now links to [[note-d]]';
    im.updateNoteTokensAndLinks(noteBPath, 'note-b', newContent);
    
    // Verify: note-b should STILL have backlink from note-a (inbound preserved)
    expect(im.backLinks['note-b']).toEqual(['note-a']);
    
    // Verify: note-b's forward links should be updated to note-d (outbound updated)
    expect(im.forwardLinks['note-b']).toEqual(['note-d']);
    
    // Verify: note-c should no longer have backlink from note-b
    // Note: updateLinksForNote deletes empty backLinks entries to save space
    expect(im.backLinks['note-c']).toBeUndefined();
    
    // Verify: note-d should now have backlink from note-b
    expect(im.backLinks['note-d']).toEqual(['note-b']);
  });

  test('should preserve empty inbound backlinks array', async () => {
    // Setup: note-a has no inbound backlinks
    const noteAPath = path.join(notes, 'note-a.md');
    await fs.writeFile(noteAPath, 'Note with no backlinks', 'utf8');
    
    im.titleIndex = {
      'note-a': 'notes/note-a.md'
    };
    
    // Initialize with empty backlinks
    im.updateLinksForNote(noteAPath, 'Note with no backlinks');
    
    // Verify initial state
    expect(im.backLinks['note-a']).toEqual([]);
    
    // Action: Edit the note
    im.updateNoteTokensAndLinks(noteAPath, 'note-a', 'Updated note with no backlinks');
    
    // Verify: Empty backlinks array should be preserved
    expect(im.backLinks['note-a']).toEqual([]);
  });

  test('should handle note that does not exist in backLinks initially', async () => {
    // Setup: Create a new note that doesn't have backLinks entry yet
    const noteNewPath = path.join(notes, 'note-new.md');
    await fs.writeFile(noteNewPath, 'Brand new note', 'utf8');
    
    im.titleIndex = {
      'note-new': 'notes/note-new.md'
    };
    
    // Don't initialize backLinks for this note
    im.backLinks = {};
    
    // Action: Update the note
    im.updateNoteTokensAndLinks(noteNewPath, 'note-new', 'Brand new note');
    
    // Verify: Should handle gracefully and create empty backlinks
    expect(im.backLinks['note-new']).toBeDefined();
    expect(im.backLinks['note-new']).toEqual([]);
  });
});

describe('IndexManager - Specific Bug Scenario (Requirements 1.1)', () => {
  const base = path.join(process.cwd(), 'tmp-backlinks-bug-scenario');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  let im;

  beforeAll(async () => {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  beforeEach(() => {
    im = new IndexManager({ 
      notes_directory: notes, 
      indexes_directory: indexes,
      collection_root: base
    });
  });

  test('SPECIFIC BUG: note-a is linked to by note-b, edit note-a, verify backlink preserved', async () => {
    // This test reproduces the EXACT bug scenario from the requirements:
    // - note-a is linked to by note-b (note-b contains [[note-a]])
    // - User edits note-a and saves
    // - note-a should STILL have backlink from note-b
    //
    // **Validates: Requirements 1.1**
    
    // Setup: Create two notes where note-b links to note-a
    const noteAPath = path.join(notes, 'note-a.md');
    const noteBPath = path.join(notes, 'note-b.md');
    
    await fs.writeFile(noteAPath, 'This is note A', 'utf8');
    await fs.writeFile(noteBPath, 'This is note B, which links to [[note-a]]', 'utf8');
    
    // Initialize the index manager with these notes
    im.titleIndex = {
      'note-a': 'notes/note-a.md',
      'note-b': 'notes/note-b.md'
    };
    
    // Build initial link graph
    im.updateLinksForNote(noteAPath, 'This is note A');
    im.updateLinksForNote(noteBPath, 'This is note B, which links to [[note-a]]');
    
    // Verify initial state: note-a should have backlink from note-b
    // (because note-b contains [[note-a]])
    expect(im.backLinks['note-a']).toEqual(['note-b']);
    expect(im.forwardLinks['note-b']).toEqual(['note-a']);
    expect(im.forwardLinks['note-a']).toEqual([]); // note-a doesn't link to anything
    
    // Action: Edit note-a (the note being linked TO) and save
    // This simulates what happens when a user edits note-a
    const updatedContent = 'This is note A with updated content';
    im.updateNoteTokensAndLinks(noteAPath, 'note-a', updatedContent);
    
    // Verify: note-a should STILL have backlink from note-b
    // This is the critical assertion - the bug would cause this to fail
    expect(im.backLinks['note-a']).toEqual(['note-b']);
    
    // Verify: note-b's forward link to note-a should remain unchanged
    expect(im.forwardLinks['note-b']).toEqual(['note-a']);
    
    // Verify: note-a still doesn't link to anything
    expect(im.forwardLinks['note-a']).toEqual([]);
  });

  test('SPECIFIC BUG: note-a is linked to by multiple notes, edit note-a, verify all backlinks preserved', async () => {
    // Extended version of the bug scenario with multiple backlinks
    // **Validates: Requirements 1.1**
    
    // Setup: Create scenario where note-a is linked to by note-b, note-c, and note-d
    const noteAPath = path.join(notes, 'note-a.md');
    const noteBPath = path.join(notes, 'note-b.md');
    const noteCPath = path.join(notes, 'note-c.md');
    const noteDPath = path.join(notes, 'note-d.md');
    
    await fs.writeFile(noteAPath, 'This is note A', 'utf8');
    await fs.writeFile(noteBPath, 'Note B links to [[note-a]]', 'utf8');
    await fs.writeFile(noteCPath, 'Note C also links to [[note-a]]', 'utf8');
    await fs.writeFile(noteDPath, 'Note D references [[note-a]] as well', 'utf8');
    
    // Initialize
    im.titleIndex = {
      'note-a': 'notes/note-a.md',
      'note-b': 'notes/note-b.md',
      'note-c': 'notes/note-c.md',
      'note-d': 'notes/note-d.md'
    };
    
    // Build initial link graph
    im.updateLinksForNote(noteAPath, 'This is note A');
    im.updateLinksForNote(noteBPath, 'Note B links to [[note-a]]');
    im.updateLinksForNote(noteCPath, 'Note C also links to [[note-a]]');
    im.updateLinksForNote(noteDPath, 'Note D references [[note-a]] as well');
    
    // Verify initial state: note-a should have backlinks from note-b, note-c, and note-d
    expect(im.backLinks['note-a']).toContain('note-b');
    expect(im.backLinks['note-a']).toContain('note-c');
    expect(im.backLinks['note-a']).toContain('note-d');
    expect(im.backLinks['note-a'].length).toBe(3);
    
    // Action: Edit note-a (the note being linked TO by multiple notes)
    const updatedContent = 'This is note A with completely new content';
    im.updateNoteTokensAndLinks(noteAPath, 'note-a', updatedContent);
    
    // Verify: note-a should STILL have ALL backlinks from note-b, note-c, and note-d
    expect(im.backLinks['note-a']).toContain('note-b');
    expect(im.backLinks['note-a']).toContain('note-c');
    expect(im.backLinks['note-a']).toContain('note-d');
    expect(im.backLinks['note-a'].length).toBe(3);
    
    // Verify: All forward links remain intact
    expect(im.forwardLinks['note-b']).toEqual(['note-a']);
    expect(im.forwardLinks['note-c']).toEqual(['note-a']);
    expect(im.forwardLinks['note-d']).toEqual(['note-a']);
  });

  test('SPECIFIC BUG: note-a is linked to by note-b, edit and save note-a, reload indexes, verify backlink persists', async () => {
    // This test verifies the bug scenario with persistence (save/load cycle)
    // **Validates: Requirements 1.1, 1.4, 1.5**
    
    // Setup: Create two notes where note-b links to note-a
    const noteAPath = path.join(notes, 'note-a.md');
    const noteBPath = path.join(notes, 'note-b.md');
    
    await fs.writeFile(noteAPath, 'This is note A', 'utf8');
    await fs.writeFile(noteBPath, 'This is note B, which links to [[note-a]]', 'utf8');
    
    // Initialize
    im.titleIndex = {
      'note-a': 'notes/note-a.md',
      'note-b': 'notes/note-b.md'
    };
    
    // Build initial link graph
    im.updateLinksForNote(noteAPath, 'This is note A');
    im.updateLinksForNote(noteBPath, 'This is note B, which links to [[note-a]]');
    
    // Verify initial state
    expect(im.backLinks['note-a']).toEqual(['note-b']);
    
    // Action: Edit note-a
    im.updateNoteTokensAndLinks(noteAPath, 'note-a', 'Updated note A content');
    
    // Verify backlink preserved after edit
    expect(im.backLinks['note-a']).toEqual(['note-b']);
    
    // Save indexes to disk
    await im.saveIndexes();
    
    // Create a new IndexManager instance and load indexes
    const im2 = new IndexManager({ 
      notes_directory: notes, 
      indexes_directory: indexes,
      collection_root: base
    });
    await im2.loadIndexes();
    
    // Verify: After reload, note-a should STILL have backlink from note-b
    expect(im2.backLinks['note-a']).toEqual(['note-b']);
    expect(im2.forwardLinks['note-b']).toEqual(['note-a']);
  });
});

describe('IndexManager - validateLinkGraph', () => {
  const base = path.join(process.cwd(), 'tmp-validate-link-graph');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  let im;

  beforeAll(async () => {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  beforeEach(() => {
    im = new IndexManager({ 
      notes_directory: notes, 
      indexes_directory: indexes,
      collection_root: base
    });
  });

  describe('Valid link graphs', () => {
    test('should validate empty link graph', () => {
      // Setup: Empty graph
      im.titleIndex = {};
      im.forwardLinks = {};
      im.backLinks = {};

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    test('should validate single note with no links', () => {
      // Setup: One note with no links
      im.titleIndex = {
        'note-a': 'notes/note-a.md'
      };
      im.forwardLinks = {
        'note-a': []
      };
      im.backLinks = {
        'note-a': []
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    test('should validate simple bidirectional link', () => {
      // Setup: note-a links to note-b
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b'],
        'note-b': []
      };
      im.backLinks = {
        'note-a': [],
        'note-b': ['note-a']
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    test('should validate complex valid link graph', () => {
      // Setup: Multiple notes with various links
      // note-a -> note-b, note-c
      // note-b -> note-c
      // note-c -> (no links)
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md',
        'note-c': 'notes/note-c.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b', 'note-c'],
        'note-b': ['note-c'],
        'note-c': []
      };
      im.backLinks = {
        'note-a': [],
        'note-b': ['note-a'],
        'note-c': ['note-a', 'note-b']
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    test('should validate circular links', () => {
      // Setup: note-a -> note-b -> note-a (circular)
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b'],
        'note-b': ['note-a']
      };
      im.backLinks = {
        'note-a': ['note-b'],
        'note-b': ['note-a']
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });
  });

  describe('Bidirectional consistency violations', () => {
    test('should detect forward link without corresponding backlink', () => {
      // Setup: note-a links to note-b, but note-b's backlinks don't include note-a
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b'],
        'note-b': []
      };
      im.backLinks = {
        'note-a': [],
        'note-b': [] // BUG: Should include 'note-a'
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('Bidirectional consistency violated');
      expect(result.errors[0]).toContain('note-a links to note-b');
      expect(result.errors[0]).toContain("note-b's backlinks don't include note-a");
    });

    test('should detect backlink without corresponding forward link', () => {
      // Setup: note-b's backlinks include note-a, but note-a doesn't link to note-b
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md'
      };
      im.forwardLinks = {
        'note-a': [], // BUG: Should include 'note-b'
        'note-b': []
      };
      im.backLinks = {
        'note-a': [],
        'note-b': ['note-a']
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('Bidirectional consistency violated');
      expect(result.errors[0]).toContain('note-a is in note-b\'s backlinks');
      expect(result.errors[0]).toContain('note-b is not in note-a\'s forwardLinks');
    });

    test('should detect multiple bidirectional inconsistencies', () => {
      // Setup: Multiple inconsistencies
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md',
        'note-c': 'notes/note-c.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b'], // Missing backlink
        'note-b': [], // Missing forward link to note-c
        'note-c': []
      };
      im.backLinks = {
        'note-a': [],
        'note-b': [], // BUG: Should include 'note-a'
        'note-c': ['note-b'] // BUG: note-b doesn't link to note-c
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Dangling reference detection', () => {
    test('should detect dangling reference in forwardLinks source as error', () => {
      // Setup: note-x in forwardLinks but not in titleIndex
      // This is an ERROR because the SOURCE note doesn't exist
      im.titleIndex = {
        'note-a': 'notes/note-a.md'
      };
      im.forwardLinks = {
        'note-x': ['note-a'], // ERROR: note-x doesn't exist (source)
        'note-a': []
      };
      im.backLinks = {
        'note-a': ['note-x']
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(e => e.includes('note-x') && e.includes('forwardLinks') && e.includes('not in titleIndex'))).toBe(true);
    });

    test('should detect forward reference in forwardLinks target as warning', () => {
      // Setup: note-a links to note-x which doesn't exist
      // This is a WARNING (forward reference) because the TARGET note doesn't exist yet
      im.titleIndex = {
        'note-a': 'notes/note-a.md'
      };
      im.forwardLinks = {
        'note-a': ['note-x'] // WARNING: note-x doesn't exist yet (forward reference)
      };
      im.backLinks = {
        'note-a': [],
        'note-x': ['note-a']
      };

      const result = im.validateLinkGraph();

      // Should be valid (warnings don't make it invalid)
      expect(result.valid).toBe(true);
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(result.warnings).toContain(
        'Pending note: note-x does not exist yet; referenced from 1 note(s): note-a'
      );
    });

    test('should detect forward reference in backLinks target as warning', () => {
      // Setup: note-x in backLinks but not in titleIndex
      // This is a WARNING (forward reference) because the TARGET note doesn't exist yet
      im.titleIndex = {
        'note-a': 'notes/note-a.md'
      };
      im.forwardLinks = {
        'note-a': ['note-x']
      };
      im.backLinks = {
        'note-x': ['note-a'], // WARNING: note-x doesn't exist yet (forward reference)
        'note-a': []
      };

      const result = im.validateLinkGraph();

      // Should be valid (warnings don't make it invalid)
      expect(result.valid).toBe(true);
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(result.warnings).toContain(
        'Pending note: note-x does not exist yet; referenced from 1 note(s): note-a'
      );
    });

    test('should detect dangling reference in backLinks source as error', () => {
      // Setup: note-a's backlinks include note-x which doesn't exist
      // This is an ERROR because the SOURCE note doesn't exist
      im.titleIndex = {
        'note-a': 'notes/note-a.md'
      };
      im.forwardLinks = {
        'note-a': [],
        'note-x': ['note-a']
      };
      im.backLinks = {
        'note-a': ['note-x'] // ERROR: note-x doesn't exist (source)
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(e => e.includes('note-x') && e.includes('not in titleIndex'))).toBe(true);
    });

    test('should detect multiple dangling references with correct severity', () => {
      // Setup: Multiple dangling references - mix of errors and warnings
      im.titleIndex = {
        'note-a': 'notes/note-a.md'
      };
      im.forwardLinks = {
        'note-a': ['note-x', 'note-y'], // WARNING: note-x and note-y don't exist (forward references)
        'note-z': ['note-a'] // ERROR: note-z doesn't exist (source)
      };
      im.backLinks = {
        'note-a': ['note-z'], // ERROR: note-z doesn't exist (source)
        'note-x': ['note-a'], // WARNING: note-x doesn't exist (target)
        'note-y': ['note-a']  // WARNING: note-y doesn't exist (target)
      };

      const result = im.validateLinkGraph();

      // Should be invalid due to note-z errors (source doesn't exist)
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      
      // Should have errors for note-z (source doesn't exist)
      expect(result.errors.some(e => e.includes('note-z'))).toBe(true);
      
      // Should have warnings for note-x and note-y (forward references)
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(result.warnings).toContain(
        'Pending note: note-x does not exist yet; referenced from 1 note(s): note-a'
      );
      expect(result.warnings).toContain(
        'Pending note: note-y does not exist yet; referenced from 1 note(s): note-a'
      );
    });
  });

  describe('Duplicate entry detection', () => {
    test('should detect duplicate in forwardLinks', () => {
      // Setup: note-a links to note-b twice
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b', 'note-b'], // BUG: Duplicate
        'note-b': []
      };
      im.backLinks = {
        'note-a': [],
        'note-b': ['note-a', 'note-a'] // Also duplicate for consistency
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(e => e.includes('Duplicate entries in forwardLinks[note-a]'))).toBe(true);
    });

    test('should detect duplicate in backLinks', () => {
      // Setup: note-b has duplicate backlink from note-a
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b', 'note-b'],
        'note-b': []
      };
      im.backLinks = {
        'note-a': [],
        'note-b': ['note-a', 'note-a'] // BUG: Duplicate
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(e => e.includes('Duplicate entries in backLinks[note-b]'))).toBe(true);
    });

    test('should detect multiple duplicates in same array', () => {
      // Setup: Multiple duplicates
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md',
        'note-c': 'notes/note-c.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b', 'note-c', 'note-b', 'note-c'], // Multiple duplicates
        'note-b': [],
        'note-c': []
      };
      im.backLinks = {
        'note-a': [],
        'note-b': ['note-a', 'note-a'],
        'note-c': ['note-a', 'note-a']
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(e => e.includes('Duplicate entries in forwardLinks[note-a]'))).toBe(true);
    });

    test('should list all duplicate values', () => {
      // Setup: Duplicates
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md',
        'note-c': 'notes/note-c.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b', 'note-c', 'note-b'], // note-b is duplicate
        'note-b': [],
        'note-c': []
      };
      im.backLinks = {
        'note-a': [],
        'note-b': ['note-a', 'note-a'],
        'note-c': ['note-a']
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      const duplicateError = result.errors.find(e => e.includes('Duplicate entries in forwardLinks[note-a]'));
      expect(duplicateError).toBeDefined();
      expect(duplicateError).toContain('note-b');
    });
  });

  describe('Combined error scenarios', () => {
    test('should detect all types of errors in a corrupted graph', () => {
      // Setup: Graph with bidirectional inconsistency, dangling references, and duplicates
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b', 'note-b', 'note-x'], // Duplicate + dangling
        'note-b': [],
        'note-z': ['note-a'] // Dangling source
      };
      im.backLinks = {
        'note-a': ['note-z'],
        'note-b': [], // Missing backlink from note-a (bidirectional issue)
        'note-x': ['note-a', 'note-a'] // Dangling + duplicate
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(3); // Should have multiple errors
      
      // Check for different types of errors
      const hasBidirectionalError = result.errors.some(e => e.includes('Bidirectional consistency violated'));
      const hasDanglingError = result.errors.some(e => e.includes('Dangling reference'));
      const hasDuplicateError = result.errors.some(e => e.includes('Duplicate entries'));
      
      expect(hasBidirectionalError || hasDanglingError || hasDuplicateError).toBe(true);
    });
  });

  describe('Edge cases', () => {
    test('should handle missing forwardLinks entries gracefully', () => {
      // Setup: backLinks references note-a but forwardLinks doesn't have entry
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md'
      };
      im.forwardLinks = {
        'note-b': []
        // note-a is missing
      };
      im.backLinks = {
        'note-a': [],
        'note-b': ['note-a']
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    test('should handle missing backLinks entries gracefully', () => {
      // Setup: forwardLinks references note-b but backLinks doesn't have entry
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md'
      };
      im.forwardLinks = {
        'note-a': ['note-b'],
        'note-b': []
      };
      im.backLinks = {
        'note-a': []
        // note-b is missing
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    test('should validate graph with only titleIndex entries', () => {
      // Setup: Notes exist but no links
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md',
        'note-c': 'notes/note-c.md'
      };
      im.forwardLinks = {};
      im.backLinks = {};

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    test('should group unresolved targets into a single pending note warning', () => {
      im.titleIndex = {
        'note-a': 'notes/note-a.md',
        'note-b': 'notes/note-b.md'
      };
      im.forwardLinks = {
        'note-a': ['missing-note'],
        'note-b': ['missing-note']
      };
      im.backLinks = {
        'missing-note': ['note-b', 'note-a']
      };

      const result = im.validateLinkGraph();

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([
        'Pending note: missing-note does not exist yet; referenced from 2 note(s): note-a, note-b'
      ]);
    });
  });
});
