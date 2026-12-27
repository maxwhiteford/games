# Word Tiles

A crossword game with letter tiles, for ages 10 and up, at `/words/` on the games site. It is an original game in the style of the classic crossword tile games. It has its own board (13 × 13, with its own pattern of bonus squares), its own tile set and its own name.

- **Play the computer.** Easy, Medium or Hard. Works offline.
- **Players on this device.** Two to four people pass one phone or tablet round. Each seat is one of the household's players or someone else, by name, and the result goes in the history of each household player who played. Between turns, the rack is covered until the next player taps to see their tiles. Works offline.
- **Play a friend online.** You get a link to send; whoever opens it plays you live on their own device. The server deals the tiles and checks every word, so neither player can see the other's tiles or cheat.
- **How to play.** An illustrated guide for people who have never played (`js/guide.js`).
- **Help while playing.** The score of a word shows before you play it, and words that aren't in the list are marked in red. Tap a tile then a square, drag tiles, or on a keyboard tap a square and type. Against the computer, the light bulb lays out its best move for you.

Nothing is rated. Results of games against the computer (wins, losses and best scores per level) and of games on this device are saved on the device, and follow the player to their other devices when the household is signed in. Everything is saved for the household's current player (see `../account/README.md`), whose name is the one friends see online.

## Rules

- Seven tiles each, from a bag of 80 letters and 2 blanks (worth nothing).
- The first word covers the star in the middle. After that, every play is in one line, with no gaps, and joins on to the board. Every word it makes counts.
- 2× and 3× letter squares, and 2× and 3× word squares (the star is a 2× word), count only on the turn they are covered. Using all seven tiles scores 40 more.
- You may swap tiles while the bag has seven or more, or pass.
- The game ends when the bag is empty and a player uses their last tile, or after everyone has scored nothing for two turns in a row. Tiles left on a rack count against their owner. A player who went out gains the total of everyone else's.
- Words not in the word list can't be played: there are no challenges.

## The word list

`words.txt` has about 106,000 words: English and British words from [SCOWL](http://wordlist.aspell.net/) (sizes up to 70), 2 to 13 letters long. Abbreviations and offensive words are left out. They are in three groups by how common they are: Easy plays only the first group, Medium the first two, and Hard all of them. Players may play any word in the list.

`tools/build-words.py` builds it; how to run it is at the top of that file. SCOWL's copyright and licence are in `COPYRIGHT-SCOWL.txt`, which is served next to the list and linked from the guide.

## Files

| Path | What it is |
|---|---|
| `index.html`, `css/app.css`, `js/app.js` | The app: home screen, the three kinds of game, the game screen. Uses the site's shared 10+ style (`../shared/`). |
| `js/engine.js` | The rules, with no DOM: the board, tiles, checking and scoring a play, and a whole game. Used by the page, the computer and the server. |
| `js/ai.js`, `js/ai-worker.js` | The computer player. The word list is kept as a letter tree, and every play the rack allows is found by trying each word that fits through each square next to the tiles on the board. Hard also weighs the tiles a play keeps. It runs in a Web Worker and takes about 50 ms a move at most. |
| `js/board.js` | Draws the board and tiles, for the game and the guide. |
| `js/guide.js` | How to play. `tests/guide.test.mjs` checks its worked examples score what it says. |
| `server/` | The `WordsRoom` Durable Object, one per online game, reached at `/words/ws/<room>`. It reads `words.txt` from the site's own files. Never served to browsers (see the site's `.assetsignore`). |
| `tests/` | `npm test`: the rules, the computer player and the guide. The site's `tests/site.e2e.mjs` plays all three kinds of game in a browser. |

The site's service worker, `/sw.js`, saves Word Tiles (and its word list) with every other game. Bump Word Tiles' `version` there when any file changes.
