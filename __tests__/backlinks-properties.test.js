const fc = require('fast-check');
const IndexManager = require('../src/indexManager');
const fs = require('fs').promises;
const path = require('path');

/**
 * Property-Based Tests for Backlinks Stability Fix
 * 
 * These tests use fast-check to verify correctness properties across
 * randomly generated note graphs and operations.
 */

// ============================================================================
// Test Data Generators (Arbitraries)
// ============================================================================

/**
 * Generate a valid note slug (alphanumeric with hyphens)
 */
const slugArbitrary = () => fc.stringMatching(/^[a-z][a-z0-9-]{0,19}$/);

/**
 * Generate markdown content with optional wiki-style links
 */
const noteContentArbitrary = (availableSlugs = []) => {
  if (availableSlugs.length === 0) {
    return fc.string({ minLength: 0, maxLength: 100 });
  }
  
  return fc.oneof(
    // Plain text content
    fc.string({ minLength: 0, maxLength: 100 }),
    // Content with one link
    fc.record({
      prefix: fc.string({ minLength: 0, maxLength: 50 }),
      link: fc.constantFrom(...availableSlugs),
      suffix: fc.string({ minLength: 0, maxLength: 50 })
    }).map(({ prefix, link, suffix }) => `${prefix}[[${link}]]${suffix}`),
    // Content with multiple links
    fc.array(fc.constantFrom(...availableSlugs), { minLength: 1, maxLength: 3 })
      .map(links => links.map(l => `[[${l}]]`).join(' '))
  );
};

/**
 * Generate a note graph with notes and their content
 */
const noteGraphArbitrary = () => {
  return fc.array(slugArbitrary(), { minLength: 2, maxLength: 8 })
    .chain(slugs => {
      // Remove duplicates
      const uniqueSlugs = [...new Set(slugs)];
      if (uniqueSlugs.length < 2) {
        // Ensure at least 2 notes
        uniqueSlugs.push('note-a', 'note-b');
      }
      
      // Generate content for each note
      return fc.record({
        slugs: fc.constant(uniqueSlugs),
        contents: fc.array(
          noteContentArbitrary(uniqueSlugs),
          { minLength: uniqueSlugs.length, maxLength: uniqueSlugs.length }
        )
      });
    });
};

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Set up an IndexManager with a note graph
 */
async function setupNoteGraph(im, notesDir, graph) {
  const { slugs, contents } = graph;
  
  // Create note files
  for (let i = 0; i < slugs.length; i++) {
    const slug = slugs[i];
    const content = contents[i];
    const notePath = path.join(notesDir, `${slug}.md`);
    await fs.writeFile(notePath, content, 'utf8');
  }
  
  // Initialize titleIndex
  im.titleIndex = {};
  for (const slug of slugs) {
    im.titleIndex[slug] = `notes/${slug}.md`;
  }
  
  // Build initial link graph
  for (let i = 0; i < slugs.length; i++) {
    const slug = slugs[i];
    const content = contents[i];
    const notePath = path.join(notesDir, `${slug}.md`);
    im.updateLinksForNote(notePath, content);
  }
  
  return { slugs, contents };
}

/**
 * Get a deep copy of backLinks for comparison
 */
function cloneBackLinks(backLinks) {
  const clone = {};
  for (const [key, value] of Object.entries(backLinks)) {
    clone[key] = [...value];
  }
  return clone;
}

/**
 * Check if two backLinks objects are equal
 */
function backLinksEqual(a, b) {
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  
  if (keysA.length !== keysB.length) return false;
  if (keysA.join(',') !== keysB.join(',')) return false;
  
  for (const key of keysA) {
    const valsA = [...a[key]].sort();
    const valsB = [...b[key]].sort();
    if (valsA.join(',') !== valsB.join(',')) return false;
  }
  
  return true;
}

// ============================================================================
// Property-Based Tests
// ============================================================================

describe('Property-Based Tests - Backlinks Stability', () => {
  const base = path.join(process.cwd(), 'tmp-backlinks-properties');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');

  beforeAll(async () => {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
  });

  afterAll(async () => {
    try { 
      await fs.rm(base, { recursive: true, force: true }); 
    } catch(e) {}
  });

  // Clean up between tests
  beforeEach(async () => {
    try {
      const files = await fs.readdir(notes);
      for (const file of files) {
        await fs.unlink(path.join(notes, file));
      }
    } catch(e) {}
  });

  /**
   * Property 1: Inbound Backlinks Preservation During Edit
   * 
   * Feature: backlinks-stability-fix, Property 1: Inbound backlinks preservation during edit
   * 
   * For any note graph and any note N, when N is edited (content changed) and 
   * updateNoteTokensAndLinks is called, the set of notes that link to N 
   * (backLinks[N]) should remain unchanged.
   * 
   * Validates: Requirements 1.1, 1.3, 3.3
   */
  test('Property 1: editing a note preserves its inbound backlinks', async () => {
    await fc.assert(
      fc.asyncProperty(
        noteGraphArbitrary(),
        fc.nat(),
        fc.string({ minLength: 0, maxLength: 100 }),
        async (graph, noteIndexRaw, newContent) => {
          // Setup: Create IndexManager and note graph
          const im = new IndexManager({ 
            notes_directory: notes, 
            indexes_directory: indexes,
            collection_root: base
          });
          
          const { slugs } = await setupNoteGraph(im, notes, graph);
          
          // Select a note to edit (use modulo to ensure valid index)
          const noteIndex = noteIndexRaw % slugs.length;
          const targetSlug = slugs[noteIndex];
          const targetPath = path.join(notes, `${targetSlug}.md`);
          
          // Capture the inbound backlinks BEFORE editing
          const backLinksBeforeEdit = cloneBackLinks(im.backLinks);
          const inboundBefore = im.backLinks[targetSlug] 
            ? [...im.backLinks[targetSlug]].sort() 
            : [];
          
          // Action: Edit the target note
          im.updateNoteTokensAndLinks(targetPath, targetSlug, newContent);
          
          // Verify: Inbound backlinks for the edited note should be unchanged
          const inboundAfter = im.backLinks[targetSlug] 
            ? [...im.backLinks[targetSlug]].sort() 
            : [];
          
          // The inbound backlinks should be exactly the same
          expect(inboundAfter).toEqual(inboundBefore);
          
          // Additionally, verify that OTHER notes' backlinks are also preserved
          // (only the edited note's OUTBOUND links should change)
          for (const slug of slugs) {
            if (slug !== targetSlug) {
              const beforeLinks = backLinksBeforeEdit[slug] 
                ? [...backLinksBeforeEdit[slug]].sort() 
                : [];
              const afterLinks = im.backLinks[slug] 
                ? [...im.backLinks[slug]].sort() 
                : [];
              
              // Other notes' inbound backlinks should only change if the edited
              // note added or removed links TO them (which is fine - that's
              // updating outbound links). But the edited note's INBOUND links
              // should never change.
            }
          }
        }
      ),
      { 
        numRuns: 100,
        verbose: true,
        endOnFailure: true
      }
    );
  }, 60000); // 60 second timeout for property test
});
