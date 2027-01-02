# Melete

A local-first notebook. See [Architecture](ARCHITECTURE.md) for the data model, design rationale and roadmap. Serve only the app directory. For local development run `python3 -m http.server 18430 --bind 127.0.0.1 --directory app` and open http://127.0.0.1:18430/ in a browser. Allow the first load to finish before testing offline. Remote installation requires HTTPS.

Notes and pictures live in IndexedDB for that browser profile and origin. Keep the same hostname and port. Clearing site data will remove notes. Sync, revision recovery and exports are pending. Use sample content until backups exist. Use one tab at a time.

Select Write and create a chapter. Press Enter in a chapter to create a section. Enter in a named section creates a Body inside it. An empty section becomes a Body in place. Paste a screenshot or choose Image at the Body cursor. Arrange exposes drag handles and move buttons. On desktop drop at the side of a block for a two-column row. Undo reverses the last arrangement before leaving mode.

Run `node tests/offline.mjs` from the project root on macOS with Chrome, Node 25 and Python 3. The smoke test uses a temporary Chrome profile and local port 18432. It simulates paste and layout handlers, closes the tab and reopens the notebook after stopping the server.

Run `node tests/everyday.mjs` for search, pins, trash, tasks and links. It uses port 18433, so it can run beside the smoke test. Set CHROME to the browser path outside macOS. Run `node tests/search.mjs`, `node tests/notes.mjs` and `node tests/marks.mjs` for the checks that need only Node.

Increment the shell cache version in app/sw.js whenever shipped shell files change.

### Writing and organizing

In a Body, Enter inserts a line. Command+Enter (Control+Enter on other keyboards) splits the block. In a text-only Body, start a line with a dash or asterisk and a space for bullets, or a number followed by a period and a space for numbering. Enter on a blank list item ends the list. Backspace or Delete on an empty block removes it, retaining children.

Start a note with Command+Option+N, or Control+Alt+N on other keyboards. It goes to the current folder. A note without a title is listed by its first line of text. Choose Pin in a note's actions menu to keep it above Recent.

Move to trash is in the same menu. Undo brings the note back, and so does Trash under Explorer. Notes stay there until you delete them forever.

Find a note searches titles, headings and body text. Title matches come first. Matches inside a note show an excerpt and open at that block, or at its folded heading.

Type `[] ` at the start of a line in a text-only Body for a task, or choose Tasks to convert the selected lines. Click a box to check it in Write or Read. Web addresses and `[label](https://example.com)` become links in Read. In Write, Command+click or Control+click opens an address.

Notes lists every note. Files starts in the active note’s folder. Choose + Folder to create and enter a folder. Choose + Note in Files to create a note in the current folder. Choose the ellipsis next to a note to reorder it or move it to any folder. Desktop users can drag notes to a folder or between notes. To move a note, open it, navigate to its destination and choose Move here. Use the up arrow to reach the parent folder. On desktop drag the divider, focus it and use arrow keys, or double-click it to reset.

### Updating a cached installation

Return to the same browser profile and origin. For example, localhost and 127.0.0.1 have separate libraries even on the same port. Never clear site data to fix an outdated interface. With the server online, refresh, wait until edits have saved and refresh once more after the new worker activates. Close older tabs at that origin if they block a database upgrade. Newer releases show a refresh action when an update takes control. A fresh shell replaces only obsolete Melete shell caches. It does not delete IndexedDB.

See [model selection and delegation guidance](codex.md) for agent-assisted development.
