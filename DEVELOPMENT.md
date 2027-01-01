# Melete

A local-first notebook. Serve only the app directory. For local development run `python3 -m http.server 18430 --bind 127.0.0.1 --directory app` and open http://127.0.0.1:18430/ in a browser. Allow the first load to finish before testing offline. Remote installation requires HTTPS.

Notes and pictures live in IndexedDB for that browser profile and origin. Keep the same hostname and port. Clearing site data will remove notes. Sync, revision recovery and exports are pending. Use sample content until backups exist. Use one tab at a time.

Select Write and create a chapter. With its heading selected, add a section or press Enter to create text inside it. Paste a screenshot or choose Image. Arrange exposes drag handles and move buttons. On desktop drop at the side of a block for a two-column row. Undo reverses the last arrangement before leaving mode.

Run `node tests/offline.mjs` from the project root on macOS with Chrome, Node 25 and Python 3. The smoke test uses a temporary Chrome profile and local port 18432. It simulates paste and layout handlers, closes the tab and reopens the notebook after stopping the server.

Increment the shell cache version in app/sw.js whenever shipped shell files change.
