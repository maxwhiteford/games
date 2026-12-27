# Drawing

Draw with your finger. There are six tools (pencil, crayon, marker, paint brush, spray can and eraser), 24 colours and four brush sizes.
The canvas fills the screen. The round button in the bottom-left corner opens the tools and sizes, and the one in the bottom-right opens the colours.
While a finger is drawing, all the buttons hide and can't be pressed, so a stroke that passes over one keeps drawing. They come back half a second after the finger lifts.
Every drawing saves by itself as you go. Home lists your drawings, newest first, so you can carry on with one or start a new one.
Everything is saved in the browser on this device, separately for each of the household's players, and the game works offline once it has loaded. When the household is signed in, each player's drawings follow them to their other devices (`../account/pictures.js`; see `../account/README.md`).

## How it is built

- Plain HTML, CSS and JavaScript modules. There is no build step and nothing to install to run it.
- `js/brushes.js` has the tools, colours and sizes, and how each tool paints a stroke. Painting is deterministic: spray dots come from a seed kept with each stroke, so undo can rebuild the picture by painting the strokes again.
- `js/model.js` has undo/redo, sizing and placing the canvas, and dates in words. These are pure functions with no screen code.
- `js/store.js` saves drawings in IndexedDB (database `drawing`). The `drawings` store keeps each drawing's details and a small thumbnail. The `images` store keeps the full picture as a PNG. The chosen tool, colour and size go in `localStorage` under `drawing.v1.`.
- `js/screens/` has Home, the drawing screen (with its tool and colour pickers) and the slide-up options panel. `js/app.js` switches between screens and handles the back button.
- Offline play comes from the site's one service worker, `/sw.js`, which saves every game. Drawing's files are listed under `drawing` there, and saved in caches named `site-drawing-…`. `../shared/offline.js` starts it. Saved drawings are not in the cache, so updates never touch them.

A new drawing is the shape of the screen it is started on, with the long side 1600 pixels (a 390×844 phone gives 739×1600).
It keeps that shape. Opened on a screen of much the same shape, it fills the screen. Opened on a different shape, or with the device turned the other way, it is shown whole with a frame round it.
Undo covers the last 40 strokes made since the drawing was opened.
A drawing is saved 0.4 seconds after each stroke, when you leave it, and when the app goes into the background.
A new drawing is only kept once something has been drawn on it.

## Changing a file

Bump Drawing's `version` in the site's `/sw.js` every time any file changes. Players then see "A new version of Drawing is ready" on Home.
If a new file is added, list it under `drawing` in `/sw.js` too. The site's `npm test` checks that the list is complete.

## Tests

From this folder:

    npm test          # brushes, undo, dates and settings (Node 20+)
    npm run e2e       # real-browser run-throughs with Playwright and Chromium, including touch and offline

## Fonts

Fredoka and Nunito are under the SIL Open Font License. See `fonts/OFL-*.txt`.
