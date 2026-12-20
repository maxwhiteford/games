# Drawing

Draw with your finger. There are six tools (pencil, crayon, marker, paint brush, spray can and eraser), 24 colours and four brush sizes.
Every drawing saves by itself as you go. Home lists your drawings, newest first, so you can carry on with one or start a new one.
There are no accounts. Everything is saved in the browser on this device, and the game works offline once it has loaded.

## How it is built

- Plain HTML, CSS and JavaScript modules. There is no build step and nothing to install to run it.
- `js/brushes.js` has the tools, colours and sizes, and how each tool paints a stroke. Painting is deterministic: spray dots come from a seed kept with each stroke, so undo can rebuild the picture by painting the strokes again.
- `js/model.js` has undo/redo, fitting the paper to the screen, and dates in words. These are pure functions with no screen code.
- `js/store.js` saves drawings in IndexedDB (database `drawing`). The `drawings` store keeps each drawing's details and a small thumbnail. The `images` store keeps the full picture as a PNG. The chosen tool, colour and size go in `localStorage` under `drawing.v1.`.
- `js/screens/` has Home, the drawing screen and the slide-up panels. `js/app.js` switches between screens and handles the back button.
- `sw.js` saves every file for offline play. Its caches are named `drawing-…`. Saved drawings are not in the cache, so updates never touch them.

A drawing keeps the shape it was started in: 1200×1600 when the device is held upright, 1600×1200 when it is held sideways.
Undo covers the last 40 strokes made since the drawing was opened.
A drawing is saved 0.4 seconds after each stroke, when you leave it, and when the app goes into the background.
A new drawing is only kept once something has been drawn on it.

## Changing a file

Bump `VERSION` in `sw.js` every time any file changes. Players then see "A new version of Drawing is ready" on Home.
If a new file is added, list it in `FILES` in `sw.js` too.

## Tests

From this folder:

    npm test          # brushes, undo, dates and settings (Node 20+)
    npm run e2e       # real-browser run-throughs with Playwright and Chromium, including touch and offline

## Fonts

Fredoka and Nunito are under the SIL Open Font License. See `fonts/OFL-*.txt`.
