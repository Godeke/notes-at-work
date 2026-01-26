# Manual Testing Guide: Backlinks Stability Fix

## Overview

This guide provides comprehensive manual testing instructions for verifying the backlinks stability fix. The fix ensures that backlinks are preserved when notes are edited, deleted, and persisted across application restarts.

## Prerequisites

1. **Clean Environment**: Start with a fresh data directory or backup your existing notes
2. **Application Running**: Start the application with `npm start`
3. **Developer Tools**: Open Electron DevTools (View → Toggle Developer Tools) to monitor console logs

## Test Suite

### Test 1: Create Notes with Links

**Objective**: Verify that creating notes with wiki-style links correctly establishes forward and backward links.

**Steps**:

1. **Create Note A**:
   - Click "Create Note" button
   - Enter title: `Project Overview`
   - Enter content:
     ```markdown
     # Project Overview
     
     This project has several components:
     - [[Architecture Design]]
     - [[Implementation Plan]]
     - [[Testing Strategy]]
     ```
   - Save the note (Ctrl+S or click Save)

2. **Create Note B**:
   - Click "Create Note" button
   - Enter title: `Architecture Design`
   - Enter content:
     ```markdown
     # Architecture Design
     
     The architecture follows these principles:
     - Modular design
     - Clear separation of concerns
     
     Related: [[Project Overview]]
     ```
   - Save the note

3. **Create Note C**:
   - Click "Create Note" button
   - Enter title: `Implementation Plan`
   - Enter content:
     ```markdown
     # Implementation Plan
     
     Implementation phases:
     1. Core functionality
     2. Testing
     3. Documentation
     
     See also: [[Project Overview]] and [[Architecture Design]]
     ```
   - Save the note

4. **Create Note D**:
   - Click "Create Note" button
   - Enter title: `Testing Strategy`
   - Enter content:
     ```markdown
     # Testing Strategy
     
     We will use:
     - Unit tests
     - Property-based tests
     - Integration tests
     ```
   - Save the note

**Expected Results**:

- ✅ All notes are created successfully
- ✅ Links are clickable in the note content
- ✅ Backlinks panel shows correct inbound links:
  - `Project Overview`: Should show 3 backlinks (Architecture Design, Implementation Plan, Testing Strategy)
  - `Architecture Design`: Should show 2 backlinks (Project Overview, Implementation Plan)
  - `Implementation Plan`: Should show 1 backlink (Project Overview)
  - `Testing Strategy`: Should show 1 backlink (Project Overview)
- ✅ No console errors

**Validation**:
- Click on each note and verify the backlinks panel displays the correct inbound links
- Click on backlinks to navigate between notes

---

### Test 2: Edit Notes and Verify Backlinks Preserved

**Objective**: Verify that editing a note preserves its inbound backlinks (the core bug fix).

**Steps**:

1. **Edit Note with Backlinks**:
   - Select `Architecture Design` (which has backlinks from Project Overview and Implementation Plan)
   - Note the current backlinks in the backlinks panel
   - Edit the content to add new text:
     ```markdown
     # Architecture Design
     
     The architecture follows these principles:
     - Modular design
     - Clear separation of concerns
     - **NEW: Scalability considerations**
     
     Related: [[Project Overview]]
     ```
   - Save the note (Ctrl+S)

2. **Verify Backlinks Preserved**:
   - Check the backlinks panel for `Architecture Design`
   - Should still show 2 backlinks: Project Overview, Implementation Plan

3. **Edit Note to Add Outbound Links**:
   - Still on `Architecture Design`
   - Add a new link to Testing Strategy:
     ```markdown
     # Architecture Design
     
     The architecture follows these principles:
     - Modular design
     - Clear separation of concerns
     - **NEW: Scalability considerations**
     
     Related: [[Project Overview]]
     Testing: [[Testing Strategy]]
     ```
   - Save the note

4. **Verify Backlinks Still Preserved**:
   - Check backlinks panel for `Architecture Design`
   - Should still show 2 backlinks: Project Overview, Implementation Plan
   - Navigate to `Testing Strategy`
   - Should now show 2 backlinks: Project Overview, Architecture Design

5. **Edit Note to Remove Outbound Links**:
   - Go back to `Architecture Design`
   - Remove the link to Project Overview:
     ```markdown
     # Architecture Design
     
     The architecture follows these principles:
     - Modular design
     - Clear separation of concerns
     - Scalability considerations
     
     Testing: [[Testing Strategy]]
     ```
   - Save the note

6. **Verify Backlinks Updated Correctly**:
   - Check backlinks panel for `Architecture Design`
   - Should still show 2 backlinks: Project Overview, Implementation Plan (inbound links preserved)
   - Navigate to `Project Overview`
   - Should now show 2 backlinks (not 3): Implementation Plan, Testing Strategy (Architecture Design removed)

**Expected Results**:

- ✅ Inbound backlinks are preserved after editing note content
- ✅ Inbound backlinks are preserved when adding new outbound links
- ✅ Inbound backlinks are preserved when removing outbound links
- ✅ Outbound links are updated correctly (forward links reflect new content)
- ✅ Bidirectional consistency is maintained
- ✅ No console errors

**Critical Validation**:
This test verifies the core bug fix. The inbound backlinks MUST remain stable across all edits.

---

### Test 3: Autosave and Backlinks

**Objective**: Verify that autosave preserves backlinks correctly.

**Steps**:

1. **Enable Autosave**:
   - Select any note (e.g., `Implementation Plan`)
   - Make a small edit (add a space or character)
   - Wait for autosave to trigger (should happen after a few seconds of inactivity)
   - Look for autosave indicator or console log

2. **Verify Backlinks After Autosave**:
   - Check the backlinks panel
   - Should show the same backlinks as before the edit
   - Navigate to a note that links to this note
   - Verify the link still works

3. **Make Multiple Rapid Edits**:
   - Type continuously in the note editor
   - Make several changes quickly
   - Wait for autosave to trigger
   - Verify backlinks are still correct

**Expected Results**:

- ✅ Autosave triggers correctly
- ✅ Backlinks are preserved after autosave
- ✅ Multiple rapid edits don't corrupt backlinks
- ✅ No console errors

---

### Test 4: Delete Notes and Verify Cleanup

**Objective**: Verify that deleting a note removes all references to it from the link graph.

**Steps**:

1. **Note Current State**:
   - Navigate to `Testing Strategy`
   - Note that it has backlinks from: Project Overview, Architecture Design
   - Navigate to `Project Overview`
   - Note that it has a link to Testing Strategy

2. **Delete a Note**:
   - Select `Testing Strategy`
   - Delete the note (if there's a delete button/option)
   - OR manually delete the file from `./data/notes/testing-strategy.md`
   - Refresh the note list or restart the app

3. **Verify Cleanup**:
   - Navigate to `Project Overview`
   - The link `[[Testing Strategy]]` should either:
     - Be marked as broken/invalid
     - OR still be clickable but lead nowhere
   - Check the backlinks panel for `Project Overview`
   - Should NOT show Testing Strategy in any backlinks

4. **Verify No Dangling References**:
   - Navigate through all remaining notes
   - Verify no backlinks panel shows `Testing Strategy`
   - Check console for any errors about missing notes

**Expected Results**:

- ✅ Deleted note is removed from the note list
- ✅ No backlinks reference the deleted note
- ✅ Forward links to deleted note are handled gracefully
- ✅ No console errors about dangling references
- ✅ Link graph integrity is maintained

---

### Test 5: Restart App and Verify Persistence

**Objective**: Verify that backlinks are correctly persisted to disk and restored on application restart.

**Steps**:

1. **Note Current State**:
   - Before closing the app, navigate through all notes
   - Document the backlinks for each note:
     - `Project Overview`: Should have backlinks from Implementation Plan, Architecture Design
     - `Architecture Design`: Should have backlinks from Project Overview, Implementation Plan
     - `Implementation Plan`: Should have backlinks from Project Overview
   - Take screenshots or write down the exact state

2. **Close the Application**:
   - Close the Electron window
   - Ensure the process is fully terminated

3. **Restart the Application**:
   - Run `npm start` again
   - Wait for the application to fully load

4. **Verify Persistence**:
   - Navigate to `Project Overview`
   - Check backlinks panel - should match the state before restart
   - Navigate to `Architecture Design`
   - Check backlinks panel - should match the state before restart
   - Navigate to `Implementation Plan`
   - Check backlinks panel - should match the state before restart

5. **Verify Links Still Work**:
   - Click on various wiki-style links in note content
   - Verify they navigate to the correct notes
   - Click on backlinks in the backlinks panel
   - Verify they navigate to the correct notes

6. **Check Index Files**:
   - Open `./data/notes/.indexes/` directory
   - Verify `titleIndex.json`, `contentIndex.json`, and `linkStats.json` exist
   - Open `linkStats.json` in a text editor
   - Verify it contains correct forward and backward link data

**Expected Results**:

- ✅ All backlinks are preserved after restart
- ✅ Link graph state matches pre-restart state
- ✅ All links are clickable and functional
- ✅ Index files are correctly saved and loaded
- ✅ No console errors on startup
- ✅ No data loss or corruption

---

### Test 6: Complex Link Graph

**Objective**: Verify backlinks work correctly with a more complex link structure including circular links.

**Steps**:

1. **Create Circular Links**:
   - Edit `Project Overview` to link to `Architecture Design`
   - Edit `Architecture Design` to link to `Implementation Plan`
   - Edit `Implementation Plan` to link back to `Project Overview`
   - Save all notes

2. **Verify Circular Links**:
   - Navigate through the circular path: Project Overview → Architecture Design → Implementation Plan → Project Overview
   - Verify all links work correctly
   - Verify backlinks panels show correct inbound links at each step

3. **Edit a Note in the Circle**:
   - Edit `Architecture Design` (middle of the circle)
   - Add some new content
   - Save the note

4. **Verify Circle Integrity**:
   - Verify `Architecture Design` still has backlinks from `Project Overview`
   - Verify `Architecture Design` still links to `Implementation Plan`
   - Verify the circular navigation still works

5. **Create Multiple Links Between Same Notes**:
   - Edit `Project Overview` to mention `Architecture Design` multiple times:
     ```markdown
     # Project Overview
     
     See [[Architecture Design]] for details.
     
     The [[Architecture Design]] is comprehensive.
     ```
   - Save the note

6. **Verify No Duplicate Backlinks**:
   - Navigate to `Architecture Design`
   - Check backlinks panel
   - Should show `Project Overview` only ONCE (no duplicates)

**Expected Results**:

- ✅ Circular links work correctly
- ✅ Editing notes in circular link structures preserves backlinks
- ✅ Multiple mentions of the same link don't create duplicate backlinks
- ✅ Link graph maintains integrity with complex structures
- ✅ No console errors

---

### Test 7: Edge Cases

**Objective**: Test edge cases and boundary conditions.

**Steps**:

1. **Empty Note**:
   - Create a note with no content
   - Save it
   - Verify it appears in the note list
   - Verify it has no backlinks

2. **Note with Only Links**:
   - Create a note with only links, no other content:
     ```markdown
     [[Project Overview]]
     [[Architecture Design]]
     [[Implementation Plan]]
     ```
   - Save it
   - Verify all links work
   - Verify target notes show this note in their backlinks

3. **Invalid Link Syntax**:
   - Create a note with various link formats:
     ```markdown
     Valid: [[Project Overview]]
     Invalid: [Project Overview]
     Invalid: [[]]
     Invalid: [[  ]]
     ```
   - Save it
   - Verify only valid links are recognized
   - Verify no errors in console

4. **Special Characters in Note Titles**:
   - Create a note with title: `Design & Architecture (v2.0)`
   - Create another note that links to it
   - Verify the link works correctly
   - Verify backlinks work correctly

5. **Very Long Note**:
   - Create a note with lots of content and many links
   - Save it
   - Verify all links are processed correctly
   - Verify performance is acceptable

**Expected Results**:

- ✅ Edge cases are handled gracefully
- ✅ Invalid syntax doesn't crash the app
- ✅ Special characters are handled correctly
- ✅ Performance is acceptable with large notes
- ✅ No console errors

---

## Validation Checklist

After completing all tests, verify the following:

### Core Functionality
- [ ] Notes can be created with wiki-style links
- [ ] Links are clickable and navigate correctly
- [ ] Backlinks panel shows correct inbound links
- [ ] Editing notes preserves inbound backlinks (CRITICAL)
- [ ] Editing notes updates outbound links correctly
- [ ] Autosave preserves backlinks
- [ ] Deleting notes cleans up all references
- [ ] Application restart preserves all backlinks

### Data Integrity
- [ ] Bidirectional consistency maintained (A links to B ⟺ B has backlink from A)
- [ ] No duplicate backlinks
- [ ] No dangling references
- [ ] Index files are correctly saved and loaded
- [ ] Link graph state is consistent across restarts

### User Experience
- [ ] No console errors during normal usage
- [ ] No console warnings about corrupted data
- [ ] UI updates correctly after all operations
- [ ] Performance is acceptable
- [ ] Links and backlinks are always in sync

### Regression Testing
- [ ] All automated tests pass (`npm test`)
- [ ] No existing functionality is broken
- [ ] The specific bug (backlinks lost on edit) is fixed

---

## Troubleshooting

### If Backlinks Are Lost After Edit:
1. Check console for errors
2. Check `./data/notes/.indexes/linkStats.json` to see if data is corrupted
3. Run `npm run rebuild-index` to rebuild indexes from scratch
4. Report the issue with steps to reproduce

### If Links Don't Work:
1. Verify the target note exists
2. Check that the link syntax is correct: `[[Note Title]]`
3. Check console for errors
4. Verify the slug matches the note filename

### If App Crashes:
1. Check console for error messages
2. Check if index files are corrupted
3. Try deleting `.indexes` directory and restarting
4. Report the crash with error logs

---

## Success Criteria

The manual testing is successful if:

1. ✅ All tests pass without errors
2. ✅ Inbound backlinks are ALWAYS preserved when editing notes
3. ✅ Backlinks persist correctly across application restarts
4. ✅ Link graph maintains integrity in all scenarios
5. ✅ No console errors or warnings during normal usage
6. ✅ The specific bug (backlinks lost on edit) is completely fixed
7. ✅ User experience is smooth and reliable

---

## Reporting Issues

If you encounter any issues during manual testing:

1. **Document the Issue**:
   - Exact steps to reproduce
   - Expected behavior
   - Actual behavior
   - Screenshots if applicable
   - Console error messages

2. **Check Index Files**:
   - Include contents of `linkStats.json` if relevant
   - Note any corruption or unexpected data

3. **Provide Context**:
   - Which test scenario failed
   - State of the link graph before the issue
   - Any recent operations performed

4. **Severity**:
   - Critical: Backlinks lost or data corrupted
   - High: Links don't work or app crashes
   - Medium: UI issues or performance problems
   - Low: Minor inconsistencies or cosmetic issues

---

## Notes

- This manual testing complements the automated property-based tests
- Focus on real-world usage scenarios
- Pay special attention to the core bug fix (backlinks preservation during edits)
- Test both happy paths and edge cases
- Verify data persistence across restarts
- Report any unexpected behavior immediately
