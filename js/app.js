// Main orchestrator: router, view rendering, and event wiring. Depends on
// every other js/ module being loaded first (see index.html script order).
(function () {
  'use strict';

  const notepad = Notepad.create();
  const viewHistory = ViewHistory.create();
  const settings = SettingsManager.create();

  const POS_LABELS = {
    n: 'noun', 'n-suf': 'suffix noun', 'n-pref': 'prefix noun', pn: 'pronoun',
    vt: 'transitive', vi: 'intransitive', vs: 'suru verb', 'vs-i': 'suru verb', 'vs-s': 'suru verb',
    v1: 'ichidan verb', 'v1-s': 'ichidan verb', vk: 'kuru verb',
    v5b: 'godan verb', v5g: 'godan verb', v5k: 'godan verb', 'v5k-s': 'godan verb', v5m: 'godan verb',
    v5n: 'godan verb', v5r: 'godan verb', 'v5r-i': 'godan verb', v5s: 'godan verb', v5t: 'godan verb',
    v5u: 'godan verb', 'v5u-s': 'godan verb', v5aru: 'godan verb',
    'adj-i': 'i-adjective', 'adj-ix': 'i-adjective (ii/yoi)', 'adj-na': 'na-adjective',
    'adj-no': 'no-adjective', 'adj-pn': 'pre-noun adjectival', 'adj-t': 'taru-adjective', 'adj-f': 'prenominal',
    adv: 'adverb', 'adv-to': 'adverb (to)', conj: 'conjunction', ctr: 'counter', exp: 'expression',
    int: 'interjection', pref: 'prefix', suf: 'suffix', prt: 'particle', num: 'numeric', cop: 'copula',
    'vs-c': 'su verb (archaic)', vz: 'zuru verb', vr: 'irregular ru verb', vn: 'irregular nu verb', 'v-unspec': 'verb',
    'aux-v': 'auxiliary verb', 'aux-adj': 'auxiliary adjective', aux: 'auxiliary', unc: 'unclassified',
  };
  function posLabel(code) { return POS_LABELS[code] || code; }

  const MISC_LABELS = {
    abbr: 'abbreviation', arch: 'archaic', char: 'character', chn: "children's language", col: 'colloquial',
    company: 'company name', creat: 'creature', dated: 'dated', derog: 'derogatory', euph: 'euphemistic',
    ev: 'event', fam: 'familiar', fem: "women's language", fict: 'fiction', form: 'formal', given: 'given name',
    hist: 'historical', hon: 'honorific (sonkeigo)', hum: 'humble (kenjougo)', id: 'idiom', joc: 'humorous',
    leg: 'legend', 'm-sl': 'manga slang', male: "men's language", myth: 'mythology', 'net-sl': 'internet slang',
    obs: 'obsolete', 'on-mim': 'onomatopoeia', organization: 'organization', person: 'person', place: 'place name',
    poet: 'poetical', pol: 'polite (teineigo)', product: 'product name', proverb: 'proverb', quote: 'quotation',
    rare: 'rare', sens: 'sensitive', serv: 'service', sl: 'slang', surname: 'surname',
    uk: 'usually written in kana', vulg: 'vulgar', work: 'work of art', yoji: 'four-character compound',
  };
  function miscLabel(code) { return MISC_LABELS[code] || code; }

  // --- toast ---
  let toastTimer = null;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 1800);
  }

  function copyText(text, label) {
    navigator.clipboard.writeText(text)
      .then(() => toast(`${label}をコピーしました`))
      .catch(() => toast('コピーできませんでした'));
  }

  // Playing a word or sentence is an explicit, best-effort aid. It is deliberately
  // separate from search and dictionary data, so the app still works fully
  // when a browser does not provide speech synthesis.
  function canSpeakJapanese() {
    return typeof window !== 'undefined' && !!window.speechSynthesis;
  }
  function speakJapanese(text) {
    if (!text || !canSpeakJapanese()) return;
    const synth = window.speechSynthesis;
    const failed = () => toast('読み上げできませんでした No Japanese voice available');
    const voices = synth.getVoices();
    const voice = voices.find((v) => /^ja([-_]|$)/i.test(v.lang)); // Android says ja_JP
    // An empty list means little: it loads late, and some browsers never fill it.
    if (voices.length && !voice) { failed(); return; }
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ja-JP';
    if (voice) utterance.voice = voice;
    const silent = setTimeout(failed, 4000);
    utterance.onstart = () => clearTimeout(silent);
    utterance.onerror = (e) => {
      clearTimeout(silent);
      if (e.error !== 'canceled' && e.error !== 'interrupted') failed();
    };
    synth.speak(utterance);
  }
  if (canSpeakJapanese()) window.speechSynthesis.getVoices(); // starts loading the list

  // --- theme ---
  function applyTheme() {
    const { theme } = settings.get();
    if (theme === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', theme);
    document.querySelectorAll('#setting-theme .segmented-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.value === theme);
    });
  }

  // --- router ---
  const views = ['search', 'entry', 'kanji', 'radicals', 'notepad', 'history'];
  let pendingRadicalChar = null;

  function parseHash() {
    let parts;
    try {
      parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    } catch (e) {
      return { view: 'search' }; // malformed %-escape in a hand-edited URL
    }
    if (parts[0] === 'entry' && parts.length === 3) return { view: 'entry', shard: parts[1], seq: parts[2] };
    if (parts[0] === 'kanji' && parts.length === 2) return { view: 'kanji', char: parts[1] };
    if (parts[0] === 'search') return { view: 'search', query: parts[1] };
    return { view: ['radicals', 'notepad', 'history'].includes(parts[0]) ? parts[0] : 'search' };
  }

  function navigateEntry(shard, seq) { location.hash = `#/entry/${encodeURIComponent(shard)}/${encodeURIComponent(seq)}`; }
  function navigateKanji(char) { location.hash = `#/kanji/${encodeURIComponent(char)}`; }

  // Rendering a view waits on fetches, and the user may have moved on by the
  // time they finish: each navigation bumps this, and renderers stop when the
  // number they started with is no longer current.
  let navigation = 0;
  let currentView = null;
  const scrollOf = {}; // list view -> where it was left, for coming back to it

  // How many of our own pages lie behind this one, kept in its history entry
  // so it stays right across back, forward and reload.
  let depth = -1;
  function trackDepth() {
    const known = history.state && history.state.depth;
    depth = known === undefined || known === null ? depth + 1 : known;
    history.replaceState({ depth }, '');
  }

  async function route() {
    trackDepth();
    const r = parseHash();
    if (currentView) scrollOf[currentView] = lastScrollY;
    currentView = r.view;
    const nav = ++navigation;
    for (const v of views) {
      document.getElementById(`view-${v}`).classList.toggle('hidden', v !== r.view);
    }
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === r.view));

    if (r.view === 'search') showSearch(r.query);
    else if (r.view === 'notepad') renderNotepadView();
    else if (r.view === 'history') renderHistoryView();
    const isList = r.view !== 'entry' && r.view !== 'kanji';
    window.scrollTo(0, (isList && scrollOf[r.view]) || 0);

    if (r.view === 'entry') await renderEntryView(r.shard, r.seq, nav);
    else if (r.view === 'kanji') await renderKanjiView(r.char, nav);
    else if (r.view === 'radicals') await renderRadicalsView(nav);
  }

  // Tracked continuously because by the time `hashchange` fires, the browser
  // may already have moved the page for a back/forward navigation.
  let lastScrollY = 0;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.addEventListener('scroll', () => { lastScrollY = window.scrollY; }, { passive: true });
  window.addEventListener('hashchange', route);

  // ============================= Search view =============================

  const searchInput = document.getElementById('search-input');
  const searchPreview = document.getElementById('search-preview');
  const searchResults = document.getElementById('search-results');
  const searchStatus = document.getElementById('search-status');

  // Furigana over the kanji portion of a word only -- strips the longest
  // common trailing run between the kanji form and its reading (the
  // okurigana, e.g. べる in 食べる/たべる) since that portion is already
  // kana and needs no annotation, then wraps whatever kanji remains in a
  // single <ruby> with the remaining reading as its <rt>. Words with no
  // shared trailing kana (pure-kanji compounds like 給食) just get the
  // whole word ruby'd as one block.
  function wordFurigana(kanji, reading) {
    let suffixLen = 0;
    while (
      suffixLen < kanji.length && suffixLen < reading.length &&
      kanji[kanji.length - 1 - suffixLen] === reading[reading.length - 1 - suffixLen]
    ) suffixLen++;
    const kanjiHead = suffixLen ? kanji.slice(0, -suffixLen) : kanji;
    const readingHead = suffixLen ? reading.slice(0, -suffixLen) : reading;
    const tail = suffixLen ? kanji.slice(-suffixLen) : '';
    if (!kanjiHead) return escapeHtml(kanji); // fully kana already (shouldn't normally reach here)
    return `<ruby>${escapeHtml(kanjiHead)}<rt>${escapeHtml(readingHead)}</rt></ruby>${escapeHtml(tail)}`;
  }

  function renderResultCard({ kanji, reading, gloss, common, pos, englishOnly, inflection, matchedReading, kanaFirst }, onClick, opts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'result-card';
    const posStr = pos ? `<span class="result-pos">${escapeHtml(posLabel(pos))}</span>` : '';
    // Only flag results that surfaced *purely* via the English gloss index --
    // if a result also matched on the Japanese reading there's nothing
    // surprising about it showing up, so no badge is needed.
    const badges = [
      englishOnly && 'EN',
      inflection, // the typed text is this form of the word
      matchedReading && `= ${matchedReading}`, // found via a reading other than the one shown
    ].filter(Boolean).map((text) => `<span class="result-source-badge">${escapeHtml(text)}</span>`).join('');
    const [main, other] = kanji && !kanaFirst ? [kanji, reading] : [reading, kanji];
    const headword = (opts && opts.furigana && kanji)
      ? `<span class="kanji-form furigana-headword">${wordFurigana(kanji, reading)}</span>`
      : `<span class="kanji-form">${escapeHtml(main)}</span>${other ? `<span class="reading-form">${escapeHtml(other)}</span>` : ''}`;
    btn.innerHTML = `
      <div class="result-headword">
        ${common ? '<span class="result-common-star">&#9733;</span>' : ''}
        ${headword}
        ${badges}
      </div>
      <div class="result-gloss">${posStr}${escapeHtml(gloss)}</div>
    `;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  let searchSeq = 0;
  let searchTimer = null;
  let shownQuery = null; // what #search-results currently shows
  let isNewQuery = false; // it was just typed, and its results are not up yet

  function runSearch() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => doSearch(true), 120);
  }

  // The query is part of the URL, so a reload or a shared link brings it back.
  function searchHash(query) { return query ? `#/search/${encodeURIComponent(query)}` : '#/search'; }

  function showSearch(query) {
    if (query !== undefined && query !== searchInput.value.trim()) searchInput.value = query;
    if (searchInput.value.trim() !== shownQuery) {
      clearTimeout(searchTimer);
      doSearch();
    }
  }

  const STALE_DATA_MESSAGE = '辞書が更新されました。再読み込みしてください The dictionary was updated — please reload the page';

  // One slim row with the kanji of a short query, each linking to its page: the
  // main facts about a single one, for several just what each of them means.
  // Resolves to null when there is nothing to show; it must never fail a search.
  async function renderKanjiRow(query) {
    const chars = [...new Set([...query.normalize('NFKC')].filter(hasKanjiPage))];
    if (!chars.length || chars.length > 4) return null;
    const infos = await Promise.all(chars.map((c) => DataStore.kanjiInfo(c).catch(() => null)));
    const links = chars.map((c, i) => {
      const info = infos[i];
      if (!info) return '';
      // As in kanji-drill: on'yomi in katakana only from grade 3 on.
      const on = info.readings_on.map((r) => (info.grade && info.grade <= 2 ? KanaConvert.toHiraganaChars(r) : r));
      // The kun reading that fits the typed word comes first (食べる: た.べる).
      const next = KanaConvert.toHiraganaChars(query[query.indexOf(c) + 1] || '');
      const fits = (r) => !!next && (r.split('.')[1] || '').startsWith(next);
      const kun = [...info.readings_kun].sort((a, b) => fits(b) - fits(a)).map((r) => r.replace(/[-.]/g, ''));
      const readings = [on, kun].map((list) => [...new Set(list)].slice(0, 2).join('、')).filter(Boolean).join(' / ');
      const text = chars.length > 1 ? info.meanings[0] : [readings, info.meanings.slice(0, 2).join(', ')].filter(Boolean).join(' · ');
      return `<a href="#/kanji/${encodeURIComponent(c)}"><span class="kanji-row-char">${escapeHtml(c)}</span><span class="kanji-row-text">${escapeHtml(text)}</span></a>`;
    }).join('');
    if (!links) return null;
    const row = document.createElement('div');
    row.className = 'kanji-row';
    row.innerHTML = links;
    return row;
  }

  // `typed`: the user is searching, rather than coming back to a list.
  async function doSearch(typed) {
    // Before anything else: clearing the box must also cancel a running search.
    const mySeq = ++searchSeq;
    const raw = searchInput.value.trim();
    if (raw !== shownQuery) isNewQuery = !!typed;
    shownQuery = raw;
    if (parseHash().view === 'search') history.replaceState(history.state, '', searchHash(raw));
    if (!raw) {
      searchPreview.textContent = searchStatus.textContent = searchResults.innerHTML = '';
      return;
    }

    // Previous results stay up until the new ones replace them; only a slow
    // connection gets to see this message.
    const slow = setTimeout(() => {
      if (mySeq === searchSeq) searchStatus.textContent = '検索中... Searching...';
    }, 250);
    const { romajiInput, searchBoth } = settings.get();
    let found;
    let kanjiRow;
    try {
      [found, kanjiRow] = await Promise.all([
        Search.search(raw, { romaji: romajiInput, english: searchBoth }),
        renderKanjiRow(raw),
      ]);
    } catch (e) {
      if (mySeq !== searchSeq) return;
      shownQuery = null; // allow a retry of the same text
      searchPreview.textContent = searchResults.innerHTML = '';
      if (e.name === 'StaleDataError') {
        searchStatus.textContent = STALE_DATA_MESSAGE;
        updateNow();
        return;
      }
      searchStatus.textContent = navigator.onLine === false
        ? 'オフラインです Offline — this part of the dictionary hasn\'t been downloaded yet'
        : '検索エラー Search failed';
      return;
    } finally {
      clearTimeout(slow);
    }
    if (mySeq !== searchSeq) return;

    const { results, kana, correction, incomplete } = found;
    searchPreview.textContent = correction ? `${kana || raw} → ${correction}?` : kana || '';
    searchStatus.textContent = results.length
      ? `${results.length}件 results${incomplete ? ' (一部のみ partial — not everything could be loaded)' : ''}` : '';
    if (results.length) {
      searchResults.replaceChildren(...results.map((r) => renderResultCard(r, () => navigateEntry(r.shard, r.seq))));
    } else {
      searchResults.innerHTML = '<div class="empty-state">見つかりませんでした<span>No matches found</span></div>';
    }
    if (kanjiRow) searchResults.prepend(kanjiRow);
    if (isNewQuery) window.scrollTo(0, 0); // the search box is sticky, so the page may be scrolled down
    isNewQuery = false;
  }

  searchInput.addEventListener('input', runSearch);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    clearTimeout(searchTimer);
    doSearch(true);
    searchInput.blur(); // puts the on-screen keyboard away
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeSettings(); return; }
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, textarea')) return;
    e.preventDefault();
    if (parseHash().view !== 'search') location.hash = searchHash(searchInput.value.trim());
    searchInput.focus();
    searchInput.select();
  });

  // ============================= Entry detail =============================

  const NOT_SAVED_MESSAGE = '保存できませんでした Could not save: browser storage is full or blocked';

  async function renderEntryView(shard, seq, nav) {
    const container = document.getElementById('entry-detail');
    container.innerHTML = '<p class="empty-state">読み込み中... Loading...</p>';
    let found;
    try {
      found = await DataStore.entryBySeq(seq);
    } catch (e) {
      if (nav !== navigation) return;
      if (e.name === 'StaleDataError') {
        container.innerHTML = `<p class="empty-state">${STALE_DATA_MESSAGE}</p>`;
        updateNow();
        return;
      }
      container.innerHTML = '<p class="empty-state">読み込みに失敗しました<span>Couldn\'t load this entry &mdash; check your connection and try again</span></p>';
      return;
    }
    if (nav !== navigation) return;
    const entry = found && found.entry;
    if (!entry) {
      container.innerHTML = '<p class="empty-state">見つかりませんでした<span>Entry not found</span></p>';
      return;
    }

    const kanjiForms = Search.displayForms(entry.k);
    const readingForms = Search.displayForms(entry.r);
    const { kanji: primaryKanji, reading: primaryReading, gloss, kanaFirst } = Search.previewOf(found);
    const word = { seq, shard, kanji: primaryKanji, reading: primaryReading, gloss, kanaFirst };
    viewHistory.record({ kind: 'word', ...word });

    const kanjiFormHtml = (text) => `<span class="kanji-form">${[...text].map((c) => (hasKanjiPage(c)
      ? `<span class="k-char" data-char="${escapeHtml(c)}" role="button" tabindex="0" aria-label="${escapeHtml(c)} kanji detail">${escapeHtml(c)}</span>`
      : escapeHtml(c))).join('')}</span>`;
    // Usually written in kana: the kanji moves down to the other forms.
    const otherForms = kanjiForms.map((k) => kanjiFormHtml(k.t));
    const mainForm = kanaFirst ? undefined : otherForms.shift();
    // Reads out the first reading; plain text where the browser can't.
    const playable = (html, className) => (canSpeakJapanese()
      ? `<button type="button" class="${className} playable" title="読み上げる Play" data-play>${html}</button>`
      : `<span class="${className}">${html}</span>`);
    const readings = readingForms.map((r) => escapeHtml(r.t));
    const headHtml = mainForm
      ? `<div class="entry-headwords">${mainForm}</div>${playable(readings.join('、'), 'entry-readings')}`
      : `<div class="entry-headwords">${playable(escapeHtml(primaryReading), 'kanji-form')}</div>${
        kanaFirst && readings.length > 1 ? `<span class="entry-readings">${readings.slice(1).join('、')}</span>` : ''}`;

    const sensesHtml = entry.s.map((s) => `
      <li class="sense-item">
        ${s.pos.map((p) => `<span class="sense-tags">${escapeHtml(posLabel(p))}</span>`).join('')}
        ${s.misc.map((m) => `<span class="sense-tags">${escapeHtml(miscLabel(m))}</span>`).join('')}
        <span class="sense-gloss">${escapeHtml(s.gloss.join('; '))}</span>
      </li>
    `).join('');

    const saved = notepad.isSaved(seq, shard);

    container.innerHTML = `
      <div class="entry-header">
        <div>
          ${headHtml}
          ${otherForms.length ? `<div class="entry-other-forms"><span class="entry-other-label">他の表記 Other forms</span>${otherForms.join('')}</div>` : ''}
        </div>
        <div class="entry-actions">
          <button type="button" id="btn-star" class="${saved ? 'active' : ''}" aria-label="Save to notepad">${saved ? '&#9733;' : '&#9734;'}</button>
        </div>
      </div>
      <div class="copy-row">
        ${primaryKanji ? `<button type="button" data-copy="kanji">漢字コピー Copy kanji</button>` : ''}
        <button type="button" data-copy="reading">読みコピー Copy reading</button>
        <button type="button" data-copy="meaning">意味コピー Copy meaning</button>
      </div>
      <ul class="sense-list">${sensesHtml}</ul>
      <div id="tag-editor" class="tag-row"></div>
      <div id="conj-container"></div>
      <div id="entry-sentences-container"></div>
    `;

    container.querySelectorAll('.k-char').forEach((el) => {
      el.addEventListener('click', () => navigateKanji(el.dataset.char));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigateKanji(el.dataset.char); }
      });
    });
    container.querySelector('[data-play]')?.addEventListener('click', () => speakJapanese(primaryReading));
    container.querySelector('[data-copy="kanji"]')?.addEventListener('click', () => copyText(primaryKanji, '漢字'));
    container.querySelector('[data-copy="reading"]').addEventListener('click', () => copyText(primaryReading, '読み'));
    container.querySelector('[data-copy="meaning"]').addEventListener('click', () => copyText(gloss, '意味'));

    const starBtn = container.querySelector('#btn-star');
    starBtn.addEventListener('click', () => {
      if (notepad.isSaved(seq, shard)) {
        if (!notepad.remove(seq, shard)) { toast(NOT_SAVED_MESSAGE); return; }
        starBtn.classList.remove('active');
        starBtn.innerHTML = '&#9734;';
        toast('ノートから削除しました');
      } else {
        if (!notepad.save(word, [])) { toast(NOT_SAVED_MESSAGE); return; }
        starBtn.classList.add('active');
        starBtn.innerHTML = '&#9733;';
        toast('ノートに保存しました');
      }
      renderTagEditor(seq, shard);
    });

    renderTagEditor(seq, shard);
    renderConjugation(entry, primaryReading, kanaFirst ? null : primaryKanji);
    await renderEntrySentences(seq, primaryKanji);
  }

  function isKanjiChar(c) {
    // \p{Script=Han} (matching js/search.js's containsKanji) so that
    // supplementary-plane kanji like 𠮟 (U+20B9F, the headword of 𠮟る) are
    // still recognized as clickable/kanji-detail-eligible characters.
    return /\p{Script=Han}/u.test(c);
  }

  // The iteration marks and 〇 are Script=Han too, but KANJIDIC2 has nothing on them.
  function hasKanjiPage(c) {
    return isKanjiChar(c) && !'々〻〇'.includes(c);
  }

  // True if `word` occurs in `jp` with a kanji "word boundary" on both
  // sides -- not embedded inside a longer kanji run (e.g. 牡丹 "peony"
  // inside a sentence about 牡丹餅 "botamochi", a different word). Mirrors
  // tools/build_word_sentences.py's has_boundary_match(), used there for
  // the same reason.
  function hasWordBoundaryMatch(word, jp) {
    let start = 0;
    for (;;) {
      const idx = jp.indexOf(word, start);
      if (idx === -1) return false;
      const beforeOk = idx === 0 || !isKanjiChar(jp[idx - 1]);
      const afterIdx = idx + word.length;
      const afterOk = afterIdx >= jp.length || !isKanjiChar(jp[afterIdx]);
      if (beforeOk && afterOk) return true;
      start = idx + 1;
    }
  }

  function renderTagEditor(seq, shard) {
    const el = document.getElementById('tag-editor');
    if (!el) return;
    if (!notepad.isSaved(seq, shard)) { el.innerHTML = ''; return; }
    const record = notepad.list().find((e) => e.seq === seq);
    const chips = (record.tags || []).map((t) => `<span class="tag-chip" data-tag="${escapeHtml(t)}">${escapeHtml(t)}<button type="button" data-remove-tag="${escapeHtml(t)}">&times;</button></span>`).join('');
    el.innerHTML = `${chips}<input type="text" class="tag-input" placeholder="+ タグ tag" id="new-tag-input">`;
    el.querySelectorAll('[data-remove-tag]').forEach((b) => {
      b.addEventListener('click', () => {
        if (!notepad.removeTag(seq, shard, b.dataset.removeTag)) toast(NOT_SAVED_MESSAGE);
        renderTagEditor(seq, shard);
      });
    });
    const input = el.querySelector('#new-tag-input');
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || !input.value.trim()) return;
      if (!notepad.addTag(seq, shard, input.value.trim())) { toast(NOT_SAVED_MESSAGE); return; }
      renderTagEditor(seq, shard);
      document.getElementById('new-tag-input').focus(); // ready for another one
    });
  }

  function renderConjugation(entry, reading, kanji) {
    const el = document.getElementById('conj-container');
    const allPos = [...new Set(entry.s.flatMap((s) => s.pos))];
    const tables = Conjugator.conjugateAll(reading, kanji, allPos);
    if (!tables.length) { el.innerHTML = ''; return; }
    const tablesHtml = tables.map((forms) => `<table class="conj-table"><tbody>${forms.filter((f) => f.id !== 'dict').map((f) => `
      <tr><td class="conj-label">${f.ja}<br>${f.en}</td><td>${escapeHtml(f.kanji || f.kana)}</td></tr>
    `).join('')}</tbody></table>`).join('');
    const openAttr = settings.get().showConjugationByDefault ? ' open' : '';
    el.innerHTML = `
      <details class="conj-section"${openAttr}>
        <summary>活用形を見る Show conjugations</summary>
        ${tablesHtml}
      </details>
    `;
  }

  // ============================= Kanji detail =============================

  async function renderKanjiView(char, nav) {
    const container = document.getElementById('kanji-detail');
    container.innerHTML = '<p class="empty-state">読み込み中... Loading...</p>';
    let info;
    try {
      info = await DataStore.kanjiInfo(char);
    } catch (e) {
      if (nav !== navigation) return;
      container.innerHTML = '<p class="empty-state">読み込みに失敗しました<span>Couldn\'t load kanji data &mdash; check your connection and try again</span></p>';
      return;
    }
    if (nav !== navigation) return;

    if (!info) {
      container.innerHTML = `<div class="kanji-header"><span class="kanji-glyph">${escapeHtml(char)}</span></div><p class="empty-state">この文字のデータはありません<span>No KANJIDIC2 data for this character</span></p>`;
      return;
    }

    viewHistory.record({ kind: 'kanji', char });

    // KANJIDIC2's grades: 1-6 are school years, 8 is the rest of the jōyō kanji,
    // 9 and 10 are for use in names. The JLPT had levels 4 (easiest) to 1 then.
    const stats = [];
    if (info.strokes) stats.push(`${info.strokes}画 strokes`);
    if (info.grade && info.grade <= 6) stats.push(`小学${info.grade}年 grade ${info.grade}`);
    if (info.grade === 8) stats.push('中学以上 secondary school');
    if (info.grade > 8) stats.push('人名用 for names');
    if (info.jlpt_old) stats.push(`旧JLPT ${info.jlpt_old}級 old level ${info.jlpt_old}`);
    if (info.freq) stats.push(`freq #${info.freq}`);
    if (!(info.grade >= 8)) stats.push(info.jouyo ? '常用 jōyō' : '非常用 non-jōyō');

    const radicalsHtml = (info.radicals || []).map((r) => `<button type="button" class="radical-chip" data-radical="${escapeHtml(r)}">${escapeHtml(RadicalPicker.label(r))}</button>`).join('');

    container.innerHTML = `
      <div class="kanji-header">
        <span class="kanji-glyph">${escapeHtml(char)}</span>
        <div class="kanji-meta">
          <div class="kanji-meanings">${escapeHtml((info.meanings || []).join(', '))}</div>
          <div class="kanji-stats">${stats.map((s) => `<span>${escapeHtml(s)}</span>`).join('')}</div>
        </div>
      </div>
      <div class="reading-block">
        <div class="reading-block-label">音読み On'yomi</div>
        <div class="reading-block-value">${escapeHtml((info.readings_on || []).join('、')) || '&mdash;'}</div>
      </div>
      <div class="reading-block">
        <div class="reading-block-label">訓読み Kun'yomi</div>
        <div class="reading-block-value">${escapeHtml((info.readings_kun || []).join('、')) || '&mdash;'}</div>
      </div>
      ${radicalsHtml ? `<div class="reading-block"><div class="reading-block-label">部首 Radicals</div><div class="radical-of">${radicalsHtml}</div></div>` : ''}
      <div id="stroke-order-container"></div>
      <div id="kanji-words-container"></div>
    `;

    container.querySelectorAll('[data-radical]').forEach((b) => {
      b.addEventListener('click', () => { pendingRadicalChar = b.dataset.radical; location.hash = '#/radicals'; });
    });

    renderStrokeOrder(char, info.jouyo);
    renderKanjiWords(char);
  }

  function renderSentenceJp(sentence) {
    if (!Array.isArray(sentence.furigana)) return escapeHtml(sentence.jp);
    return sentence.furigana.map((seg) => (
      seg.r ? `<ruby>${escapeHtml(seg.t)}<rt>${escapeHtml(seg.r)}</rt></ruby>` : escapeHtml(seg.t)
    )).join('');
  }

  // "Words containing this kanji" -- the useful thing to show on a kanji
  // reference page (build vocabulary around the character), as opposed to
  // full sentences, which belong on the word entry page where they show a
  // specific word in context (see renderEntrySentences).
  async function renderKanjiWords(char) {
    const el = document.getElementById('kanji-words-container');
    let words;
    try {
      words = await DataStore.kanjiWords(char);
    } catch (e) {
      el.innerHTML = ''; // supplementary section -- fail quietly, don't block the rest of the page
      return;
    }
    if (!words || !words.length) { el.innerHTML = ''; return; }

    const frag = document.createDocumentFragment();
    const wrap = document.createElement('div');
    wrap.className = 'reading-block';
    wrap.innerHTML = '<div class="reading-block-label">用例 Example words</div>';
    const list = document.createElement('div');
    list.className = 'results-list';
    for (const w of words) {
      list.appendChild(renderResultCard(
        { kanji: w.k, reading: w.r, gloss: w.g, common: false, pos: null },
        () => navigateEntry(w.shard, w.seq),
        { furigana: true },
      ));
    }
    wrap.appendChild(list);
    frag.appendChild(wrap);
    el.innerHTML = '';
    el.appendChild(frag);
  }

  // Example sentences for a word entry, shown directly below the
  // conjugation table. Prefer data/sentences/word/, which is keyed by
  // entry seq and holds sentences tied to this specific word -- either
  // JMdict's own curated example, or (for compound words) a literal
  // whole-word match against Tatoeba's full sentence corpus -- built by
  // tools/build_word_sentences.py, which covers ~16% of multi-kanji
  // compound words. For the rest, fall back to data/sentences/kanji/,
  // which is keyed by kanji CHARACTER instead of by word (broadcast to
  // every kanji a sentence contains, for the kanji detail page) and
  // filtered here (hasWordBoundaryMatch) to sentences that contain the
  // whole word without it being embedded in a longer one -- without that
  // filter, the 履歴書 "resume" page would show sentences about 履く "to
  // wear" just because both contain 履. That word-boundary filter only
  // works for multi-kanji compounds with no okurigana (nouns like 履歴書,
  // 腕時計); words with a kana tail
  // (conjugating verbs/adjectives) can't be matched this way, since the
  // sentence may use a different inflected form, so the section is simply
  // omitted for those when there's no word-level example.
  async function renderEntrySentences(seq, primaryKanji) {
    const el = document.getElementById('entry-sentences-container');
    if (!el) return;

    let sentences;
    try {
      sentences = await DataStore.wordSentences(seq) || [];
      if (!sentences.length && primaryKanji && primaryKanji.length > 1
          && [...primaryKanji].every(isKanjiChar)) {
        const firstKanjiChar = [...primaryKanji][0];
        const candidates = await DataStore.kanjiSentences(firstKanjiChar) || [];
        sentences = candidates.filter((s) => hasWordBoundaryMatch(primaryKanji, s.jp));
      }
    } catch (e) {
      el.innerHTML = ''; // supplementary section -- fail quietly, don't block the rest of the page
      return;
    }
    if (!sentences.length) { el.innerHTML = ''; return; }

    const furiganaOff = !settings.get().furiganaEnabled;
    const cards = sentences.map((s) => `
      <div class="sentence-card">
        <button type="button" class="sentence-jp${furiganaOff ? ' furigana-off' : ''}" aria-label="例文を読み上げる Play example sentence">${renderSentenceJp(s)}</button>
        <div class="sentence-en">${escapeHtml(s.en)}</div>
      </div>
    `).join('');
    el.innerHTML = `
      <div class="reading-block">
        <div class="reading-block-label">例文 Example sentences</div>
        <div class="sentence-list">${cards}</div>
      </div>
    `;
    if (canSpeakJapanese()) {
      el.querySelectorAll('.sentence-jp').forEach((sentence, index) => {
        sentence.classList.add('is-playable');
        sentence.addEventListener('click', () => speakJapanese(sentences[index]?.jp));
      });
    }
  }

  async function renderStrokeOrder(char, jouyo) {
    const el = document.getElementById('stroke-order-container');
    if (!jouyo) {
      el.innerHTML = '<p class="conj-note">筆順は常用漢字のみ利用できます。<span>Stroke order is available for jōyō kanji only.</span></p>';
      return;
    }
    const svgText = await DataStore.kanjivgSvg(char).catch(() => null);
    if (!svgText) {
      el.innerHTML = '<p class="conj-note">筆順データが見つかりませんでした。<span>Stroke order data not found.</span></p>';
      return;
    }
    // The fetched file is a full XML document (XML declaration, a licence
    // comment, and an internal DOCTYPE subset defining the kvg: attributes)
    // ahead of the <svg> element itself. innerHTML only understands HTML
    // syntax, not that XML prolog -- inserting it whole leaves stray
    // fragments (e.g. a bare "]>" closing the DOCTYPE's internal subset)
    // as visible text nodes. Keep only the <svg>...</svg> element.
    const svgMatch = svgText.match(/<svg[\s\S]*<\/svg>/);
    const svgOnly = svgMatch ? svgMatch[0] : svgText;
    el.innerHTML = `
      <div class="stroke-order-box show-numbers-off">
        ${svgOnly.replace(/stroke:#000000/g, 'stroke:currentColor')}
        <div class="stroke-order-controls">
          <button type="button" id="btn-replay-stroke">&#8635; もう一度 Replay</button>
          <button type="button" id="btn-toggle-numbers">画数 Numbers</button>
        </div>
      </div>
    `;
    const svg = el.querySelector('svg');
    svg.style.color = 'var(--accent)';
    svg.style.cursor = 'pointer';
    const parts = kanjiComponentParts(svg, char);
    if (parts.length >= 2) {
      colorizeComponents(parts);
      el.querySelector('.stroke-order-controls').before(renderComponentLegend(parts));
    }
    addStrokeDots(svg); // after coloring: each dot copies its stroke's color
    animateStrokeOrder(svg);
    el.querySelector('#btn-replay-stroke').addEventListener('click', () => animateStrokeOrder(svg));
    svg.addEventListener('click', () => animateStrokeOrder(svg));
    el.querySelector('#btn-toggle-numbers').addEventListener('click', () => {
      el.querySelector('.stroke-order-box').classList.toggle('show-numbers-off');
    });
  }

  // The components a kanji is built from (諮 = 言 + 咨), as [{label, nodes}].
  // KanjiVG nests groups down to single strokes; only the direct children of
  // the whole-character group are the components a learner would name. This is
  // a different decomposition from the KRADFILE radicals shown further up.
  // Ported from kanji-drill, like the coloring and dots below. Kanji that
  // KanjiVG doesn't split completely are listed in js/components.js.
  function kanjiComponentParts(svg, char) {
    const root = svg.querySelector('[id^="kvg:StrokePaths"]')?.firstElementChild;
    if (!root) return [];
    const split = Components.splitOf(char);
    if (split) {
      const paths = root.querySelectorAll('path');
      const groups = [...root.querySelectorAll('g')];
      return split.map(({ label, strokes }) => ({
        label,
        nodes: strokes.map((n) => paths[n - 1]),
        original: groups.find((g) => g.getAttribute('kvg:element') === label)?.getAttribute('kvg:original'),
      }));
    }
    // Looks through groups without a label, e.g. around the right half of 術's 行.
    const labelledGroups = (node) => [...node.children]
      .filter((c) => c.tagName.toLowerCase() === 'g')
      .flatMap((c) => (c.getAttribute('kvg:element') ? [c] : labelledGroups(c)));
    const partNumber = (node) => parseInt(node.getAttribute('kvg:part'), 10);
    const parts = [];
    const add = (node) => {
      const label = node.getAttribute('kvg:element');
      // "CDP-XXXX" is a component with no Unicode character: use its children.
      if (/^CDP-/i.test(label)) {
        labelledGroups(node).forEach(add);
        return;
      }
      // A component drawn in two pieces has kvg:part 1, 2, ...; join them. A
      // number that restarts is a second copy of the same component.
      const number = partNumber(node);
      const existing = number
        && parts.find((p) => p.label === label && p.nodes.every((n) => partNumber(n) < number));
      if (existing) existing.nodes.push(node);
      else parts.push({ label, nodes: [node], original: node.getAttribute('kvg:original') });
    };
    labelledGroups(root).forEach(add);
    // Some kanji (斗, 年) have strokes outside every component. A breakdown that
    // leaves strokes out would be wrong, so those count as having none.
    const covered = parts.flatMap((p) => p.nodes)
      .reduce((sum, node) => sum + node.querySelectorAll('path').length, 0);
    return covered === root.querySelectorAll('path').length ? parts : [];
  }

  // Six colors: no jōyō kanji has more components than that (鬱).
  function componentColor(index) { return `var(--kanji-part-${(index % 6) + 1})`; }

  function colorizeComponents(parts) {
    parts.forEach((part, i) => {
      for (const node of part.nodes) {
        const paths = node.tagName.toLowerCase() === 'path' ? [node] : node.querySelectorAll('path');
        paths.forEach((path) => { path.style.stroke = componentColor(i); });
      }
    });
  }

  function renderComponentLegend(parts) {
    const legend = document.createElement('div');
    legend.className = 'component-legend';
    legend.innerHTML = '<span class="component-legend-label">構成 Components</span>' + parts
      .map((part, i) => `<a class="component-part" style="color:${componentColor(i)}">${escapeHtml(part.label)}</a>`)
      .join('<span class="component-sep">+</span>');
    legend.querySelectorAll('.component-part').forEach((link, i) => linkComponent(link, parts[i]));
    return legend;
  }

  // Some components have no KANJIDIC2 data under their own character. Link
  // those to the form they stand for (⻌ -> 辶) or, failing that, to nothing.
  // A failed request says nothing about the data, so it must not fall through.
  async function linkComponent(link, part) {
    try {
      for (const char of [part.label, part.original]) {
        if (char && isKanjiChar(char) && await DataStore.kanjiInfo(char)) {
          link.href = `#/kanji/${encodeURIComponent(char)}`;
          return;
        }
      }
    } catch (e) { /* offline: leave it unlinked */ }
  }

  // One dot per stroke, which travels along it like a pen tip while it is
  // drawn and then disappears (the stroke-dot keyframes in style.css). It is
  // a sibling of its path so that any transform on the group applies to both.
  function addStrokeDots(svg) {
    if (!window.CSS?.supports('offset-path', 'path("M0 0")')) return;
    svg.querySelectorAll('[id^="kvg:StrokePaths"] path').forEach((path) => {
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('class', 'stroke-dot');
      dot.setAttribute('r', '3.5');
      dot.style.fill = path.style.stroke || 'currentColor';
      dot.style.offsetPath = `path("${path.getAttribute('d')}")`;
      path.after(dot);
    });
  }

  function animateStrokeOrder(svg) {
    const paths = svg.querySelectorAll('[id^="kvg:StrokePaths"] path');
    const dots = svg.querySelectorAll('.stroke-dot'); // same order as paths, or empty
    paths.forEach((path, i) => {
      const len = path.getTotalLength();
      path.style.transition = 'none';
      path.style.strokeDasharray = String(len);
      path.style.strokeDashoffset = String(len);
      const dot = dots[i];
      if (dot) dot.style.animation = 'none';
      // force reflow so the transition below animates from this state
      void path.getBoundingClientRect();
      path.style.transition = 'stroke-dashoffset 0.7s ease-in-out';
      path.style.transitionDelay = `${i * 0.6}s`;
      // same duration, easing and delay as the stroke, so the dot stays on its tip
      if (dot) dot.style.animation = `stroke-dot 0.7s ease-in-out ${i * 0.6}s both`;
      requestAnimationFrame(() => { path.style.strokeDashoffset = '0'; });
    });
  }

  // ============================= Radicals view =============================

  const MAX_MATCHES = 300; // shown; 口 alone has 2836
  let selectedRadicals = [];

  async function renderRadicalsView(nav) {
    const picker = document.getElementById('radical-picker');
    let radicals;
    try {
      radicals = await DataStore.radicalsData();
    } catch (e) {
      picker.innerHTML = '<p class="empty-state">読み込みに失敗しました<span>Couldn\'t load the radicals &mdash; check your connection and try again</span></p>';
      return;
    }
    if (nav !== navigation) return;
    const groups = RadicalPicker.groupByStroke(RadicalPicker.pickable(radicals));

    if (pendingRadicalChar) {
      selectedRadicals = [pendingRadicalChar];
      pendingRadicalChar = null;
    }

    const frag = document.createDocumentFragment();
    for (const [stroke, group] of groups) {
      const section = document.createElement('div');
      section.className = 'radical-stroke-group';
      section.innerHTML = `<h4>${stroke}画</h4>`;
      const row = document.createElement('div');
      row.className = 'radical-row';
      for (const r of group) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'radical-btn' + (selectedRadicals.includes(r.char) ? ' selected' : '');
        btn.textContent = r.label;
        btn.dataset.radical = r.char;
        btn.title = r.title;
        btn.addEventListener('click', () => toggleRadical(r.char, radicals));
        row.appendChild(btn);
      }
      section.appendChild(row);
      frag.appendChild(section);
    }
    picker.innerHTML = '';
    picker.appendChild(frag);
    renderSelectedRadicals(radicals);
    updateRadicalResults(radicals);
  }

  function toggleRadical(char, radicals) {
    const i = selectedRadicals.indexOf(char);
    if (i >= 0) selectedRadicals.splice(i, 1);
    else selectedRadicals.push(char);
    document.querySelectorAll('#radical-picker .radical-btn').forEach((b) => {
      b.classList.toggle('selected', selectedRadicals.includes(b.dataset.radical));
    });
    renderSelectedRadicals(radicals);
    updateRadicalResults(radicals);
  }

  function renderSelectedRadicals(radicals) {
    const el = document.getElementById('radical-selected');
    if (!selectedRadicals.length) { el.innerHTML = '<span class="conj-note">部首が選択されていません Select radicals below</span>'; return; }
    el.innerHTML = selectedRadicals.map((c) => `<button type="button" class="radical-btn selected" data-remove="${escapeHtml(c)}">${escapeHtml(RadicalPicker.label(c))}</button>`).join('');
    el.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => toggleRadical(b.dataset.remove, radicals)));
  }

  function updateRadicalResults(radicals) {
    const heading = document.getElementById('radical-results-heading');
    const results = document.getElementById('radical-results');
    const matches = RadicalPicker.intersectKanji(radicals, selectedRadicals);
    // Grey out radicals that would leave no kanji if added to the selection.
    const combinable = RadicalPicker.combinable(radicals, selectedRadicals);
    document.querySelectorAll('#radical-picker .radical-btn').forEach((b) => {
      b.disabled = !combinable.has(b.dataset.radical) && !selectedRadicals.includes(b.dataset.radical);
    });
    document.getElementById('radical-panel').classList.toggle('active', selectedRadicals.length > 0);
    heading.classList.toggle('hidden', matches.length === 0);
    heading.querySelector('span').textContent = `${matches.length > MAX_MATCHES ? `first ${MAX_MATCHES} of ` : ''}${matches.length} matching kanji`;
    results.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const k of matches.slice(0, MAX_MATCHES)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = k;
      btn.addEventListener('click', () => navigateKanji(k));
      frag.appendChild(btn);
    }
    results.appendChild(frag);
  }

  // ============================= Notepad view =============================

  let activeTagFilter = null;

  function renderNotepadView() {
    const tags = notepad.allTags();
    // The tag may have been removed from its last word since.
    if (!tags.includes(activeTagFilter)) activeTagFilter = null;
    const tagEl = document.getElementById('notepad-tags');
    tagEl.innerHTML = tags.map((t) => `<button type="button" class="${t === activeTagFilter ? 'active' : ''}" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('');
    tagEl.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      activeTagFilter = activeTagFilter === b.dataset.tag ? null : b.dataset.tag;
      renderNotepadView();
    }));

    const list = document.getElementById('notepad-list');
    const entries = activeTagFilter ? notepad.byTag(activeTagFilter) : notepad.list();
    if (!entries.length) {
      list.innerHTML = '<div class="empty-state">保存された単語はありません<span>No saved words yet &mdash; tap the star on any entry</span></div>';
      return;
    }
    list.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const e of entries) {
      frag.appendChild(renderResultCard(
        { kanji: e.kanji, reading: e.reading, gloss: e.gloss, common: false, pos: null, kanaFirst: e.kanaFirst },
        () => navigateEntry(e.shard, e.seq),
      ));
    }
    list.appendChild(frag);
  }

  // Plain-text export -- the spiritual equivalent of JED's own "export tag
  // to anki file" feature (changelog v0.2), simplified to a format that
  // needs no target app: one word per line, kanji/reading/gloss/tags.
  function exportNotepadText() {
    const entries = notepad.list();
    const lines = [
      `JED Notepad -- ${entries.length} word${entries.length === 1 ? '' : 's'}`,
      '',
      ...entries.map((e) => {
        const [main, other] = e.kanaFirst ? [e.reading, e.kanji] : [e.kanji, e.reading];
        const head = e.kanji ? `${main} (${other})` : e.reading;
        const tagStr = e.tags && e.tags.length ? `  [${e.tags.join(', ')}]` : '';
        return `${head} - ${e.gloss}${tagStr}`;
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jed-notepad.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  document.getElementById('btn-export-notepad').addEventListener('click', () => {
    if (!notepad.list().length) { toast('ノートは空です'); return; }
    exportNotepadText();
  });

  // ============================= History view =============================

  function renderHistoryView() {
    const list = document.getElementById('history-list');
    const entries = viewHistory.list();
    if (!entries.length) {
      list.innerHTML = '<div class="empty-state">履歴はありません<span>Nothing viewed yet</span></div>';
      return;
    }
    list.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const e of entries) {
      if (e.kind === 'kanji') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'result-card';
        btn.innerHTML = `<div class="result-headword"><span class="kanji-form">${escapeHtml(e.char)}</span></div>`;
        btn.addEventListener('click', () => navigateKanji(e.char));
        frag.appendChild(btn);
      } else {
        frag.appendChild(renderResultCard(
          { kanji: e.kanji, reading: e.reading, gloss: e.gloss, common: false, pos: null, kanaFirst: e.kanaFirst },
          () => navigateEntry(e.shard, e.seq),
        ));
      }
    }
    list.appendChild(frag);
  }

  document.getElementById('btn-clear-history').addEventListener('click', () => {
    viewHistory.clear();
    renderHistoryView();
  });

  // ============================= Settings =============================

  const settingsOverlay = document.getElementById('settings-overlay');
  document.getElementById('btn-settings').addEventListener('click', () => {
    const s = settings.get();
    document.getElementById('setting-romaji-input').checked = s.romajiInput;
    document.getElementById('setting-search-both').checked = s.searchBoth;
    document.getElementById('setting-show-conjugation').checked = s.showConjugationByDefault;
    document.getElementById('setting-furigana').checked = s.furiganaEnabled;
    settingsOverlay.classList.remove('hidden');
  });
  function closeSettings() { settingsOverlay.classList.add('hidden'); }
  document.getElementById('btn-settings-close').addEventListener('click', closeSettings);
  document.getElementById('btn-home-title').addEventListener('click', () => goTo('search'));
  settingsOverlay.addEventListener('click', (e) => { if (e.target === settingsOverlay) closeSettings(); });

  document.getElementById('setting-romaji-input').addEventListener('change', (e) => {
    settings.set({ romajiInput: e.target.checked });
    runSearch();
  });
  document.getElementById('setting-search-both').addEventListener('change', (e) => {
    settings.set({ searchBoth: e.target.checked });
    runSearch();
  });
  document.getElementById('setting-show-conjugation').addEventListener('change', (e) => {
    settings.set({ showConjugationByDefault: e.target.checked });
  });
  document.getElementById('setting-furigana').addEventListener('change', (e) => {
    settings.set({ furiganaEnabled: e.target.checked });
    document.querySelectorAll('.sentence-jp').forEach((el) => el.classList.toggle('furigana-off', !e.target.checked));
  });

  document.querySelectorAll('#setting-theme .segmented-btn').forEach((b) => {
    b.addEventListener('click', () => { settings.set({ theme: b.dataset.value }); applyTheme(); });
  });

  // --- nav wiring ---
  function goTo(view) {
    location.hash = view === 'search' ? searchHash(searchInput.value.trim()) : `#/${view}`;
  }
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.addEventListener('click', () => goTo(b.dataset.view));
  });

  // --- back button wiring (static elements in index.html, not re-rendered
  // per view, so a single listener at init covers both #view-entry and
  // #view-kanji's back buttons for the app's lifetime) ---
  document.querySelectorAll('[data-back]').forEach((b) => {
    b.addEventListener('click', () => {
      if (depth > 0) history.back();
      else goTo('search'); // opened from a link: there is nothing of ours to go back to
    });
  });

  // --- install prompt ---
  let deferredInstallPrompt = null;
  const installButton = document.getElementById('btn-install');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    document.getElementById('settings-install-row').classList.remove('hidden');
  });
  installButton.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    document.getElementById('settings-install-row').classList.add('hidden');
  });

  // --- service worker & updates ---

  // sw.js skips waiting and claims clients, so a new release found on page
  // load takes over while this page still runs the old files. Reloading is
  // then the whole update. Do it right away if nobody has touched the page
  // yet; otherwise leave it to the user (the button below, or their next
  // visit) rather than reloading under their fingers.
  let staleBehindWorker = false;
  let touched = false;
  let reloadWhenReady = false;

  // The dictionary data on the server is newer than this page (StaleDataError
  // in js/data-loader.js), so nothing more can be looked up until it reloads.
  function updateNow() {
    if (staleBehindWorker) { location.reload(); return; }
    reloadWhenReady = true;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => reg && reg.update()).catch(() => {});
    }
  }
  for (const type of ['pointerdown', 'keydown', 'input', 'wheel', 'scroll']) {
    window.addEventListener(type, () => { touched = true; }, { capture: true, once: true });
  }

  // Manual "check for updates": ask the browser to re-fetch sw.js (its
  // CACHE_VERSION changes every release), wait for the new worker to take
  // over, then reload so the page runs the new files.
  function initUpdates() {
    const button = document.getElementById('btn-update');
    const hint = document.getElementById('settings-update-hint');
    if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) {
      document.getElementById('settings-update-row').classList.add('hidden');
      return;
    }
    const say = (text) => { hint.textContent = text; hint.classList.remove('hidden'); };
    const updating = () => button.disabled;
    let reloading = false;
    const reload = () => { if (!reloading) { reloading = true; location.reload(); } };
    const finish = () => { say('更新しました — Updated, reloading…'); setTimeout(reload, 400); };
    const fail = () => { say('更新できませんでした。もう一度お試しください — Update failed, try again'); button.disabled = false; };

    // Without a previous controller this is the first install: the page that
    // triggered it is already current.
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return;
      staleBehindWorker = true;
      if (updating()) return; // the click handler below takes it from here
      if (!touched || reloadWhenReady) { reload(); return; }
      say('新しいバージョンがあります — A new version is ready');
      toast('新しいバージョンがあります（設定 → 更新） New version ready: see Settings');
    });

    // `updateViaCache: 'none'` keeps the browser's HTTP cache out of update
    // checks, for sw.js as well as the data-version.js it imports.
    window.addEventListener('load', async () => {
      try {
        const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
        reg.update().catch(() => {});
      } catch (e) { /* ignore */ }
    });

    button.addEventListener('click', async () => {
      button.disabled = true;
      say('確認中… — Checking…');
      try {
        if (staleBehindWorker) { finish(); return; }
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) { reload(); return; }
        await reg.update();
        const worker = reg.installing || reg.waiting;
        if (!worker) {
          // The update may have activated while reg.update() was in flight.
          if (staleBehindWorker) { finish(); return; }
          say('最新バージョンです — Already up to date');
          button.disabled = false;
          return;
        }
        say('更新中… — Updating…');
        const giveUp = setTimeout(fail, 30000); // a stalled download
        const check = () => {
          if (worker.state === 'activated') { clearTimeout(giveUp); finish(); }
          else if (worker.state === 'redundant') { clearTimeout(giveUp); fail(); }
        };
        worker.addEventListener('statechange', check);
        check();
      } catch (e) {
        say('更新を確認できませんでした (オフライン?) — Could not check (offline?)');
        button.disabled = false;
      }
    });
  }

  // CHANGELOG.md is the single source of truth for the version: show its
  // newest `## [YYYY-MM-DD.N]` (or older-style) heading. The number in
  // index.html is the fallback when it can't be fetched.
  async function loadAppVersion() {
    try {
      const res = await fetch('CHANGELOG.md');
      if (!res.ok) return;
      const match = (await res.text()).match(/^##\s*\[(\d{4}-\d{2}-\d{2}(?:\.\d+)?|\d+\.\d+\.\d+)\]/m);
      if (match) document.getElementById('about-version').textContent = `v${match[1]}`;
    } catch (e) { /* keep the fallback */ }
  }

  // --- init ---
  applyTheme();
  KanaConvert.load().catch(() => {});
  initUpdates();
  loadAppVersion();
  route();
  // With a mouse/keyboard, be ready to type; on touch it would pop up the keyboard.
  if (parseHash().view === 'search' && window.matchMedia('(hover: hover) and (pointer: fine)').matches) searchInput.focus();
})();
