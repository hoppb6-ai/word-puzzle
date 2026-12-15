# Word Puzzle

A personal phone app for learning and remembering complex words, phrases, US government and trades terms, plus a large general knowledge and trivia game.
Plain HTML, CSS and JavaScript. No accounts, no API keys. Progress is saved on the phone (localStorage), with a backup file option.

- `index.html`, `styles.css`, `app.js` — the app
- `data/words.js`, `data/gov.js`, `data/trades.js` — the word decks (`[term, meaning, example, memory hook]`)
- `data/trivia-*.js` — 40 trivia decks in 5 groups (`[question, answer, kind, fact]`). Wrong choices come from other answers of the same kind; year and number answers get nearby numbers. These files load after the first screen.
- Word lookups use the free dictionaryapi.dev service, with Wikipedia summaries as a fallback for phrases.

Hosted with GitHub Pages from the `main` branch root.
