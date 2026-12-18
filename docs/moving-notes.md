# Moving notes between collections

Use **Collection > Open Collection in New Window...** to work with two collections side by side. **Open Collection...** switches the current window. Choosing a collection that is already open brings its window forward. Clicking the app icon again restores an existing window.

Close the destination window before moving a note. Notes at Work needs exclusive access to the destination while it updates the files and indexes. If the destination is open, the move stops and the original note stays in place.

Open the note, then choose **Collection > Move Note to Other Collection** and a destination. The destinations are the app's recently opened collections; the current collection is excluded. Open another collection once to make it available here.

The app saves pending edits, transfers the Markdown file with its metadata, its managed attachment folder, and its revision history, and updates both collections' search indexes. You remain in the source collection. The result appears in the status area.

The note keeps its filename and any subfolder beneath the notes directory. If that filename exists anywhere in the destination's notes tree, or the destination already has attachments or history for it, the move stops without overwriting anything. Rename the note or choose another collection before retrying.

Wiki links are unchanged and resolve within each collection. Linked notes do not move automatically. Only the moved note's managed attachment folder follows it; external files and attachments belonging to other notes stay where they are.

The destination copy and indexes are written before removing the source note. Copy or index failures retain the source note and attempt to remove the incomplete destination copy. If cleanup cannot finish, the status message reports it. Moving notes through symbolic links or between overlapping collection directories is not supported.

On Windows the desktop app locks each collection locally until the window switches collections or its process exits. Windows releases the lock after a crash. This does not coordinate writes from command-line tools, older app versions, or another computer syncing the same folder.
