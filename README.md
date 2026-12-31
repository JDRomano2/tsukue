# Tsukue 机

**An unofficial, third-party tool for WaniKani.** Tsukue isn't made by or affiliated with WaniKani or Tofugu.

A free dashboard that runs on your own computer and shows your WaniKani progress in far more detail than WaniKani does. There is no flashcard or quiz mode on purpose; it's an analysis tool to use alongside WaniKani.

![Text coverage: a short story with every kanji colored by whether you know it](docs/screenshots/text-coverage.png)

- **Text coverage**: how much real Japanese (articles, books, song lyrics, your own text) you can read with what you've learned.
- **Progress**: SRS heatmap, review analytics with stricter accuracy measures, leeches and look-alike kanji, and a kanji frequency map.
- **Planner**: level-up critical path, pace projections, review workload forecast and a workload simulator.
- **History**: your WaniKani history rebuilt from assignment timestamps, a review calendar, a time machine, and daily snapshots kept in this browser.
- **Kanji**: JLPT, Joyo and frequency coverage grids, plus a radical → kanji → vocabulary relationship graph with reading diagrams and phonetic families.
- **Explorer**: every item in one filterable, sortable table with CSV and JSON export.

## Get started

You need a computer with a current web browser, and a WaniKani account. You don't need to know how to code.

1. **Install Node.js.** Download the LTS version from [nodejs.org](https://nodejs.org) and run the installer with its default options. Tsukue needs version 22.12 or newer.
2. **Download Tsukue.** Click the green **Code** button at the top of this page, then **Download ZIP**. Extract the ZIP to a folder you'll keep. (If you use git: `git clone https://github.com/JDRomano2/tsukue.git`.)
3. **Start it.** Open the folder and use the file for your computer:
   - **Windows:** double-click `start-windows.bat`. If Windows shows a "protected your PC" message, choose **More info**, then **Run anyway**.
   - **Mac:** double-click `start-mac-linux.command`. If macOS blocks it, open **System Settings → Privacy & Security**, scroll down, click **Open Anyway**, and then open the file again.
   - **Linux:** run `./start-mac-linux.command` in a terminal.

   The first start downloads a few packages, so it needs an internet connection. Tsukue then opens in your browser at <http://localhost:5173>.
4. **Add your WaniKani token.** On WaniKani's [API Tokens page](https://www.wanikani.com/settings/personal_access_tokens), generate a new token and leave every permission unticked, because Tsukue only reads. Paste it into Tsukue's **Settings** window and save. (The **Help** window that opens on your first visit has these steps too.) The first load downloads WaniKani's item list and takes a little longer than later ones.

Keep the start window open while you use Tsukue, and close it when you're done. Next time, repeat only step 3.

**Prefer a terminal?** `npm start` in the project folder does the same as the start files, including installing packages.

The **Help** button at the top of Tsukue explains what each tab is for, what the terms and colors mean, and common questions.

### Your data stays with you

Tsukue has no server and no accounts. Your token is saved in your browser and sent only to WaniKani. Imported books, saved lists and daily snapshots also stay in that browser, so use the same browser each time. The page also loads its fonts from Google Fonts, and fetches texts from GitHub, Wikipedia or Wikinews when you ask for one.

### Updating

- **ZIP:** download and extract it again, then start Tsukue from the new folder. Your settings and data carry over because they're in your browser.
- **git:** run `git pull`, then start Tsukue as usual.

### If something goes wrong

- **"Tsukue needs Node.js":** finish step 1, then open the start file again. If Node is already installed, open a terminal (PowerShell on Windows) in the Tsukue folder and run `npm start`.
- **"Another program is using port 5173":** close the other program. Tsukue always uses this address, because your browser stores your data separately for each one.
- **"The API token was rejected":** copy the whole token again from WaniKani and save it in **Settings**.
- **Anything else:** [open an issue](https://github.com/JDRomano2/tsukue/issues/new/choose). Please leave your token out of it.

## Screenshots

These use an invented level 16 account.

**SRS heatmap**
![Every WaniKani item as a tile, colored by SRS stage](docs/screenshots/progress.png)

**Level-up planner**
![Timeline of the kanji still needed for the next level](docs/screenshots/planner.png)

**Kanji relationships**
![Graph linking a kanji to its radicals, similar kanji and vocabulary](docs/screenshots/relationships.png)

## Text coverage tab

- **Colored text**: every kanji is colored by status. Known (meets your SRS threshold) is pink, in progress is amber, not learned yet is grey, and kanji WaniKani doesn't teach are light grey with a dotted underline. Hover or tap a kanji for its meaning, readings, level, SRS stage and the WaniKani vocabulary word it belongs to.
- **Coverage stats**: kanji coverage over every occurrence, word coverage (words with kanji that are WaniKani vocabulary you know), distinct kanji coverage, and readable characters (kana plus known kanji).
- **Vocabulary layer**: a Japanese tokenizer (kuromoji, IPADIC dictionary) splits the text into words and matches them against WaniKani vocabulary, including inflected forms (食べられなかった → 食べる, 勉強していました → 勉強する). Words you know are underlined, okurigana and endings included. Kanji you know inside a word you don't know get an amber highlighter mark, and **Words to learn next** lists the unknown WaniKani words in the text, flagging those whose kanji you already know. The layer follows the SRS threshold and the what-if level.
- **Grammar layer** (toggle above the text): particles are colored by role (topic/subject, case, linking nouns, joining clauses, focus, sentence endings), using the tokenizer's part-of-speech subtype to pick the meaning: から after a clause is "because", after a noun "from"; が is the subject marker or "but". Conjugation chains are broken down step by step (食べられなかった → eat → can / be ~ed → not → past), and about 45 set phrases are recognised (ている, てしまう, なければならない, かもしれない, ことができる, たことがある, そうだ hearsay vs. "looks like", …). Hover for an explanation; click to pin the tooltip and follow its links to the matching Tae Kim lesson and the JMdict entry (via Jisho).
- **Kana**: shown neutral by default (WaniKani assumes you can read kana; they still count as readable characters). "Color kana as known" colors them like known kanji.
- **What if**: turn on "What if I were level N" (slider, or click a bar in the level chart) to see what the text looks like and how coverage changes once every kanji up to level N is learned. Kanji you'd gain show in purple.
- **Coverage by level chart**: kanji coverage of the current text at each WaniKani level 1–60, with today's coverage marked.
- **Kanji to learn next**: unknown kanji in the text, most frequent first, with their WaniKani level.
- **Text sources**
  - Built-in public-domain excerpts (work offline)
  - Aozora Bunko (青空文庫): 8 classic works, opening / random passage / whole work, via the `aozorahack/aozorabunko_text` mirror on GitHub
  - Japanese Wikipedia: random article or by title
  - Japanese Wikinews: random article
  - **Books**: import an EPUB or a .txt file (UTF-8 or Shift_JIS; Aozora Bunko files are split at their own headings, other text at 第一章-style headings or into ~8,000-character parts). A per-chapter strip and table show kanji by status for every chapter; your chapter and scroll position are saved, with Continue / Previous / Next. Books are stored in this browser's IndexedDB only and survive "Clear cache".
  - **Lyrics**: paste song lyrics for a line-by-line panel (colored kanji, a coverage bar per line, fully readable lines, repeated chorus lines marked ×n).
  - Paste your own text
- **Known outside WaniKani** (collapsible panel): add kanji and words you know from Anki, JPDB, Bunpro or any list, and they count as known in text coverage, books and lyrics (toggle). Import by pasting, from a file (plain list, Anki "Notes in Plain Text" export, CSV/TSV first column, JPDB-style JSON with `spelling`/`character` fields), or live from Anki through the AnkiConnect add-on (deck, field, minimum interval). Furigana like 漢字[かんじ] and HTML are stripped. A chart shows, for each WaniKani level, which kanji you know from WaniKani, elsewhere, both or neither, and which WaniKani levels you've already covered.
  - Limits: Bunpro and JPDB don't offer a browser-friendly public API this app could verify, so they come in through exports or pasted lists, not a live sync. AnkiConnect needs Anki running and this page's address (e.g. `http://localhost:5173`) in its `webCorsOriginList`. Outside knowledge doesn't change the Progress, Planner or Kanji tabs.

## Progress tab

- **SRS heatmap**: every WaniKani radical, kanji and vocabulary item as one tile, grouped by level (radicals, kanji, vocabulary in columns; filter to one type). Radicals without a Unicode character show WaniKani's image. Color by SRS stage, lifetime accuracy, leech score or time to next review. Dense mode shows all ~9,400 items at once; Characters mode shows each tile's kanji or word. Each level shows how many of its kanji are at Guru or above, with a tick at the 90% level-up mark. Stacked bars summarise radicals, kanji and vocabulary by stage. Hover any tile for meaning, reading, accuracy, streaks, last and next review.
- **Review analytics** (from `/review_statistics`): overall, meaning and reading accuracy; accuracy by item type (radicals, kanji, vocabulary, kana vocabulary), by current SRS stage and by level; an accuracy distribution; a weekday × hour heatmap of when you review plus accuracy by hour; and a sortable worst-items table with leech scores (misses ÷ current streak^1.5, the community's usual definition).
  - Radicals and kana vocabulary are quizzed on meaning only. The API copies their meaning counts into the reading fields, so those are ignored.
  - WaniKani's `/reviews` endpoint no longer returns history, so the time-of-day views use each item's **latest** review: the review statistic's update time and whether that answer was right (a current streak above 0).
- **Accuracy measure** switch (WaniKani / per review / strict): WaniKani's own percentage counts each answer, so a missed meaning that you get right on the retry still counts as half right. *Per review* treats a review session as passed only if both halves were right the first time; *strict* counts any miss as a failed review. The by-stage, by-level and distribution charts follow the switch, and a comparison panel shows all three side by side, the hardest levels, meaning vs reading accuracy per item, and a daily trend from local snapshots.
- **Leeches and look-alikes**: leeches by level (stacked by type, with at-risk items), a leech-score histogram, the weakest visually similar pairs, and a network of WaniKani's visually similar kanji (your started kanji, up to your level, or all of WaniKani) where links between two weak kanji are drawn thick and red. Click a kanji to open it in the relationship graph.
- **Kanji frequency map**: where kanji fall in real-text frequency rankings for three corpora (Wikinews, Wikipedia, Aozora Bunko novels). A rank-ordered tile map (top 1,000 / 2,500 / 6,000) colored by your SRS stage or WaniKani level, the share of running text your known kanji cover, known kanji in the top 100…3,000, a cumulative coverage curve, coverage gained per WaniKani level, a dot plot of each level's kanji ranks, and the most frequent kanji you don't know yet.
  - Frequency data: [scriptin/kanji-frequency](https://github.com/scriptin/kanji-frequency), CC BY 4.0, bundled in `src/freq-data.ts` (regenerate with `node scripts/build-freq.mjs`).

## Planner tab

- **Level-up critical path**: a Gantt chart of every kanji you still need for this level's 90% Guru mark, including radicals that unlock them, built from WaniKani's SRS intervals (reviews land on the hour, levels 1–2 use the accelerated intervals). Shows the earliest possible level-up time with a slack setting for how quickly you do reviews.
- **Time per level** for your history (runs split at resets), with your median and fastest levels.
- **Projections** to level 60 and to a target level at your median pace, your fastest pace, and a custom pace slider.
- **Review forecast**: upcoming reviews by hour or day, split by item type or SRS stage.
- **Simulator**: lessons per day, accuracy, review sessions per day, apprentice cap and horizon, run as an hour-by-hour simulation averaged over several runs, giving daily reviews, apprentice load and level-ups.

## History tab

- Item counts by SRS state over time, weekly unlocks / passes / burns, a calendar heatmap (by metric and year), and a **time machine** slider (with play) that redraws every item as it stood on any past date. All of this is rebuilt from assignment timestamps, so it needs no stored history. A reset clears the dates of the items it covers, so these views show your current run.
- **Snapshots**: each time the app loads, it saves a small daily snapshot (stages, review counts, accuracy, queue size) in IndexedDB under `keep:` keys, which "Clear cache" leaves alone. Trends that the API can't rebuild (daily accuracy, queue size) come from these and grow over time.

## Kanji tab

- **Coverage grids** for JLPT N5–N1, Joyo grades and newspaper frequency bands: one tile per kanji, colored by SRS stage or WaniKani level, with coverage bars, editable JLPT goals, and when WaniKani teaches each group.
- **Relationship graph**: radicals → kanji (plus visually similar kanji) → vocabulary grouped by reading, with zoom, pan, search and a back stack. A reading diagram shows on'yomi and kun'yomi with rendaku and other sound changes, and the **phonetic family** panel shows the kanji's 形声 phonetic component, its readings, and family members that follow or break the pattern (Keisei data).

## Explorer tab

- All ~9,400 items in a table or tile grid with text search, level range, type, SRS stage, JLPT, leech score, accuracy, due window and reviewed-only filters, plus saved filters. Sort by any column, export the filtered rows as CSV or JSON, and click a row to open it in the relationship graph.

## For developers

```bash
npm install
npm run dev      # opens http://localhost:5173
npm test         # unit tests for the analysis code
npm run build    # type-check and static build in dist/
```

If no token is saved in **Settings**, the app falls back to `VITE_WK_API_KEY` from `.env.local` (git-ignored; see `.env.example`). Anything in a `VITE_*` variable is embedded in the built bundle, so clear `.env.local` before building a copy you publish anywhere.

**Settings** also controls which SRS stage counts as "known" (default Guru).

## How it works

- `src/api.ts` fetches `/user`, `/subjects` (radicals, kanji, vocabulary), `/assignments` and `/review_statistics`, following pagination and backing off on rate limits. Subjects are cached in IndexedDB and refreshed incrementally with `updated_after` once a day.
- `src/analysis.ts` is pure and unit tested: kanji status, coverage stats, the level curve, and word segmentation. `segmentWords` joins up to 4 tokenizer morphemes and looks them up in WaniKani vocabulary as written and with the last one in dictionary form, then pulls a matched verb or adjective's inflected ending into the word. Kana-only WaniKani vocabulary matches only whole content words of 2+ characters. 々 counts as a repeat of the kanji before it.
- `src/tokenizer.ts` builds the kuromoji tokenizer from its dictionary files; `src/tokenizer.worker.ts` runs it in a Web Worker and `src/morph.ts` caches results per text. The dictionary (~18 MB, cached by the browser after the first load) is served from `node_modules/kuromoji/dict` at `/kuromoji-dict/` in dev and copied to `dist/kuromoji-dict/` on build (see `vite.config.ts`). Until it loads, or if it fails, a dictionary-only greedy matcher is used and word coverage is marked approximate. To keep the worker small (about 57 MB instead of 132 MB), `buildTokenizer` drops kuromoji's zero padding and the reading and pronunciation fields nothing here uses, and serves the surface-form index from the packed file instead of a parsed object; `tests/tokenizer.test.ts` checks the output still matches kuromoji's own loader. The worker shuts down after 3 idle minutes and restarts (about a second, from the browser cache) when a new text needs tokenizing.
- The Progress, Planner, History, Kanji and Explorer tabs are loaded with `import()` the first time they are opened, so their code and bundled data (frequency lists, Keisei) stay out of the startup bundle.
- `src/grammar-data.json` is the curated explanation table (particles, auxiliaries, auxiliary verbs, set-phrase patterns, guide links), written for this project. `src/grammar.ts` (pure, unit tested against real kuromoji output) matches set phrases first, then groups a verb, adjective or noun with its auxiliaries into a chain, then looks up the remaining particles by surface and POS subtype. `src/grammar-view.ts` builds the tooltip and legend.
- `src/progress.ts` holds the pure, unit-tested Progress analytics; `src/progress-view.ts` renders the tab. Review statistics are cached per user in IndexedDB and refreshed with `updated_after`.
- `src/samples.ts` fetches and cleans the text sources (Aozora ruby/annotation markup is stripped).
- Pure, unit-tested modules behind each newer view: `planner.ts` (critical path, projections, forecast, simulator), `history.ts` and `snapshots.ts`, `kanji-grids.ts`, `explorer.ts`, `graph.ts` (reading groups, phonetic families), `leeches.ts` (look-alike network and layout), `books.ts` (zip/EPUB/TXT parsing, chapter coverage) and `external.ts` (list parsing, AnkiConnect, WaniKani overlap). Each has a `*-view.ts` that renders it. `ui-common.ts` holds the shared chart and tooltip helpers.
- Extra API endpoints: `/level_progressions`, `/resets` and `/spaced_repetition_systems`.

## Notes and limits

- **Free WaniKani accounts** see items from levels 1–3 only, because WaniKani asks tools not to show content above the level a subscription includes. Subscribers see all 60 levels.
- Word coverage counts words that contain kanji. A word WaniKani doesn't teach (names, rarer compounds) counts as not known, so word coverage is a conservative number.
- Tokenizer splits aren't perfect, especially in older literary Japanese.
- The grammar layer inherits the tokenizer's mistakes. Some things it can't decide: られる can be passive, potential or honorific, and the tooltip says so rather than guessing; a few rare verbs get mis-split (来させられた). Explanations are short summaries, not a full grammar.
- Very long texts render the first 30,000 characters; statistics always cover the whole text.

## Support Tsukue

Tsukue is free. If it helps you, you can [buy me a coffee](https://buymeacoffee.com/jdromano2).

## License

GPL v3, because the app bundles the GPL-licensed Keisei phonetic-component data. See [NOTICE.md](NOTICE.md) for every bundled data source and its license.

WaniKani is a product of Tofugu LLC.
