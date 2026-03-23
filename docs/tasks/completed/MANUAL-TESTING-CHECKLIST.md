# Manual Testing Checklist - Quick Reference

## Setup
- [ ] Clean data directory or backup existing notes
- [ ] Start application: `npm start`
- [ ] Open DevTools (View → Toggle Developer Tools)

---

## Test 1: Create Notes with Links (5 min)

- [ ] Create "Project Overview" with links to: Architecture Design, Implementation Plan, Testing Strategy
- [ ] Create "Architecture Design" with link to: Project Overview
- [ ] Create "Implementation Plan" with links to: Project Overview, Architecture Design
- [ ] Create "Testing Strategy" (no links)
- [ ] Verify backlinks panel shows correct counts for each note
- [ ] No console errors

**Expected Backlinks**:
- Project Overview: 3 (Architecture Design, Implementation Plan, Testing Strategy)
- Architecture Design: 2 (Project Overview, Implementation Plan)
- Implementation Plan: 1 (Project Overview)
- Testing Strategy: 1 (Project Overview)

---

## Test 2: Edit Notes - Preserve Backlinks (10 min) ⚠️ CRITICAL

- [ ] Edit "Architecture Design" - add new text
- [ ] Save and verify backlinks STILL show: Project Overview, Implementation Plan
- [ ] Edit "Architecture Design" - add link to Testing Strategy
- [ ] Save and verify backlinks STILL show: Project Overview, Implementation Plan
- [ ] Verify Testing Strategy now shows: Project Overview, Architecture Design
- [ ] Edit "Architecture Design" - remove link to Project Overview
- [ ] Save and verify backlinks STILL show: Project Overview, Implementation Plan
- [ ] Verify Project Overview now shows only: Implementation Plan, Testing Strategy
- [ ] No console errors

**Critical**: Inbound backlinks MUST be preserved through all edits!

---

## Test 3: Autosave (3 min)

- [ ] Select any note
- [ ] Make small edit and wait for autosave
- [ ] Verify backlinks unchanged
- [ ] Make multiple rapid edits
- [ ] Wait for autosave
- [ ] Verify backlinks unchanged
- [ ] No console errors

---

## Test 4: Delete Note (5 min)

- [ ] Note current backlinks for "Testing Strategy"
- [ ] Delete "Testing Strategy" note
- [ ] Verify it's removed from note list
- [ ] Verify no other notes show it in backlinks
- [ ] Verify links to it are handled gracefully
- [ ] No console errors about dangling references

---

## Test 5: Restart & Persistence (5 min) ⚠️ CRITICAL

**Before Restart**:
- [ ] Document current backlinks for all notes
- [ ] Take screenshots or write down state

**After Restart**:
- [ ] Close app completely
- [ ] Run `npm start`
- [ ] Verify all backlinks match pre-restart state
- [ ] Click links to verify they work
- [ ] Click backlinks to verify they work
- [ ] Check `./data/notes/.indexes/linkStats.json` exists
- [ ] No console errors

**Critical**: All backlinks MUST persist across restarts!

---

## Test 6: Complex Link Graph (5 min)

- [ ] Create circular links: Project Overview → Architecture Design → Implementation Plan → Project Overview
- [ ] Navigate the circle, verify all links work
- [ ] Edit middle note (Architecture Design)
- [ ] Verify circle still intact
- [ ] Add multiple mentions of same link in one note
- [ ] Verify no duplicate backlinks
- [ ] No console errors

---

## Test 7: Edge Cases (5 min)

- [ ] Create empty note - verify no errors
- [ ] Create note with only links - verify all work
- [ ] Create note with invalid link syntax - verify no errors
- [ ] Create note with special characters in title - verify links work
- [ ] Create very long note with many links - verify performance OK
- [ ] No console errors

---

## Final Validation

### Core Functionality ✅
- [ ] Notes created with links
- [ ] Links clickable and navigate correctly
- [ ] Backlinks panel accurate
- [ ] **Editing preserves inbound backlinks** ⚠️
- [ ] Editing updates outbound links
- [ ] Autosave preserves backlinks
- [ ] Delete cleans up references
- [ ] Restart preserves backlinks ⚠️

### Data Integrity ✅
- [ ] Bidirectional consistency maintained
- [ ] No duplicate backlinks
- [ ] No dangling references
- [ ] Index files saved/loaded correctly
- [ ] Link graph consistent across restarts

### User Experience ✅
- [ ] No console errors
- [ ] No console warnings
- [ ] UI updates correctly
- [ ] Performance acceptable
- [ ] Links and backlinks in sync

### Regression ✅
- [ ] Run `npm test` - all tests pass
- [ ] No existing functionality broken
- [ ] Original bug (backlinks lost on edit) is FIXED

---

## Time Estimate
- **Total**: ~40 minutes
- **Critical Tests**: Tests 2 & 5 (~15 minutes)

---

## Quick Issue Report Template

```
**Issue**: [Brief description]
**Test**: [Which test scenario]
**Steps**:
1. 
2. 
3. 

**Expected**: [What should happen]
**Actual**: [What actually happened]
**Console Errors**: [Any errors]
**Severity**: [Critical/High/Medium/Low]
```

---

## Success = All Checkboxes Checked ✅

If any checkbox fails, document the issue and investigate before proceeding.
