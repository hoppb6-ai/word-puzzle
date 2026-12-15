# Word Puzzle

A personal phone app for learning and remembering complex words, phrases, US government and trades terms, plus a large general knowledge and trivia game.
Plain HTML, CSS and JavaScript. No accounts, no API keys. Progress is saved on the phone (localStorage), with a backup file option.

- `index.html`, `styles.css`, `app.js` — the app
- `data/words.js`, `data/gov.js`, `data/trades.js` — the word decks (`[term, meaning, example, memory hook]`)
- `data/trivia-*.js` — 40 trivia decks in 5 groups (`[question, answer, kind, fact]`). Wrong choices come from other answers of the same kind; year and number answers get nearby numbers. These files load after the first screen.
- Type-the-answer mode (off, blanks only, or every question) forgives case, accents, punctuation, a leading "the" and small typos; numbers must be exact, and an "I had it right" button undoes a wrong mark.
- Daily reminder: iPhone web apps can't send notifications by themselves, so the app makes a repeating calendar event (.ics or Google Calendar link) and shows an evening nudge on Today until 5 answers are in.
- Crosswords (Today screen): built on the phone from deck answers, with the meaning or trivia question as the clue. Mix, Words, Government, Trades, Trivia or My words; 9×9 or 11×11. Check letter, check word, reveal word; the puzzle in progress is saved. Finished words count as review answers (revealed ones as misses).
- Word lookups use the free dictionaryapi.dev service, with Wikipedia summaries as a fallback for phrases.

Hosted with GitHub Pages from the `main` branch root.
