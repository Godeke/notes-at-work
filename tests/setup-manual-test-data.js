#!/usr/bin/env node

/**
 * Setup script for manual testing of backlinks stability fix
 * 
 * This script creates a set of test notes with various link structures
 * to facilitate manual testing of the backlinks system.
 * 
 * Usage: node setup-manual-test-data.js
 */

const fs = require('fs');
const path = require('path');

const NOTES_DIR = path.join(__dirname, '..', 'data', 'notes');

// Ensure notes directory exists
if (!fs.existsSync(NOTES_DIR)) {
  fs.mkdirSync(NOTES_DIR, { recursive: true });
  console.log('✓ Created notes directory');
}

// Test notes to create
const testNotes = [
  {
    filename: 'project-overview.md',
    content: `# Project Overview

This project has several components:
- [[Architecture Design]]
- [[Implementation Plan]]
- [[Testing Strategy]]

## Goals

1. Build a reliable note-taking system
2. Implement stable backlinks
3. Ensure data persistence

## Status

Currently in development phase.
`
  },
  {
    filename: 'architecture-design.md',
    content: `# Architecture Design

The architecture follows these principles:
- Modular design
- Clear separation of concerns
- Scalability considerations

## Components

- IndexManager: Manages search indexes and link graph
- NotesService: Provides API for note operations
- FileManager: Handles file system operations

## Related

See [[Project Overview]] for context.
`
  },
  {
    filename: 'implementation-plan.md',
    content: `# Implementation Plan

Implementation phases:

1. **Phase 1**: Core functionality
   - File management
   - Basic indexing
   
2. **Phase 2**: Link system
   - Forward links
   - Backlinks
   
3. **Phase 3**: Testing
   - Unit tests
   - Property-based tests
   
4. **Phase 4**: Documentation
   - User guide
   - API documentation

## References

- [[Project Overview]] - Overall project context
- [[Architecture Design]] - Technical architecture
- [[Testing Strategy]] - Testing approach
`
  },
  {
    filename: 'testing-strategy.md',
    content: `# Testing Strategy

We will use multiple testing approaches:

## Unit Tests

- Test individual functions
- Test specific scenarios
- Test edge cases

## Property-Based Tests

- Test universal properties
- Generate random test cases
- Verify invariants hold

## Integration Tests

- Test component interactions
- Test end-to-end flows
- Test persistence

## Manual Testing

- Test user workflows
- Test UI interactions
- Test real-world scenarios

See [[Project Overview]] for project context.
`
  },
  {
    filename: 'backlinks-stability-fix.md',
    content: `# Backlinks Stability Fix

## Problem

Backlinks were being lost when notes were edited and saved.

## Root Cause

The \`updateNoteTokensAndLinks\` method in IndexManager was not preserving inbound backlinks during incremental updates.

## Solution

1. Preserve inbound backlinks before update
2. Update outbound links
3. Restore inbound backlinks after update

## Testing

- Unit tests for specific scenarios
- Property-based tests for universal properties
- Manual testing for real-world usage

## Related

- [[Testing Strategy]] - Overall testing approach
- [[Implementation Plan]] - Implementation phases
`
  },
  {
    filename: 'meeting-notes-2024-01-15.md',
    content: `# Meeting Notes - 2024-01-15

## Attendees

- Development team
- QA team

## Topics Discussed

1. **Backlinks Issue**
   - Discussed the backlinks stability problem
   - Reviewed the proposed fix
   - See [[Backlinks Stability Fix]] for details

2. **Testing Approach**
   - Agreed on dual testing strategy
   - Unit tests + property-based tests
   - See [[Testing Strategy]]

3. **Timeline**
   - Week 1: Fix core issue
   - Week 2: Add comprehensive tests
   - Week 3: Simplify frontend
   - See [[Implementation Plan]]

## Action Items

- [ ] Implement the fix
- [ ] Write tests
- [ ] Manual testing
- [ ] Deploy to production
`
  },
  {
    filename: 'circular-link-test.md',
    content: `# Circular Link Test

This note is part of a circular link structure for testing.

## Purpose

Test that circular links work correctly:
- Navigation works
- Backlinks are preserved
- No infinite loops

## Links

Next in circle: [[Architecture Design]]

## Notes

Circular links are a valid use case and should be supported.
`
  }
];

// Create test notes
let created = 0;
let skipped = 0;

testNotes.forEach(note => {
  const filePath = path.join(NOTES_DIR, note.filename);
  
  if (fs.existsSync(filePath)) {
    console.log(`⊘ Skipped ${note.filename} (already exists)`);
    skipped++;
  } else {
    fs.writeFileSync(filePath, note.content, 'utf8');
    console.log(`✓ Created ${note.filename}`);
    created++;
  }
});

console.log('\n' + '='.repeat(50));
console.log(`Summary: ${created} created, ${skipped} skipped`);
console.log('='.repeat(50));

if (created > 0) {
  console.log('\n📝 Test notes created successfully!');
  console.log('\nNext steps:');
  console.log('1. Start the application: npm start');
  console.log('2. Open the manual testing guide: MANUAL-TESTING-GUIDE.md');
  console.log('3. Follow the test scenarios');
  console.log('4. Use the checklist: MANUAL-TESTING-CHECKLIST.md');
} else {
  console.log('\n⚠️  All test notes already exist.');
  console.log('To recreate them, delete the existing notes first.');
}

console.log('\n💡 Tip: Open DevTools to monitor console logs during testing.');
console.log('   (View → Toggle Developer Tools)\n');
