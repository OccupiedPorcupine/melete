# Melete architecture

Melete is a single-user, local-first notebook. The current release runs in a browser and works without a network after the first successful load. The server only serves files. **There is no remote backup or synchronization yet.** See [Development](DEVELOPMENT.md) for startup, testing and update instructions.

## Running system

~~~mermaid
flowchart LR
  Server[Static server] -->|install or update| Worker[Service worker]
  Worker <--> Cache[Versioned shell cache]
  Worker -->|HTML, JS, CSS and icons| App[Melete editor]
  App <--> DB[(IndexedDB)]
  App <--> Prefs[Local preferences]
  DB -->|Image blobs| View[Temporary image URLs]
  View --> App
~~~

| Area | Current responsibility |
| --- | --- |
| [index.html](app/index.html) and [style.css](app/style.css) | App shell, light and dark themes, desktop sidebar, phone drawer and mode-specific controls |
| [app.js](app/app.js) | Library, IndexedDB, note tree, editing commands, drag targets and rendering |
| [inline.js](app/inline.js) | Convert a mixed Body selection to ordered text and image references, and restore the caret |
| [search.js](app/search.js) | Match titles and block text in memory and build plain-text excerpts. No DOM access or stored index. |
| [notes.js](app/notes.js) | Derive display names and image references from a note. |
| [marks.js](app/marks.js) | Find tasks and links in plain text and draw them in Read. |
| [trash.js](app/trash.js) | Trash dialog. Restoring and erasing stay in app.js. |
| [sw.js](app/sw.js) | Install static files as a single shell, activate a complete replacement and discard only old Melete shell caches |
| [offline.mjs](tests/offline.mjs) | Disposable Chrome profile and loopback server for migration and offline checks |

The current app uses JavaScript modules without a build step. Python runs the development file server. It does not process note data. TypeScript, Vite, Tiptap, KaTeX and a server database are options for future work, not dependencies of this release.

## Data and ownership

IndexedDB database `melete` uses schema version 2. Version 1 libraries gain an empty folders store. Existing notes without a folder are at the root. Close older tabs if they block the upgrade. A shell update and a database upgrade are independent operations.

| Store | Key and content |
| --- | --- |
| notes | Stable note ID, title, update time, optional folder ID, optional pin and trash times and ordered block tree |
| folders | Stable folder ID, name and parent ID. An empty parent denotes the library root. |
| images | Stable asset ID mapped to the original binary blob |

The browser origin and profile own this database. Switching hostnames, ports, profiles or browsers can make the library appear empty. Clearing site data or storage eviction can remove it. Keep one editing tab open at a time. Concurrent writers can overwrite one another. Do not depend on this release as the only copy of important material.

Local storage holds the theme, last note, recent note IDs, current folder, sidebar width and manual note order. These are device preferences. Folder membership belongs to note data. Before a manual reorder, notes sort by most recently updated. An active note can move without changing its ID or body. Explorer renders a tree with expanded IDs in local storage. Moving a folder changes only its parent ID after checking for cycles and duplicate names in the same IndexedDB transaction. A Move menu supports keyboard and touch. Inline rename keeps IDs stable and records the change in session history.

### Trash

A trashed note stays in the notes store with a `trashed` time and is left out of Explorer, Recent, pins, ordering and search. Restoring removes the time. Deleting forever removes the record and any image no remaining note uses, in one transaction, and drops its session history. There is no automatic expiry. Sync will need a deletion record for erased notes.

### Sidebar

Outline can sit below Explorer, replace the library or occupy a second column beside it. The Outline header supports dragging and the grip opens a position menu. The live preview updates the layout while preserving the original hit areas. Escape, lost pointer capture and out-of-bounds release cancel the preview. Only confirmed choices update the device preference `outlineDock`. At 800 CSS pixels or narrower, the second column falls back to the stacked drawer without overwriting the preference. Reduced motion disables placement animations.

- [Panels](app/panels.js) manages three independent disclosures and a draggable, keyboard-adjustable Explorer and Outline divider. Device preferences store the split and collapsed sections. Recent keeps up to eight distinct opened IDs in access order, independent of edit timestamps.
- [Explorer actions](app/actions.js) provides the ellipsis and context menus, F2 and double-click rename, and child creation. The app owns validation, transactions and history. Selecting a folder sets the creation destination. Select Library to return to the root.
- [Outline](app/outline.js) walks the whole active note, including folded branches and headings inside columns. Disclosure state belongs to the device and note. Navigating to a hidden heading opens its ancestors in the article. Heading input updates the corresponding link without rebuilding the editor.

## Tree and editing rules

Every block has a stable ID and an ordered children array. Moving a heading moves its subtree. A layout pair has exactly two children. Removing one side unwraps the other. A pair does not increase heading depth. On narrow screens its children stack in reading order.

- A root heading is a chapter unless explicitly created as a section. Nested headings are sections. A single-line input displays legacy multiline headings with spaces. Editing one commits its single-line value.
- Enter in a chapter creates a section. Enter in a named section creates a Body. Enter in an empty section keeps its ID, converts it to a Body and promotes any existing children. Deleting an empty heading also preserves descendants.
- A Body is stored as type `text`. Enter keeps writing in the same block. Command or Control plus Enter splits at the selection. A split of a direct column child puts the new Body after the row.
- Text-only bodies use a textarea. A body with images uses a plain-text editable surface. Its ordered `parts` array is authoritative. The `text` field contains the concatenated text. List shortcuts currently apply to text-only bodies. Rich-text marks remain [future work](https://github.com/OccupiedPorcupine/melete/issues/4).
- Tasks are lines that start with ☐ or ☑. Links are the addresses themselves or `[label](address)`. Both stay in `text` and `parts` as typed. Read draws them as elements built from text and accepts only http, https and mailto. Checking a task is the one content change Read allows.
- Arrange shows parent guides, insertion hints, and named icon controls for sibling order, nesting, outdenting, stacking and removal. Nest targets a preceding heading. Outdent moves the subtree after its parent. A parent with children requires confirmation to delete. Drag previews apply the same move to a temporary block tree. The original remains the hit target until release. Cancellation discards the preview without saving.

### Session history

Command or Control + Z undoes edits across modes. Add Shift to redo. The session holds up to 80 changes, grouping consecutive typing in the same field within 750 ms. Each entry stores the affected note or folder or the sidebar order. Image data stays in IndexedDB. Replaying a change saves its result locally. A new edit clears redo. Reloading clears the history stacks. Navigation and preferences stay separate. This single-tab mechanism does not resolve concurrent edits or replace revision backups.

### Example of a stored body

~~~json
{
  "id": "example-body",
  "type": "text",
  "text": "Before and after",
  "parts": ["Before ", {"image": "example-asset"}, "and after"],
  "children": []
}
~~~

When an image is pasted into a Body, Melete splits the selected text, inserts an asset ID and places the caret after the image. Without an active Body it creates one. Older standalone image blocks upgrade in memory using their original IDs and persist on a subsequent save. No HTML or blob URL is stored. Blob URLs are recreated from IndexedDB and released on note switches.

The note and pending blobs are written in one read-write transaction. The save indicator waits for transaction completion. On failure keep the tab open. There is no durable recovery queue for failed writes yet. Removing an image from a note does not yet reclaim its blob. Erasing a note does. A future cleanup must account for references from retained revisions.

## Offline updates and verification

The service worker caches a versioned list of static assets. Bump the cache version and update the asset list together. Installation reloads each resource and activates only after the complete cache is populated. The new worker claims open tabs. Existing documents keep their in-memory state until the user refreshes. Never clear the note database to resolve a stale shell.

The desktop smoke test seeds an older database and stale cache, upgrades both, checks keyboard and layout actions, inserts an image between words and closes the tab. It stops the server before reopening, then checks the text, blob, theme assets, folder placement, ordering and split behavior. Synthetic events verify handlers. They do not establish real touch behavior, iPhone storage retention or how a particular browser refreshes its tab icon.

## Proposed architecture, not shipped

| Boundary | Decision or open question |
| --- | --- |
| [Sync and recovery](https://github.com/OccupiedPorcupine/melete/issues/5) | Keep local replicas. Proposed private service stores versioned note snapshots with asset references. Confirm complete transfers before advancing the current revision. Use original edit time for last-write-wins and retain the losing revision. Parent links distinguish stale edits from sequential edits. Restore as a new revision. Define clock ties, deletion records, device authentication and independent backups before rollout. |
| [Scientific figures](https://github.com/OccupiedPorcupine/melete/issues/6) | Persist editable source, inputs, a still and optional geometry. Rotate saved geometry only while visible. Keep generated figures outside source control. |
| [AI worker](https://github.com/OccupiedPorcupine/melete/issues/7) | A local outbox queues the selected provider, target revision and request. The proposed server runs restricted CLI adapters, validates structured responses and returns a preview. No arbitrary generated code execution or silent provider switching. Hosted inference sends selected data outside the local network. |
| [Classroom files](https://github.com/OccupiedPorcupine/melete/issues/8) | Preserve original attachments. Prioritize PDF and slide viewing. Independent workspace panes should not change the exported note layout. |
| [Portability](https://github.com/OccupiedPorcupine/melete/issues/9) | Export Markdown with relative assets and PDF with paginated content and still figures. Neither substitutes for a full backup. |

Track behavior changes in issues and update this guide with each change to persisted data or service boundaries. Keep private libraries, captures, local configuration and planning material out of the public repository.
