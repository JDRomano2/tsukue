// "Known outside WaniKani" panel in the Text coverage tab (idea 10). Imported lists are stored in
// IndexedDB under a keep: key and feed Knowledge.ext.
import { wkName } from './subscription';
import { cacheGet, cacheSet } from './cache';
import type { Knowledge } from './analysis';
import { EMPTY_EXT, ankiDecks, ankiFetch, classify, extSets, extractEntries, overlap, type ExtSource, type ExtState } from './external';
import { attachTips, esc, num, persisted, stackedColumns, statTile } from './ui-common';

const KEY = 'keep:external';
const { ui, save } = persisted('wk.extUi', { deck: '', field: 'Expression', minIvl: 21, open: false });
let state: ExtState = { ...EMPTY_EXT };
let hooks: { onChange(): void; knowledge(): Knowledge | null; knownStage(): number; status(m: string, kind?: 'error' | 'none'): void };
let host: HTMLElement;

export const currentExt = () => extSets(state);

export async function initExternal(el: HTMLElement, h: typeof hooks) {
  host = el;
  hooks = h;
  state = { ...EMPTY_EXT, ...((await cacheGet<ExtState>(KEY)) ?? {}) };
  (host as HTMLDetailsElement).open = ui.open;
  host.addEventListener('toggle', () => {
    ui.open = (host as HTMLDetailsElement).open;
    save();
  });
  host.addEventListener('change', async (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === 'ext-on') state.enabled = t.checked;
    else if (t.id === 'ext-inword') state.kanjiFromWords = t.checked;
    else if (t.id === 'ext-file') {
      for (const f of [...(t.files ?? [])]) addSource(f.name, 'file', await f.text());
      t.value = '';
      return;
    } else if (t.id === 'ext-deck') return void ((ui.deck = t.value), save());
    else if (t.id === 'ext-field') return void ((ui.field = t.value), save());
    else if (t.id === 'ext-ivl') return void ((ui.minIvl = Number(t.value) || 0), save());
    else return;
    persist();
  });
  host.addEventListener('click', async (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b) return;
    if (b.dataset.rm) {
      state.sources = state.sources.filter((s) => s.id !== b.dataset.rm);
      persist();
    } else if (b.id === 'ext-add') {
      const ta = host.querySelector<HTMLTextAreaElement>('#ext-paste')!;
      const name = host.querySelector<HTMLInputElement>('#ext-name')!.value.trim() || 'Pasted list';
      if (ta.value.trim()) addSource(name, 'paste', ta.value), (ta.value = '');
    } else if (b.id === 'ext-decks') {
      try {
        const decks = await ankiDecks();
        host.querySelector('#ext-decklist')!.innerHTML = decks.map((d) => `<option value="${esc(d)}">`).join('');
        hooks.status(`AnkiConnect found ${decks.length} decks.`);
      } catch (err) {
        hooks.status((err as Error).message, 'error');
      }
    } else if (b.id === 'ext-anki') {
      if (!ui.deck) return hooks.status('Pick an Anki deck first.', 'error');
      b.disabled = true;
      try {
        const entries = await ankiFetch(ui.deck, ui.field, ui.minIvl);
        addSource(`Anki: ${ui.deck}${ui.minIvl ? ` (interval ≥ ${ui.minIvl} d)` : ''}`, 'anki', entries.join('\n'), true);
      } catch (err) {
        hooks.status((err as Error).message, 'error');
      } finally {
        b.disabled = false;
      }
    }
  });
  attachTips(host, () => new Map());
  draw();
  hooks.onChange();
}

function addSource(name: string, kind: ExtSource['kind'], text: string, replaceSameName = false) {
  const { kanji, words } = classify(extractEntries(text));
  if (!kanji.length && !words.length) return hooks.status(`Found no Japanese words or kanji in ${name}.`, 'error');
  if (replaceSameName) state.sources = state.sources.filter((s) => s.name !== name);
  state.sources.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, kind, addedAt: Date.now(), kanji, words });
  hooks.status(`Added ${name}: ${num(kanji.length)} kanji and ${num(words.length)} words.`);
  persist();
}

function persist() {
  cacheSet(KEY, state);
  draw();
  hooks.onChange();
}

/** Redraw (after WaniKani data or the known threshold change). */
export function externalRefresh() {
  if (host) draw();
}

function draw() {
  const sets = extSets({ ...state, enabled: true });
  const k = hooks.knowledge();
  const ov = sets && k ? overlap(k, sets, hooks.knownStage()) : null;
  const counts = sets ? `${num(sets.kanji.size)} kanji · ${num(sets.words.size)} words` : 'nothing imported';
  const levels = ov?.byLevel.filter((r) => r.total) ?? [];
  const chart = ov
    ? stackedColumns(
        levels.map((r) => ({
          label: String(r.level),
          values: [r.wkOnly, r.both, r.extOnly, r.total - r.wkOnly - r.both - r.extOnly],
          tip: `<b>Level ${r.level}</b> · ${r.total} kanji<div><b class="sw ex-wk"></b>WaniKani only ${r.wkOnly}</div><div><b class="sw ex-both"></b>Both ${r.both}</div><div><b class="sw ex-ext"></b>Outside only ${r.extOnly}</div><div><b class="sw ex-none"></b>Neither ${r.total - r.wkOnly - r.both - r.extOnly}</div>`,
        })),
        ['ex-wk', 'ex-both', 'ex-ext', 'ex-none'],
        { axisEvery: 5 },
      )
    : '';
  host.innerHTML = `
    <summary><b>Known outside WaniKani</b> <span class="hint">Anki, JPDB, Bunpro or any word list · ${counts}${sets ? (state.enabled ? ' · counted as known' : ' · off') : ''}</span></summary>
    <div class="ext-body">
      <div class="ext-opts">
        <label class="switch small"><input id="ext-on" type="checkbox" ${state.enabled ? 'checked' : ''}/> <span>Count these as known in text coverage, books and lyrics</span></label>
        <label class="switch small"><input id="ext-inword" type="checkbox" ${state.kanjiFromWords ? 'checked' : ''}/> <span>Also count every kanji inside an imported word</span></label>
      </div>
      ${
        state.sources.length
          ? `<table class="ext-src"><thead><tr><th>Source</th><th>Kanji</th><th>Words</th><th>Added</th><th></th></tr></thead><tbody>${state.sources
              .map((s) => `<tr><td>${esc(s.name)}</td><td>${num(s.kanji.length)}</td><td>${num(s.words.length)}</td><td>${new Date(s.addedAt).toLocaleDateString()}</td><td><button class="btn ghost small" data-rm="${s.id}" type="button">Remove</button></td></tr>`)
              .join('')}</tbody></table>`
          : ''
      }
      ${
        ov
          ? `<div class="stats">
          ${statTile('WaniKani levels covered', ov.coveredThrough > 1 ? `1–${ov.coveredThrough}` : ov.coveredThrough ? '1' : 'none', 'every kanji known, on WaniKani or elsewhere')}
          ${statTile('Kanji ahead of WaniKani', num(levels.reduce((a, r) => a + r.extOnly, 0)), 'known elsewhere, not yet on WaniKani')}
          ${statTile(`Kanji not on ${wkName()}`, num(ov.notInWk.length), ov.notInWk.slice(0, 12).join(' ') || '–')}
          ${statTile('Words', num(ov.words.total), `${num(ov.words.inWk)} are WaniKani vocabulary, ${num(ov.words.knownOnWk)} already known there`)}
        </div>
        <h4>WaniKani kanji by level: where you know them from</h4>
        <div class="lg-inline"><span class="lg"><b class="sw ex-wk"></b>WaniKani only</span><span class="lg"><b class="sw ex-both"></b>Both</span><span class="lg"><b class="sw ex-ext"></b>Outside only</span><span class="lg"><b class="sw ex-none"></b>Neither yet</span></div>
        ${chart}`
          : ''
      }
      <div class="ext-import">
        <div class="ext-col">
          <h4>Paste a list</h4>
          <input id="ext-name" type="text" placeholder="Name, e.g. JPDB known words" />
          <textarea id="ext-paste" rows="4" placeholder="One word or kanji per line, or a pasted TSV/CSV export (the first column is used)"></textarea>
          <button id="ext-add" class="btn" type="button">Add list</button>
        </div>
        <div class="ext-col">
          <h4>Import a file</h4>
          <label class="btn ghost file-btn">Choose .txt, .tsv, .csv or .json<input id="ext-file" type="file" accept=".txt,.tsv,.csv,.json,text/plain,application/json" multiple hidden /></label>
          <p class="hint">Anki: Browse → Notes → Export Notes as “Notes in Plain Text”, with the word field first. JPDB: its JSON review export, or a deck copied as text. Bunpro: copy your vocabulary list. Furigana like 漢字[かんじ] and HTML are stripped.</p>
        </div>
        <div class="ext-col">
          <h4>Fetch from Anki (AnkiConnect)</h4>
          <div class="ext-anki">
            <input id="ext-deck" list="ext-decklist" placeholder="Deck" value="${esc(ui.deck)}" /><datalist id="ext-decklist"></datalist>
            <button id="ext-decks" class="btn ghost small" type="button">List decks</button>
            <input id="ext-field" placeholder="Field" value="${esc(ui.field)}" />
            <label>interval ≥ <input id="ext-ivl" type="number" min="0" class="num-in" value="${ui.minIvl}" /> days</label>
            <button id="ext-anki" class="btn" type="button">Fetch</button>
          </div>
          <p class="hint">Needs Anki running with the AnkiConnect add-on, and this page's address (e.g. <code>http://localhost:5173</code>) added to its <code>webCorsOriginList</code>. Fetching again replaces the earlier copy of that deck.</p>
        </div>
      </div>
      <p class="hint">Honest limits: Bunpro and JPDB don't offer a public, browser-friendly API that this app could verify, so they come in through exports or pasted lists rather than a live sync. Outside knowledge counts toward text coverage, books and lyrics. The Progress, Planner and Kanji tabs stay WaniKani-only.</p>
    </div>`;
}
