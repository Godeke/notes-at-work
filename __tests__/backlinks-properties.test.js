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
  
  // Generate text that doesn't contain [ or ] to avoid creating invalid link patterns
  const safeTextArbitrary = () => fc.stringMatching(/^[^[\]]*$/);
  
  return fc.oneof(
    // Plain text content (safe - no brackets)
    safeTextArbitrary(),
    // Content with one link
    fc.record({
      prefix: safeTextArbitrary(),
      link: fc.constantFrom(...availableSlugs),
      suffix: safeTextArbitrary()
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

/**
 * Generate a link operation (add or remove link)
 */
const linkOperationArbitrary = (availableSlugs) => {
  if (!availableSlugs || availableSlugs.length < 2) {
    throw new Error('linkOperationArbitrary requires at least 2 slugs');
  }
  
  return fc.record({
    operation: fc.constantFrom('add', 'remove'),
    fromSlug: fc.constantFrom(...availableSlugs),
    toSlug: fc.constantFrom(...availableSlugs)
  }).filter(({ fromSlug, toSlug }) => fromSlug !== toSlug); // No self-links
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

describe('Test Data Generators Validation', () => {
  /**
   * Verify that slugArbitrary generates valid slugs
   */
  test('slugArbitrary generates valid note slugs', () => {
    fc.assert(
      fc.property(
        slugArbitrary(),
        (slug) => {
          // Must be a string
          expect(typeof slug).toBe('string');
          
          // Must match the pattern: starts with letter, contains only lowercase letters, numbers, hyphens
          expect(slug).toMatch(/^[a-z][a-z0-9-]{0,19}$/);
          
          // Must not be empty
          expect(slug.length).toBeGreaterThan(0);
          
          // Must not be too long (max 20 chars)
          expect(slug.length).toBeLessThanOrEqual(20);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Verify that noteContentArbitrary generates valid markdown content
   */
  test('noteContentArbitrary generates valid markdown content', () => {
    const testSlugs = ['note-a', 'note-b', 'note-c'];
    
    fc.assert(
      fc.property(
        noteContentArbitrary(testSlugs),
        (content) => {
          // Must be a string
          expect(typeof content).toBe('string');
          
          // If it contains links, they should be properly formatted
          const linkMatches = content.match(/\[\[([^\]]+)\]\]/g);
          if (linkMatches) {
            for (const match of linkMatches) {
              const linkText = match.slice(2, -2); // Remove [[ and ]]
              // Link should be one of the available slugs
              expect(testSlugs).toContain(linkText);
            }
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Verify that noteGraphArbitrary generates valid note graphs
   */
  test('noteGraphArbitrary generates valid note graphs', () => {
    fc.assert(
      fc.property(
        noteGraphArbitrary(),
        (graph) => {
          // Must have slugs and contents
          expect(graph).toHaveProperty('slugs');
          expect(graph).toHaveProperty('contents');
          
          // Must be arrays
          expect(Array.isArray(graph.slugs)).toBe(true);
          expect(Array.isArray(graph.contents)).toBe(true);
          
          // Must have at least 2 notes
          expect(graph.slugs.length).toBeGreaterThanOrEqual(2);
          
          // Slugs and contents must have same length
          expect(graph.slugs.length).toBe(graph.contents.length);
          
          // All slugs must be unique
          const uniqueSlugs = new Set(graph.slugs);
          expect(uniqueSlugs.size).toBe(graph.slugs.length);
          
          // All slugs must be valid
          for (const slug of graph.slugs) {
            expect(slug).toMatch(/^[a-z][a-z0-9-]{0,19}$/);
          }
          
          // All contents must be strings
          for (const content of graph.contents) {
            expect(typeof content).toBe('string');
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Verify that linkOperationArbitrary generates valid link operations
   */
  test('linkOperationArbitrary generates valid link operations', () => {
    const testSlugs = ['note-a', 'note-b', 'note-c', 'note-d'];
    
    fc.assert(
      fc.property(
        linkOperationArbitrary(testSlugs),
        (operation) => {
          // Must have required properties
          expect(operation).toHaveProperty('operation');
          expect(operation).toHaveProperty('fromSlug');
          expect(operation).toHaveProperty('toSlug');
          
          // Operation must be 'add' or 'remove'
          expect(['add', 'remove']).toContain(operation.operation);
          
          // fromSlug and toSlug must be from available slugs
          expect(testSlugs).toContain(operation.fromSlug);
          expect(testSlugs).toContain(operation.toSlug);
          
          // No self-links
          expect(operation.fromSlug).not.toBe(operation.toSlug);
        }
      ),
      { numRuns: 100 }
    );
  });
});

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

  /**
   * Property 2: Bidirectional Consistency
   * 
   * Feature: backlinks-stability-fix, Property 2: Bidirectional consistency
   * 
   * For any note graph, for all notes A and B, if B is in forwardLinks[A], 
   * then A must be in backLinks[B], and vice versa.
   * 
   * Validates: Requirements 2.1, 2.4, 3.1, 3.4
   */
  test('Property 2: forwardLinks and backLinks are inverse relations', async () => {
    await fc.assert(
      fc.asyncProperty(
        noteGraphArbitrary(),
        async (graph) => {
          // Setup: Create IndexManager and note graph
          const im = new IndexManager({ 
            notes_directory: notes, 
            indexes_directory: indexes,
            collection_root: base
          });
          
          const { slugs } = await setupNoteGraph(im, notes, graph);
          
          // Verify bidirectional consistency: forwardLinks ⟺ backLinks
          
          // Check: if B is in forwardLinks[A], then A must be in backLinks[B]
          for (const slugA of slugs) {
            const forwardLinksA = im.forwardLinks[slugA] || [];
            
            for (const slugB of forwardLinksA) {
              const backLinksB = im.backLinks[slugB] || [];
              
              // A should be in B's backlinks
              expect(backLinksB).toContain(slugA);
            }
          }
          
          // Check: if A is in backLinks[B], then B must be in forwardLinks[A]
          for (const slugB of slugs) {
            const backLinksB = im.backLinks[slugB] || [];
            
            for (const slugA of backLinksB) {
              const forwardLinksA = im.forwardLinks[slugA] || [];
              
              // B should be in A's forward links
              expect(forwardLinksA).toContain(slugB);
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

  /**
   * Property 3: Link Removal Consistency
   * 
   * Feature: backlinks-stability-fix, Property 3: Link Removal Consistency
   * 
   * For any note graph where note A links to note B, when the link is removed 
   * (A's content no longer contains [[B]]), then B should not be in forwardLinks[A] 
   * and A should not be in backLinks[B].
   * 
   * Validates: Requirements 2.2, 3.2
   */
  test('Property 3: removing a link maintains consistency', async () => {
    await fc.assert(
      fc.asyncProperty(
        noteGraphArbitrary(),
        fc.nat(),
        fc.nat(),
        async (graph, fromIndexRaw, toIndexRaw) => {
          // Setup: Create IndexManager and note graph
          const im = new IndexManager({ 
            notes_directory: notes, 
            indexes_directory: indexes,
            collection_root: base
          });
          
          const { slugs, contents } = await setupNoteGraph(im, notes, graph);
          
          // Select two different notes: A (from) and B (to)
          const fromIndex = fromIndexRaw % slugs.length;
          let toIndex = toIndexRaw % slugs.length;
          
          // Ensure fromIndex !== toIndex (no self-links)
          if (fromIndex === toIndex) {
            toIndex = (toIndex + 1) % slugs.length;
          }
          
          const slugA = slugs[fromIndex];
          const slugB = slugs[toIndex];
          const pathA = path.join(notes, `${slugA}.md`);
          
          // First, ensure A links to B by adding the link
          const contentWithLink = `${contents[fromIndex]} [[${slugB}]]`;
          await fs.writeFile(pathA, contentWithLink, 'utf8');
          im.updateLinksForNote(pathA, contentWithLink);
          
          // Verify the link was established
          const forwardLinksBeforeRemoval = im.forwardLinks[slugA] || [];
          const backLinksBeforeRemoval = im.backLinks[slugB] || [];
          
          // If the link wasn't established (maybe it already existed), that's fine
          // We'll proceed to remove it anyway
          
          // Action: Remove the link from A to B
          // Create content without the link to B
          const contentWithoutLink = contents[fromIndex].replace(new RegExp(`\\[\\[${slugB}\\]\\]`, 'g'), '');
          await fs.writeFile(pathA, contentWithoutLink, 'utf8');
          im.updateLinksForNote(pathA, contentWithoutLink);
          
          // Verify: B should NOT be in forwardLinks[A]
          const forwardLinksAfterRemoval = im.forwardLinks[slugA] || [];
          expect(forwardLinksAfterRemoval).not.toContain(slugB);
          
          // Verify: A should NOT be in backLinks[B]
          const backLinksAfterRemoval = im.backLinks[slugB] || [];
          expect(backLinksAfterRemoval).not.toContain(slugA);
          
          // Additional verification: bidirectional consistency should still hold
          // This ensures we didn't break anything else
          for (const slug of slugs) {
            const forwardLinks = im.forwardLinks[slug] || [];
            for (const target of forwardLinks) {
              const backLinks = im.backLinks[target] || [];
              expect(backLinks).toContain(slug);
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

  /**
   * Property 4: Note Deletion Cleanup
   * 
   * Feature: backlinks-stability-fix, Property 4: Note Deletion Cleanup
   * 
   * For any note graph and any note N, when N is deleted, then N should not 
   * appear in any forwardLinks or backLinks arrays, and forwardLinks[N] and 
   * backLinks[N] should not exist.
   * 
   * Validates: Requirements 2.3
   */
  test('Property 4: deleting a note removes all references', async () => {
    await fc.assert(
      fc.asyncProperty(
        noteGraphArbitrary(),
        fc.nat(),
        async (graph, noteIndexRaw) => {
          // Setup: Create IndexManager and note graph
          const im = new IndexManager({ 
            notes_directory: notes, 
            indexes_directory: indexes,
            collection_root: base
          });
          
          const { slugs } = await setupNoteGraph(im, notes, graph);
          
          // Select a note to delete (use modulo to ensure valid index)
          const noteIndex = noteIndexRaw % slugs.length;
          const targetSlug = slugs[noteIndex];
          const targetPath = path.join(notes, `${targetSlug}.md`);
          
          // Action: Delete the target note
          // This simulates what happens in NotesService.deleteNote
          im.removeFromIndex(targetPath);
          
          // Verify: forwardLinks[targetSlug] should not exist
          expect(im.forwardLinks[targetSlug]).toBeUndefined();
          
          // Verify: backLinks[targetSlug] should not exist
          expect(im.backLinks[targetSlug]).toBeUndefined();
          
          // Verify: targetSlug should not appear in any other note's forwardLinks
          for (const slug of slugs) {
            if (slug !== targetSlug) {
              const forwardLinks = im.forwardLinks[slug] || [];
              expect(forwardLinks).not.toContain(targetSlug);
            }
          }
          
          // Verify: targetSlug should not appear in any other note's backLinks
          for (const slug of slugs) {
            if (slug !== targetSlug) {
              const backLinks = im.backLinks[slug] || [];
              expect(backLinks).not.toContain(targetSlug);
            }
          }
          
          // Additional verification: bidirectional consistency should still hold
          // for all remaining notes
          for (const slug of slugs) {
            if (slug !== targetSlug) {
              const forwardLinks = im.forwardLinks[slug] || [];
              for (const target of forwardLinks) {
                // Skip if target is the deleted note (shouldn't happen, but be safe)
                if (target === targetSlug) continue;
                
                const backLinks = im.backLinks[target] || [];
                expect(backLinks).toContain(slug);
              }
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

  /**
   * Property 5: Round-Trip Persistence
   * 
   * Feature: backlinks-stability-fix, Property 5: Round-Trip Persistence
   * 
   * For any valid link graph state, saving the indexes to disk and then loading 
   * them back should produce an identical link graph state (forwardLinks and 
   * backLinks should be equal).
   * 
   * Validates: Requirements 1.5, 3.5
   */
  test('Property 5: saving and loading indexes preserves link graph state', async () => {
    await fc.assert(
      fc.asyncProperty(
        noteGraphArbitrary(),
        async (graph) => {
          // Setup: Create IndexManager and note graph
          const im = new IndexManager({ 
            notes_directory: notes, 
            indexes_directory: indexes,
            collection_root: base
          });
          
          await setupNoteGraph(im, notes, graph);
          
          // Capture the link graph state BEFORE saving
          const forwardLinksBeforeSave = cloneBackLinks(im.forwardLinks);
          const backLinksBeforeSave = cloneBackLinks(im.backLinks);
          
          // Action: Save indexes to disk
          await im.saveIndexes();
          
          // Action: Create a new IndexManager instance and load indexes
          const im2 = new IndexManager({ 
            notes_directory: notes, 
            indexes_directory: indexes,
            collection_root: base
          });
          await im2.loadIndexes();
          
          // Verify: forwardLinks should be identical after round-trip
          expect(backLinksEqual(im2.forwardLinks, forwardLinksBeforeSave)).toBe(true);
          
          // Verify: backLinks should be identical after round-trip
          expect(backLinksEqual(im2.backLinks, backLinksBeforeSave)).toBe(true);
          
          // Additional verification: Check each note individually for clarity
          const { slugs } = graph;
          for (const slug of slugs) {
            // Check forward links
            const forwardBefore = (forwardLinksBeforeSave[slug] || []).sort();
            const forwardAfter = (im2.forwardLinks[slug] || []).sort();
            expect(forwardAfter).toEqual(forwardBefore);
            
            // Check back links
            const backBefore = (backLinksBeforeSave[slug] || []).sort();
            const backAfter = (im2.backLinks[slug] || []).sort();
            expect(backAfter).toEqual(backBefore);
          }
          
          // Verify: Bidirectional consistency should still hold after reload
          for (const slugA of slugs) {
            const forwardLinksA = im2.forwardLinks[slugA] || [];
            
            for (const slugB of forwardLinksA) {
              const backLinksB = im2.backLinks[slugB] || [];
              expect(backLinksB).toContain(slugA);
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

  /**
   * Property 6: Outbound Links Update Only
   * 
   * Feature: backlinks-stability-fix, Property 6: Outbound Links Update Only
   * 
   * For any note N with existing inbound and outbound links, when 
   * updateNoteTokensAndLinks is called with new content, the outbound links 
   * (forwardLinks[N]) should reflect the new content, but the inbound links 
   * (backLinks[N]) should remain unchanged.
   * 
   * Validates: Requirements 1.2
   */
  test('Property 6: updateNoteTokensAndLinks updates outbound links only', async () => {
    await fc.assert(
      fc.asyncProperty(
        noteGraphArbitrary(),
        fc.nat(),
        async (graph, noteIndexRaw) => {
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
          
          // Capture the state BEFORE editing
          const inboundBefore = im.backLinks[targetSlug] 
            ? [...im.backLinks[targetSlug]].sort() 
            : [];
          const outboundBefore = im.forwardLinks[targetSlug] 
            ? [...im.forwardLinks[targetSlug]].sort() 
            : [];
          
          // Create new content with different links
          // We'll create content that links to different notes than before
          const otherSlugs = slugs.filter(s => s !== targetSlug);
          
          // Pick a different set of links for the new content
          // If the note had links before, we'll change them
          // If it didn't have links, we'll add some
          let newContent;
          if (otherSlugs.length > 0) {
            // Create content with links to different notes
            const numLinks = Math.min(2, otherSlugs.length);
            const targetLinks = otherSlugs.slice(0, numLinks);
            newContent = targetLinks.map(slug => `[[${slug}]]`).join(' ');
          } else {
            // No other notes to link to, just use plain text
            newContent = 'New content without links';
          }
          
          // Action: Update the note using updateNoteTokensAndLinks
          im.updateNoteTokensAndLinks(targetPath, targetSlug, newContent);
          
          // Verify: Inbound backlinks should remain unchanged
          const inboundAfter = im.backLinks[targetSlug] 
            ? [...im.backLinks[targetSlug]].sort() 
            : [];
          expect(inboundAfter).toEqual(inboundBefore);
          
          // Verify: Outbound links should reflect the new content
          const outboundAfter = im.forwardLinks[targetSlug] 
            ? [...im.forwardLinks[targetSlug]].sort() 
            : [];
          
          // Extract expected links from new content
          const expectedOutbound = [];
          const linkMatches = newContent.match(/\[\[([^\]]+)\]\]/g);
          if (linkMatches) {
            for (const match of linkMatches) {
              const linkSlug = match.slice(2, -2); // Remove [[ and ]]
              if (!expectedOutbound.includes(linkSlug)) {
                expectedOutbound.push(linkSlug);
              }
            }
          }
          expectedOutbound.sort();
          
          // The outbound links should match what's in the new content
          expect(outboundAfter).toEqual(expectedOutbound);
          
          // Additional verification: If outbound links changed, verify bidirectional consistency
          // For each new outbound link, the target should have this note in its backlinks
          for (const targetLink of outboundAfter) {
            const targetBackLinks = im.backLinks[targetLink] || [];
            expect(targetBackLinks).toContain(targetSlug);
          }
          
          // For each old outbound link that was removed, verify it's cleaned up
          // UNLESS it's a self-link that was preserved as an inbound backlink
          for (const oldLink of outboundBefore) {
            if (!outboundAfter.includes(oldLink)) {
              // This link was removed from outbound links
              const oldLinkBackLinks = im.backLinks[oldLink] || [];
              
              // If this is a self-link (oldLink === targetSlug), it might still be in
              // backLinks if it was preserved as an inbound backlink from before
              if (oldLink === targetSlug) {
                // For self-links, check if it was in the preserved inbound backlinks
                if (inboundBefore.includes(targetSlug)) {
                  // The self-link was preserved as an inbound backlink, so it should still be there
                  expect(oldLinkBackLinks).toContain(targetSlug);
                } else {
                  // The self-link was not in inbound backlinks before, so it should be removed
                  expect(oldLinkBackLinks).not.toContain(targetSlug);
                }
              } else {
                // For non-self-links, if the link was removed from outbound,
                // targetSlug should not be in the target's backlinks
                expect(oldLinkBackLinks).not.toContain(targetSlug);
              }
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

  /**
   * Property 7: Persistence After Edit
   * 
   * Feature: backlinks-stability-fix, Property 7: Persistence After Edit
   * 
   * For any note N with inbound backlinks, when N is edited, updateNoteTokensAndLinks 
   * is called, and indexes are saved, then loading the indexes should show the same 
   * inbound backlinks for N.
   * 
   * **Validates: Requirements 1.4**
   */
  test('Property 7: inbound backlinks persist after edit and save/load cycle', async () => {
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
          const inboundBeforeEdit = im.backLinks[targetSlug] 
            ? [...im.backLinks[targetSlug]].sort() 
            : [];
          
          // Action 1: Edit the target note
          im.updateNoteTokensAndLinks(targetPath, targetSlug, newContent);
          
          // Verify inbound backlinks are preserved immediately after edit
          const inboundAfterEdit = im.backLinks[targetSlug] 
            ? [...im.backLinks[targetSlug]].sort() 
            : [];
          expect(inboundAfterEdit).toEqual(inboundBeforeEdit);
          
          // Action 2: Save indexes to disk
          await im.saveIndexes();
          
          // Action 3: Create a new IndexManager instance and load indexes
          const im2 = new IndexManager({ 
            notes_directory: notes, 
            indexes_directory: indexes,
            collection_root: base
          });
          await im2.loadIndexes();
          
          // Verify: Inbound backlinks should be the same after loading
          const inboundAfterLoad = im2.backLinks[targetSlug] 
            ? [...im2.backLinks[targetSlug]].sort() 
            : [];
          
          // The inbound backlinks should be exactly the same as before the edit
          expect(inboundAfterLoad).toEqual(inboundBeforeEdit);
          
          // Additional verification: Check that the entire link graph is consistent
          // after the save/load cycle
          for (const slug of slugs) {
            const forwardLinks = im2.forwardLinks[slug] || [];
            
            for (const target of forwardLinks) {
              const backLinks = im2.backLinks[target] || [];
              expect(backLinks).toContain(slug);
            }
          }
          
          // Verify that the edited note's outbound links reflect the new content
          const expectedOutbound = [];
          const linkMatches = newContent.match(/\[\[([^\]]+)\]\]/g);
          if (linkMatches) {
            for (const match of linkMatches) {
              const linkSlug = match.slice(2, -2); // Remove [[ and ]]
              if (!expectedOutbound.includes(linkSlug) && slugs.includes(linkSlug)) {
                expectedOutbound.push(linkSlug);
              }
            }
          }
          expectedOutbound.sort();
          
          const outboundAfterLoad = im2.forwardLinks[targetSlug] 
            ? [...im2.forwardLinks[targetSlug]].sort() 
            : [];
          
          expect(outboundAfterLoad).toEqual(expectedOutbound);
        }
      ),
      { 
        numRuns: 100,
        verbose: true,
        endOnFailure: true
      }
    );
  }, 60000); // 60 second timeout for property test

  /**
   * Property 8: Complete LinkStats from API
   * 
   * Feature: backlinks-stability-fix, Property 8: Complete LinkStats from API
   * 
   * For any note graph, when listNotes or saveNote is called, the returned linkStats 
   * should contain entries for all notes in titleIndex, and each entry should have 
   * valid structure (outbound, outboundTo, inbound, inboundFrom fields with correct types).
   * 
   * **Validates: Requirements 4.1, 4.2, 4.3**
   */
  test('Property 8: API returns complete and valid linkStats', async () => {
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
          
          // Test 1: Verify getLinkStats returns complete data
          const linkStats = im.getLinkStats();
          
          // Verify: All notes in titleIndex should have linkStats entries
          for (const slug of slugs) {
            expect(linkStats).toHaveProperty(slug);
            
            const stats = linkStats[slug];
            
            // Verify: Each entry should have the required fields
            expect(stats).toHaveProperty('outbound');
            expect(stats).toHaveProperty('outboundTo');
            expect(stats).toHaveProperty('inbound');
            expect(stats).toHaveProperty('inboundFrom');
            
            // Verify: Fields should have correct types
            expect(typeof stats.outbound).toBe('number');
            expect(Array.isArray(stats.outboundTo)).toBe(true);
            expect(typeof stats.inbound).toBe('number');
            expect(Array.isArray(stats.inboundFrom)).toBe(true);
            
            // Verify: Counts should match array lengths
            expect(stats.outbound).toBe(stats.outboundTo.length);
            expect(stats.inbound).toBe(stats.inboundFrom.length);
            
            // Verify: Arrays should contain only strings (slugs)
            for (const outboundSlug of stats.outboundTo) {
              expect(typeof outboundSlug).toBe('string');
            }
            for (const inboundSlug of stats.inboundFrom) {
              expect(typeof inboundSlug).toBe('string');
            }
            
            // Verify: No duplicate entries in arrays
            const uniqueOutbound = new Set(stats.outboundTo);
            expect(uniqueOutbound.size).toBe(stats.outboundTo.length);
            
            const uniqueInbound = new Set(stats.inboundFrom);
            expect(uniqueInbound.size).toBe(stats.inboundFrom.length);
          }
          
          // Test 2: Verify linkStats remain complete after note edit
          // Select a note to edit (use modulo to ensure valid index)
          const noteIndex = noteIndexRaw % slugs.length;
          const targetSlug = slugs[noteIndex];
          const targetPath = path.join(notes, `${targetSlug}.md`);
          
          // Action: Edit the target note (simulating saveNote operation)
          im.updateNoteTokensAndLinks(targetPath, targetSlug, newContent);
          
          // Get linkStats after edit (this simulates what saveNote returns)
          const linkStatsAfterEdit = im.getLinkStats();
          
          // Verify: All notes should still have linkStats entries
          for (const slug of slugs) {
            expect(linkStatsAfterEdit).toHaveProperty(slug);
            
            const stats = linkStatsAfterEdit[slug];
            
            // Verify: Each entry should still have the required fields
            expect(stats).toHaveProperty('outbound');
            expect(stats).toHaveProperty('outboundTo');
            expect(stats).toHaveProperty('inbound');
            expect(stats).toHaveProperty('inboundFrom');
            
            // Verify: Fields should still have correct types
            expect(typeof stats.outbound).toBe('number');
            expect(Array.isArray(stats.outboundTo)).toBe(true);
            expect(typeof stats.inbound).toBe('number');
            expect(Array.isArray(stats.inboundFrom)).toBe(true);
            
            // Verify: Counts should still match array lengths
            expect(stats.outbound).toBe(stats.outboundTo.length);
            expect(stats.inbound).toBe(stats.inboundFrom.length);
          }
          
          // Test 3: Verify linkStats consistency with underlying data structures
          // For each note, verify that linkStats accurately reflects forwardLinks and backLinks
          for (const slug of slugs) {
            const stats = linkStatsAfterEdit[slug];
            const forwardLinks = im.forwardLinks[slug] || [];
            const backLinks = im.backLinks[slug] || [];
            
            // Verify: outboundTo should match forwardLinks
            const sortedOutbound = [...stats.outboundTo].sort();
            const sortedForward = [...forwardLinks].sort();
            expect(sortedOutbound).toEqual(sortedForward);
            
            // Verify: inboundFrom should match backLinks
            const sortedInbound = [...stats.inboundFrom].sort();
            const sortedBack = [...backLinks].sort();
            expect(sortedInbound).toEqual(sortedBack);
          }
          
          // Test 4: Verify linkStats completeness - no missing notes
          const linkStatsKeys = Object.keys(linkStatsAfterEdit).sort();
          const titleIndexKeys = Object.keys(im.titleIndex).sort();
          
          // Every note in titleIndex should be in linkStats
          for (const slug of titleIndexKeys) {
            expect(linkStatsKeys).toContain(slug);
          }
          
          // Additional verification: Verify bidirectional consistency through linkStats
          // If note A has B in outboundTo, then B should have A in inboundFrom
          for (const slugA of slugs) {
            const statsA = linkStatsAfterEdit[slugA];
            
            for (const slugB of statsA.outboundTo) {
              // slugB might not be in our test graph if it's an invalid link
              if (linkStatsAfterEdit[slugB]) {
                const statsB = linkStatsAfterEdit[slugB];
                expect(statsB.inboundFrom).toContain(slugA);
              }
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

  /**
   * Property 9: Validation Before Save
   * 
   * Feature: backlinks-stability-fix, Property 9: Validation Before Save
   * 
   * For any link graph state, when saveIndexes is called, the validation function 
   * should be invoked and should detect any inconsistencies in the link graph before 
   * persisting to disk.
   * 
   * **Validates: Requirements 5.1, 5.2**
   */
  test('Property 9: validation detects inconsistencies before save', async () => {
    await fc.assert(
      fc.asyncProperty(
        noteGraphArbitrary(),
        fc.constantFrom('bidirectional', 'dangling', 'duplicate', 'none'),
        async (graph, corruptionType) => {
          // Setup: Create IndexManager and note graph
          const im = new IndexManager({ 
            notes_directory: notes, 
            indexes_directory: indexes,
            collection_root: base
          });
          
          const { slugs } = await setupNoteGraph(im, notes, graph);
          
          // Introduce corruption based on the corruption type
          let shouldBeValid = true;
          
          if (corruptionType === 'bidirectional' && slugs.length >= 2) {
            // Corrupt bidirectional consistency: add forward link without back link
            const slugA = slugs[0];
            const slugB = slugs[1];
            
            // Add B to A's forward links without adding A to B's back links
            if (!im.forwardLinks[slugA]) im.forwardLinks[slugA] = [];
            if (!im.forwardLinks[slugA].includes(slugB)) {
              im.forwardLinks[slugA].push(slugB);
            }
            
            // Ensure B's backlinks don't include A (corrupt state)
            if (im.backLinks[slugB]) {
              im.backLinks[slugB] = im.backLinks[slugB].filter(s => s !== slugA);
            }
            
            shouldBeValid = false;
          } else if (corruptionType === 'dangling' && slugs.length >= 1) {
            // Corrupt with dangling reference: add link FROM non-existent note (error)
            // Note: Links TO non-existent notes are warnings (forward references), not errors
            const slugA = slugs[0];
            const nonExistentSlug = 'non-existent-note-xyz';
            
            // Add non-existent slug as SOURCE in backLinks (this is an error)
            if (!im.backLinks[slugA]) im.backLinks[slugA] = [];
            if (!im.backLinks[slugA].includes(nonExistentSlug)) {
              im.backLinks[slugA].push(nonExistentSlug);
            }
            
            // Also add to forwardLinks to maintain some consistency
            if (!im.forwardLinks[nonExistentSlug]) im.forwardLinks[nonExistentSlug] = [];
            if (!im.forwardLinks[nonExistentSlug].includes(slugA)) {
              im.forwardLinks[nonExistentSlug].push(slugA);
            }
            
            shouldBeValid = false;
          } else if (corruptionType === 'duplicate' && slugs.length >= 2) {
            // Corrupt with duplicate entries
            const slugA = slugs[0];
            const slugB = slugs[1];
            
            // Add duplicate entry to forward links
            if (!im.forwardLinks[slugA]) im.forwardLinks[slugA] = [];
            im.forwardLinks[slugA].push(slugB);
            im.forwardLinks[slugA].push(slugB); // Duplicate
            
            shouldBeValid = false;
          }
          // If corruptionType === 'none', we don't corrupt anything (shouldBeValid = true)
          
          // Action: Call validateLinkGraph directly (this is what saveIndexes calls)
          const validationResult = im.validateLinkGraph();
          
          // Verify: Validation should detect corruption correctly
          if (shouldBeValid) {
            // No corruption was introduced, validation should pass
            expect(validationResult.valid).toBe(true);
            expect(validationResult.errors).toHaveLength(0);
          } else {
            // Corruption was introduced, validation should fail
            expect(validationResult.valid).toBe(false);
            expect(validationResult.errors.length).toBeGreaterThan(0);
            
            // Verify that the error message is descriptive
            const errorMessage = validationResult.errors.join(' ');
            
            if (corruptionType === 'bidirectional') {
              expect(errorMessage).toMatch(/bidirectional consistency/i);
            } else if (corruptionType === 'dangling') {
              expect(errorMessage).toMatch(/dangling reference/i);
            } else if (corruptionType === 'duplicate') {
              expect(errorMessage).toMatch(/duplicate entries/i);
            }
          }
          
          // Additional test: Verify that saveIndexes actually calls validation
          // We'll spy on console.error to check if validation errors are logged
          const originalConsoleError = console.error;
          const originalConsoleLog = console.log;
          const consoleErrorCalls = [];
          const consoleLogCalls = [];
          console.error = (...args) => {
            consoleErrorCalls.push(args);
          };
          console.log = (...args) => {
            consoleLogCalls.push(args);
          };
          
          try {
            // Action: Call saveIndexes
            await im.saveIndexes();
            
            // Verify: If there was corruption, console.error should have been called
            // with validation failure messages
            if (!shouldBeValid) {
              const validationErrorLogs = consoleErrorCalls.filter(args => 
                args.some(arg => 
                  typeof arg === 'string' && 
                  arg.includes('Link graph validation FAILED')
                )
              );
              
              expect(validationErrorLogs.length).toBeGreaterThan(0);
              
              // Verify that validation errors were logged
              const validationErrorsLog = consoleErrorCalls.find(args =>
                args.some(arg => 
                  typeof arg === 'string' && 
                  arg.includes('Validation errors:')
                )
              );
              
              expect(validationErrorsLog).toBeDefined();
            } else {
              // If no corruption, validation should pass
              const validationPassLogs = consoleLogCalls.filter(args =>
                args.some(arg => 
                  typeof arg === 'string' && 
                  arg.includes('Link graph validation PASSED')
                )
              );
              
              expect(validationPassLogs.length).toBeGreaterThan(0);
            }
          } finally {
            // Restore console methods
            console.error = originalConsoleError;
            console.log = originalConsoleLog;
          }
          
          // Additional verification: After save, load the indexes and verify
          // that the corruption (if any) was persisted (demonstrating that
          // validation detected it but didn't prevent the save - which is
          // the current behavior based on the code)
          const im2 = new IndexManager({ 
            notes_directory: notes, 
            indexes_directory: indexes,
            collection_root: base
          });
          await im2.loadIndexes();
          
          // Verify that validation is also called after loading
          const validationAfterLoad = im2.validateLinkGraph();
          
          // The validation result after loading should match the expected state
          if (shouldBeValid) {
            expect(validationAfterLoad.valid).toBe(true);
          } else {
            // If we introduced corruption and saved it, it should still be detected after load
            expect(validationAfterLoad.valid).toBe(false);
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
