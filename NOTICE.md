# Notices and third-party data

This app bundles data from other projects. Because one of them (Keisei) is licensed under the
GNU General Public License v3, the app as a whole is distributed under **GPL v3** (full text in
[LICENSE](LICENSE)). If you share a build or the source, share it under the same terms.

| Data | Source | License | Bundled as | Regenerate |
| --- | --- | --- | --- | --- |
| Keisei (形声) semantic-phonetic compositions | [mwil/wanikani-userscripts](https://github.com/mwil/wanikani-userscripts) (wanikani-phonetic-compounds/db) by Mwil | GPL v3 | `src/keisei-data.ts` | `node scripts/build-keisei.mjs` |
| JLPT level, Joyo grade, stroke count, newspaper frequency | [davidluzgouveia/kanji-data](https://github.com/davidluzgouveia/kanji-data) | MIT | `src/kanji-data.ts` | `node scripts/build-kanji-data.mjs` |
| English kanji meanings (shown for kanji WaniKani doesn't teach) | [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) by the Electronic Dictionary Research and Development Group, via davidluzgouveia/kanji-data | CC BY-SA 4.0 | `src/kanji-data.ts` | `node scripts/build-kanji-data.mjs` |
| Kanji frequency in Wikinews, Wikipedia and Aozora Bunko | [scriptin/kanji-frequency](https://github.com/scriptin/kanji-frequency) | CC BY 4.0 | `src/freq-data.ts` | `node scripts/build-freq.mjs` |
| Japanese morphological dictionary (IPADIC) | [kuromoji](https://github.com/takuyaa/kuromoji.js) npm package | Apache 2.0 (code), IPADIC license (dictionary) | served from `node_modules` | `npm install` |

WaniKani data (subjects, assignments, review statistics and so on) is fetched live from the
WaniKani API with your own token and is never bundled. WaniKani is a product of Tofugu LLC; this
project is not affiliated with it.
