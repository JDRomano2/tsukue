// The Help window: getting started, terms and colors, FAQ and credits. Loaded the first time it is
// opened. All text is static except the token state and the "known" stage from Settings.
import type { ViewId } from './context';
import { STAGE_LABELS, stageIndex } from './progress';
import { getThreshold, getToken } from './settings';
import { THRESHOLD_STAGE } from './types';
import { $, seg } from './ui-common';

export type HelpSection = 'start' | 'terms' | 'faq' | 'about';

const SECTIONS: [HelpSection, string][] = [
  ['start', 'Start here'],
  ['terms', 'Terms and colors'],
  ['faq', 'FAQ'],
  ['about', 'About'],
];

export interface HelpHooks {
  openSettings: () => void;
  openView: (v: ViewId) => void;
}

const REPO = 'https://github.com/JDRomano2/tsukue';
const TIP_URL = 'https://buymeacoffee.com/jdromano2';
const ext = (url: string, label: string) => `<a href="${url}" target="_blank" rel="noopener">${label}</a>`;

/** What each tab answers. Typed by ViewId, so a new tab won't compile until it's described here. */
const TABS: Record<ViewId, [name: string, answers: string]> = {
  coverage: ['Text coverage', 'How much of a real text can you read, and which kanji and words in it should you learn next? Works with samples, articles, books, lyrics and anything you paste.'],
  progress: ['Progress', 'Where does every item stand, how accurate are your reviews, and which items keep tripping you up?'],
  planner: ['Planner', 'When can you level up, when might you reach a goal level, and how many reviews are coming?'],
  history: ['History', 'How did you get here? Totals over time, a calendar of your activity, and every item as it stood on a past day.'],
  kanji: ['Kanji', 'How much of the JLPT, school-grade and newspaper kanji do you know, and how do kanji, radicals and words connect?'],
  explorer: ['Explorer', 'Which items match the conditions you choose? Filter and sort everything, then export it as CSV or JSON.'],
};

function startHtml(): string {
  const token = !!getToken();
  const tabs = (Object.keys(TABS) as ViewId[])
    .map((v) => `<dt>${token ? `<button type="button" class="help-link" data-go="${v}">${TABS[v][0]}</button>` : TABS[v][0]}</dt><dd>${TABS[v][1]}</dd>`)
    .join('');
  const setup = token
    ? ''
    : `<h3>Connect your WaniKani account</h3>
    <ol>
      <li>Open WaniKani's ${ext('https://www.wanikani.com/settings/personal_access_tokens', 'API Tokens page')} and generate a new token. Leave every permission unticked, because Tsukue only reads.</li>
      <li>Copy the token, paste it into Settings here, and save.</li>
      <li>Wait for the first load. It downloads WaniKani's item list, so it takes longer than later ones.</li>
    </ol>
    <p><button type="button" class="btn" data-settings>Add your token</button></p>`;
  return `<p>Tsukue shows your WaniKani progress in more detail than WaniKani does, and measures how much real Japanese you can read with it. You keep doing lessons and reviews on WaniKani.</p>
    ${setup}
    <h3>What each tab answers</h3>
    <dl class="help-dl">${tabs}</dl>
    <p>Most tiles, bars and kanji show details when you hover over them.${token ? ' Reload the page to fetch your latest reviews.' : ''}</p>`;
}

const letter = (cls: string, label: string) => `<span class="lg"><b class="${cls}" lang="ja">字</b>${label}</span>`;

function termsHtml(): string {
  const stage = STAGE_LABELS[stageIndex(THRESHOLD_STAGE[getThreshold()])];
  return `<h3>Terms</h3>
    <dl class="help-dl">
      <dt>Known</dt><dd>An item at or above the SRS stage chosen in Settings, currently <b>${stage}</b>. Level-ups always use Guru, as on WaniKani. In Text coverage, items you list under "Known outside WaniKani" count too.</dd>
      <dt>Coverage</dt><dd>The share of a text you know. <b>Kanji, every occurrence</b> counts a kanji each time it appears, and <b>distinct kanji</b> counts it once. <b>Words</b> looks only at words containing kanji, and a word WaniKani doesn't teach counts as not known unless you listed it yourself.</dd>
      <dt>Leech score</dt><dd>Wrong answers ÷ current streak<sup>1.5</sup>, using the worse of meaning and reading. A score of 1 or more is a leech, and 0.5 to 1 is at risk. 4 wrong answers and a streak of 2 score 1.4; at a streak of 4 the score drops to 0.5.</dd>
      <dt>Accuracy</dt><dd>Three ways to count, which you can switch in Progress. The example is a kanji reviewed 10 times, with one wrong meaning and one wrong reading.
        <ul>
          <li><b>WaniKani:</b> right answers out of all answers. 20 of 22 is 91%.</li>
          <li><b>Per review:</b> the share of reviews with the meaning right first time, times the same share for the reading. 90% × 90% is 81%.</li>
          <li><b>Strict:</b> every wrong answer fails a whole review. 8 of 10 is 80%.</li>
        </ul></dd>
      <dt>Snapshot</dt><dd>A small daily summary that Tsukue saves in this browser when you open it, for trends WaniKani doesn't keep.</dd>
    </dl>
    <h3>Colors in a text</h3>
    <div class="legend">${letter('k-known', 'Known')}${letter('k-whatif', 'Known at the what-if level')}${letter('k-learning', 'In progress')}${letter('k-later', 'Not learned yet')}${letter('k-outside', 'Not on WaniKani')}</div>
    <div class="legend"><span class="lg"><span class="lg-word w-known" lang="ja">食べた</span>Word you know</span><span class="lg"><span class="lg-word" lang="ja"><span class="gap k-known">人</span>口</span>Known kanji in a word you don't know yet</span></div>
    <h3>Colors of SRS stages</h3>
    <div class="legend">${STAGE_LABELS.map((l, i) => `<span class="lg"><b class="sw st${i}"></b>${l}</span>`).join('')}<span class="lg"><b class="sw nowk"></b>Not on WaniKani</span></div>
    <p>Tiles and graphs use these unless you color them by something else, such as accuracy. Each chart then shows its own legend.</p>`;
}

const FAQ: [question: string, answer: string][] = [
  [
    'Where are my token and data stored?',
    `<p>In this browser, on this computer. Tsukue has no server and no accounts. Your token is sent only to WaniKani.</p>
    <p>The page also loads fonts from Google Fonts and some radical images from WaniKani, and fetches texts from GitHub, Wikipedia or Wikinews when you ask for one.</p>
    <p><b>Clear cached data</b> in Settings removes downloaded WaniKani data. It keeps your token, books, saved lists and snapshots. To remove the token, empty its field in Settings and save.</p>`,
  ],
  ['Can Tsukue change anything on my WaniKani account?', '<p>No. It only reads from WaniKani, and a token with every permission unticked can\'t do more than that.</p>'],
  ['Why are there no flashcards?', '<p>On purpose. WaniKani already handles lessons and reviews, so Tsukue sticks to showing you what they add up to.</p>'],
  [
    'Why is some of my history missing?',
    `<p>WaniKani no longer shares past reviews with other apps. Tsukue rebuilds what it can from the dates WaniKani keeps for each item, such as when you started, passed and burned it.</p>
    <p>Daily accuracy and queue size can't be rebuilt. They come from snapshots, so those charts start on the first day you used Tsukue in this browser and have gaps for days you didn't open it. "When you review" uses only the latest review of each item.</p>`,
  ],
  [
    'What happens if I reset my WaniKani level?',
    `<p>WaniKani clears the dates of the items a reset covers, so the History charts and time machine show your current run. The Planner still shows how long earlier levels took, with the ones before the reset faded. Snapshots you already have are kept.</p>`,
  ],
  [
    'What do I see with a free WaniKani account?',
    '<p>Items from levels 1 to 3. WaniKani asks other apps to show only the levels an account includes. With a subscription, you see all 60.</p>',
  ],
  [
    'Why is a word I know marked as not known?',
    `<p>It may be below the SRS stage that counts as known, which you can change in Settings. WaniKani also doesn't teach every word, and names count as words too.</p>
    <p>If you learned it somewhere else, add it under <b>Known outside WaniKani</b> in Text coverage. You can paste a list, import a file, or fetch a deck from Anki. Sometimes the word was simply split in the wrong place, which happens most in older texts.</p>`,
  ],
  [
    'Can I use it in another browser or on another computer?',
    '<p>Yes, but each browser keeps its own token, books, lists and snapshots, and they don\'t sync. Your WaniKani progress will be the same everywhere.</p>',
  ],
];

const faqHtml = () => FAQ.map(([q, a]) => `<details class="help-q"><summary>${q}</summary>${a}</details>`).join('');

const aboutHtml = () => `<p>Tsukue (机, "desk") is free and open source under the ${ext(`${REPO}/blob/master/LICENSE`, 'GPL v3')}. It's an unofficial project and isn't affiliated with WaniKani or Tofugu.</p>
  <p>Tsukue is free. If it helps you, you can ${ext(TIP_URL, 'buy me a coffee')}.</p>
  <h3>Found a bug or have an idea?</h3>
  <p>${ext(`${REPO}/issues/new/choose`, 'Open an issue on GitHub')}. Issues are public, so leave your WaniKani token out of the text and screenshots.</p>
  <h3>Data and credits</h3>
  <ul>
    <li>Your progress and all WaniKani items: ${ext('https://www.wanikani.com', 'WaniKani')}, by Tofugu</li>
    <li>Phonetic families: ${ext('https://github.com/mwil/wanikani-userscripts', 'Keisei')} by Mwil (GPL v3)</li>
    <li>JLPT level, school grade, strokes and newspaper rank: ${ext('https://github.com/davidluzgouveia/kanji-data', 'kanji-data')} by davidluzgouveia (MIT)</li>
    <li>Meanings of kanji not on WaniKani: ${ext('https://www.edrdg.org/wiki/index.php/KANJIDIC_Project', 'KANJIDIC2')} by the EDRDG (CC BY-SA 4.0)</li>
    <li>Kanji frequency lists: ${ext('https://github.com/scriptin/kanji-frequency', 'kanji-frequency')} by scriptin (CC BY 4.0)</li>
    <li>Word splitting: ${ext('https://github.com/takuyaa/kuromoji.js', 'kuromoji.js')} (Apache 2.0) with the IPADIC dictionary</li>
    <li>Texts: ${ext('https://www.aozora.gr.jp', 'Aozora Bunko')}, Japanese Wikipedia and Wikinews</li>
  </ul>
  <p>JLPT levels are unofficial estimates, because the test publishes no kanji list. The ${ext(`${REPO}/blob/master/NOTICE.md`, 'full notices')} and a ${ext(`${REPO}#readme`, 'description of every chart')} are on GitHub.</p>`;

const RENDER: Record<HelpSection, () => string> = { start: startHtml, terms: termsHtml, faq: faqHtml, about: aboutHtml };

function show(section: HelpSection) {
  $('help-nav').innerHTML = seg('help', section, SECTIONS);
  const body = $('help-body');
  body.innerHTML = RENDER[section]();
  body.scrollTop = 0;
}

let wired = false;

export function openHelp(hooks: HelpHooks) {
  const d = $<HTMLDialogElement>('help');
  if (!wired) {
    wired = true;
    d.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      // The dialog has no padding of its own, so a click landing on it is on the backdrop.
      if (el === d || el.closest('#help-close')) return d.close();
      const tab = el.closest<HTMLElement>('#help-nav [data-v]')?.dataset.v as HelpSection | undefined;
      if (tab) {
        show(tab);
        // Redrawing the buttons drops keyboard focus, so put it back on the chosen one.
        return $('help-nav').querySelector<HTMLElement>(`[data-v=${tab}]`)!.focus();
      }
      const go = el.closest<HTMLElement>('[data-go]')?.dataset.go as ViewId | undefined;
      if (go) {
        d.close();
        hooks.openView(go);
      } else if (el.closest('[data-settings]')) {
        d.close();
        hooks.openSettings();
      }
    });
  }
  show('start');
  if (!d.open) d.showModal();
}
