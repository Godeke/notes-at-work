# Manual Testing Guide: Forward References

## Setup

1. Start the application:
   ```bash
   npm start
   ```

## Test Case 1: Create Forward Reference

1. Open or create a note (e.g., "test-note")
2. Add content with a link to a non-existent note:
   ```markdown
   This is a test of forward references.
   
   I want to write about [[future-topic]] later.
   ```
3. Save the note (auto-save should trigger)
4. **Expected Results:**
   - In the preview pane, `[[future-topic]]` appears as a red link with a "?" indicator
   - Hovering shows tooltip: "Click to create this note"
   - Console shows warnings (not errors):
     ```
     Forward reference: future-topic in forwardLinks[test-note] but not in titleIndex
     Forward reference: future-topic in backLinks but not in titleIndex
     ```
   - Note saves successfully despite warnings

## Test Case 2: Click Missing Link to Create Note

1. In the preview pane, click the red `[[future-topic]]` link
2. **Expected Results:**
   - Current note is saved if dirty
   - New note "future-topic" is created
   - New note opens in the editor
   - Note list updates to show "future-topic"
   - Console shows no more warnings about future-topic

## Test Case 3: Verify Backlink Relationship

1. With "future-topic" open, check the Backlinks panel
2. **Expected Results:**
   - Backlinks panel shows "test-note" as a backlink
   - Clicking "test-note" in backlinks opens that note

## Test Case 4: Verify Link Appearance Changed

1. Open "test-note" again
2. Look at the preview pane
3. **Expected Results:**
   - `[[future-topic]]` now appears as a blue link (normal link color)
   - No "?" indicator
   - No red color
   - Clicking it opens "future-topic"

## Test Case 5: Create Note Normally (Not via Link)

1. Create a new note "another-test"
2. Add content:
   ```markdown
   This links to [[another-future-note]].
   ```
3. Save and verify red link appears
4. Use the "Create" button to manually create "another-future-note"
5. **Expected Results:**
   - New note is created
   - When you open "another-test" again, the link is now blue
   - "another-future-note" shows "another-test" in its backlinks

## Test Case 6: Multiple Forward References

1. Create note "hub-note" with content:
   ```markdown
   Topics to explore:
   - [[topic-a]]
   - [[topic-b]]
   - [[topic-c]]
   ```
2. Save and verify all three appear as red links
3. Click `[[topic-a]]` to create it
4. **Expected Results:**
   - "topic-a" is created and opened
   - "topic-a" shows "hub-note" in backlinks
   - When you return to "hub-note", topic-a is blue but topic-b and topic-c are still red

## Test Case 7: Circular Forward References

1. Create note "note-x" with content: `Links to [[note-y]]`
2. Click the red link to create "note-y"
3. In "note-y", add content: `Links back to [[note-x]]`
4. **Expected Results:**
   - Both notes exist
   - Both show each other in backlinks
   - Both links are blue
   - No validation errors or warnings

## Validation Checks

Throughout testing, monitor the console for:
- ✓ Warnings (not errors) for forward references
- ✓ "Validation PASSED" messages
- ✓ No "Validation FAILED" messages
- ✓ Warnings disappear when referenced notes are created

## Visual Indicators

- **Missing note link**: Red text, "?" indicator, tooltip
- **Existing note link**: Blue text, underlined, no indicator
- **Backlinks panel**: Shows all notes that link to current note
- **Note list badges**: Show count of inbound links

## Cleanup

After testing, you can delete the test notes or keep them for future reference.
