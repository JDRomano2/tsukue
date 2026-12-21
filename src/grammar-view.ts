import { GUIDES, ROLE_LABELS, chainSummary, jmdictUrl, type GrammarInfo, type GrammarRole, type GrammarSpan } from './grammar';

// HTML for the Grammar layer: tooltip and legend. Every string from the data or the text is escaped.

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Roles shown in the legend, in reading order. */
export const LEGEND_ROLES: GrammarRole[] = ['topic', 'case', 'link', 'conj', 'focus', 'final', 'infl', 'phrase'];

const SAMPLE: Record<GrammarRole, string> = {
  topic: 'は が も',
  case: 'を に で',
  link: 'の や と',
  conj: 'から けど',
  focus: 'だけ しか',
  final: 'ね よ か',
  infl: 'られなかった',
  phrase: 'かもしれない',
};

export function grammarLegendHtml(): string {
  return LEGEND_ROLES.map(
    (r) => `<span class="lg"><span class="g g-${r}" lang="ja">${SAMPLE[r]}</span> ${esc(ROLE_LABELS[r])}</span>`,
  ).join('');
}

function links(infos: { guide?: string }[], lookups: string[]): string {
  const guides = [...new Set(infos.map((i) => i.guide).filter((g): g is string => !!g && !!GUIDES[g]))];
  const parts = guides.map((g) => `<a href="${esc(GUIDES[g].url)}" target="_blank" rel="noopener">Tae Kim: ${esc(GUIDES[g].title)}</a>`);
  const terms = [...new Set(lookups.filter(Boolean))].slice(0, 3);
  if (terms.length) {
    parts.push(
      'JMdict: ' +
        terms.map((t) => `<a href="${esc(jmdictUrl(t))}" target="_blank" rel="noopener" lang="ja">${esc(t)}</a>`).join(' '),
    );
  }
  return parts.length ? `<div class="gtip-links">${parts.join('<br>')}</div>` : '';
}

function infoBlock(i: GrammarInfo): string {
  const ex = i.ex?.length === 2 ? `<div class="gtip-ex"><span lang="ja">${esc(i.ex[0])}</span> ${esc(i.ex[1])}</div>` : '';
  return `<div class="tip-sub">${esc(i.explain)}</div>${ex}`;
}

/**
 * Tooltip body for a grammar span. `meaningOf` maps a dictionary form to an English gloss
 * (from WaniKani vocabulary) for the head of a conjugation chain.
 */
export function grammarTipHtml(s: GrammarSpan, meaningOf: (word: string) => string | null): string {
  const role = `<span class="gtip-role g-${s.role}">${esc(ROLE_LABELS[s.role])}</span>`;
  if (s.info) {
    return `<div class="gtip">
      <div class="gtip-head"><span class="gtip-surf" lang="ja">${esc(s.surface)}</span>${role}</div>
      <div class="gtip-label">${esc(s.info.label)}</div>
      ${infoBlock(s.info)}
      ${links([s.info], [s.surface])}</div>`;
  }
  const c = s.chain!;
  const meaning = c.headBasic ? meaningOf(c.headBasic) : null;
  const headRow = c.headBasic
    ? `<li><span class="gtip-piece" lang="ja">${esc(c.head)}</span> <b lang="ja">${esc(c.headBasic)}</b>${meaning ? ` "${esc(meaning)}"` : ''}
        <div class="tip-sub">Dictionary form${c.headClass ? ` · ${esc(c.headClass)}` : ''}</div></li>`
    : '';
  const steps = c.steps
    .map((st) => `<li><span class="gtip-piece" lang="ja">${esc(st.surface)}</span> <b>${esc(st.info.label)}</b>${infoBlock(st.info)}</li>`)
    .join('');
  return `<div class="gtip">
    <div class="gtip-head"><span class="gtip-surf" lang="ja">${esc(c.head + s.surface)}</span>${role}</div>
    <div class="gtip-chain">${esc(chainSummary(c, meaning))}</div>
    <ol class="gtip-steps">${headRow}${steps}</ol>
    ${links(c.steps.map((st) => st.info), [c.headBasic, ...c.steps.map((st) => st.lookup)])}</div>`;
}
