/* WordLens — dictionary lookup, plain explanation, voice, and visual usage map. */
(() => {
  'use strict';

  /* ============================================================
     Helpers
     ============================================================ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const decodeEntities = (s) => { const ta = document.createElement('textarea'); ta.innerHTML = s; return ta.value; };
  const unique = (arr) => [...new Set(arr.filter(Boolean))];
  const cleanText = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const stripTrail = (s) => cleanText(s).replace(/[。.!?;；]+$/, '');
  const notFound = () => Object.assign(new Error('No dictionary entry for this term.'), { code: 'notfound' });
  const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;
  const detectLang = (text) => (CJK_RE.test(text) ? 'zh' : 'en');

  // Traditional-to-simplified character map (vendor/t2s-map.js), used to convert
  // traditional input to simplified Chinese before the offline dictionary lookup.
  const t2sMap = (() => {
    const map = new Map();
    const pairs = (typeof window !== 'undefined' && window.WORDLENS_T2S) || '';
    for (let i = 0; i + 1 < pairs.length; i += 2) map.set(pairs[i], pairs[i + 1]);
    return map;
  })();
  function toSimplified(text) {
    const s = String(text ?? '');
    if (!s || !t2sMap.size) return s;
    let out = '';
    for (const ch of s) out += t2sMap.get(ch) || ch;
    return out;
  }

  const POS_ZH = {
    '名': '名词', '動': '动词', '形': '形容词', '副': '副词', '代': '代词', '量': '量词',
    '助': '助词', '連': '连词', '介': '介词', '感': '感叹词', '數': '数词', '嘆': '叹词',
    '擬': '拟声词',
  };
  const POS_EN = {
    n: 'noun', v: 'verb', vt: 'verb', vi: 'verb', a: 'adjective', adj: 'adjective',
    ad: 'adverb', adv: 'adverb', prep: 'preposition', conj: 'conjunction', pron: 'pronoun',
    num: 'numeral', art: 'article', int: 'interjection', interj: 'interjection',
    abbr: 'abbreviation', aux: 'auxiliary verb', pl: 'plural', past: 'past tense',
  };
  function posLabel(pos) {
    if (!pos) return '';
    const p = String(pos).trim();
    if (POS_ZH[p]) return POS_ZH[p];
    const low = p.toLowerCase();
    if (POS_EN[low]) return POS_EN[low].charAt(0).toUpperCase() + POS_EN[low].slice(1);
    const simp = toSimplified(p);
    return simp.charAt(0).toUpperCase() + simp.slice(1);
  }

  // Convert CC-CEDICT numbered pinyin (xue2 xi2) to tone marks (xué xí).
  const TONE_MARKS = {
    a: ['ā', 'á', 'ǎ', 'à'],
    e: ['ē', 'é', 'ě', 'è'],
    i: ['ī', 'í', 'ǐ', 'ì'],
    o: ['ō', 'ó', 'ǒ', 'ò'],
    u: ['ū', 'ú', 'ǔ', 'ù'],
    'ü': ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
  };
  function pinyinTones(py) {
    return String(py || '').trim().split(/\s+/).filter(Boolean).map((syll) => {
      const m = syll.match(/^([A-Za-zü:v]+)([0-5])?$/);
      if (!m) return syll.toLowerCase();
      let base = m[1].toLowerCase().replace(/u:/g, 'ü').replace(/v/g, 'ü');
      const tone = m[2] ? parseInt(m[2], 10) : 5;
      if (tone >= 1 && tone <= 4) {
        let idx = -1;
        if (base.includes('a')) idx = base.indexOf('a');
        else if (base.includes('e')) idx = base.indexOf('e');
        else if (base.includes('ou')) idx = base.indexOf('o');
        else {
          for (let i = base.length - 1; i >= 0; i--) {
            if ('iouü'.includes(base[i])) { idx = i; break; }
          }
        }
        if (idx >= 0 && TONE_MARKS[base[idx]]) base = base.slice(0, idx) + TONE_MARKS[base[idx]][tone - 1] + base.slice(idx + 1);
      }
      return base;
    }).join(' ');
  }

  const STOP_WORDS = new Set((
    'a an the and or but if of to in on at for with from by as is are was were be been being am ' +
    'do does did have has had i you he she it we they me him her us them my your his its our their ' +
    'this that these those there here what which who whom whose when where why how not no so too ' +
    'very can could will would shall should may might must just also than then into about over ' +
    'under again more most some any all each other such only own same up down out off'
  ).split(' '));

  function contentWords(text) {
    const seen = new Set();
    const out = [];
    for (const raw of text.split(/[^A-Za-z-]+/)) {
      const w = raw.replace(/^-+|-+$/g, '');
      if (w.length < 3) continue;
      const low = w.toLowerCase();
      if (STOP_WORDS.has(low) || seen.has(low)) continue;
      seen.add(low);
      out.push(w);
      if (out.length >= 6) break;
    }
    return out;
  }

  /* ============================================================
     Inline icons
     ============================================================ */
  const ICON = (paths) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const SPEAKER_SVG = ICON('<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4Z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6"/><path d="M18 6.5a8 8 0 0 1 0 11"/>');
  const BOOK_SVG = ICON('<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21.5v-16Z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v16h5.5A2.5 2.5 0 0 1 20 21.5v-16Z"/>');
  const BULB_SVG = ICON('<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.3 2.2h4.6c.2-.9.6-1.6 1.3-2.2A6 6 0 0 0 12 3Z"/>');
  const MAP_SVG = ICON('<circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="M8.2 6H14a3 3 0 0 1 0 6h-4a3 3 0 0 0 0 6h3.8"/>');
  const SEARCH_SVG = ICON('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/>');
  const UP_SVG = ICON('<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>');
  const TRASH_SVG = ICON('<path d="M5 7h14"/><path d="M10 7V5h4v2"/><path d="M7 7l1 12h8l1-12"/><path d="M10 11v5"/><path d="M14 11v5"/>');
  const FLAME_SVG = ICON('<path d="M12 3c1 3-1.5 4.5-1.5 6.5a2.5 2.5 0 0 0 5 0c0-1-.5-1.8-.5-1.8s2.5 1.7 2.5 4.3a5.5 5.5 0 0 1-11 0C6.5 8 10 6 12 3Z"/>');
  const TROPHY_SVG = ICON('<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4a2 2 0 0 0 0 4h3"/><path d="M17 6h3a2 2 0 0 1 0 4h-3"/>');
  const SPARK_SVG = ICON('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>');

  /* ============================================================
     State and DOM
     ============================================================ */
  const state = {
    langPref: 'en', rate: 1, requestId: 0, activeSpeakBtn: null,
    current: null, samples: null, onlineTerm: '', view: 'search',
  };
  let speakToken = 0;

  const form = $('#searchForm');
  const input = $('#term');
  const clearBtn = $('#clearBtn');
  const statusEl = $('#status');
  const resultEl = $('#result');
  const langHint = $('#langHint');
  const savedSection = $('#savedSection');
  const savedList = $('#savedList');
  const savedSearchEl = $('#savedSearch');
  const savedSearchRow = $('#savedSearchRow');
  const savedCountNote = $('#savedCountNote');
  const exportOpenBtn = $('#exportOpen');
  const exportDialogEl = $('#exportDialog');
  const savedJump = $('#savedJump');
  const savedCount = $('#savedCount');
  const savedClear = $('#savedClear');
  const quizSection = $('#quizSection');
  const quizRoot = $('#quizRoot');
  const quizJump = $('#quizJump');
  const pinyinBarEl = $('#pinyinBar');
  const engBarEl = $('#engBar');
  const crossLangBarEl = $('#crossLangBar');
  const howStepsEl = $('#howSteps');

  const PLACEHOLDER = {
    en: 'English word or sentence…',
    zh: '输入中文词语或拼音…',
  };
  const HINTS = {
    en: 'English · offline dictionary (ECDICT)',
    zh: '中文 · 输入拼音选汉字 · 离线词典 (CC-CEDICT)',
  };

  /* ============================================================
     Voice (browser speech synthesis)
     ============================================================ */
  const hasSpeech = !!window.speechSynthesis && typeof window.SpeechSynthesisUtterance !== 'undefined';
  const hasAudio = typeof window.Audio !== 'undefined';
  const canListen = hasSpeech || hasAudio;
  const synth = hasSpeech ? window.speechSynthesis : null;
  let voices = [];
  let currentAudio = null;

  function loadVoices() {
    if (!hasSpeech) return;
    try { voices = synth.getVoices() || []; } catch (_) { voices = []; }
  }
  if (hasSpeech) {
    loadVoices();
    if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', loadVoices);
    else synth.onvoiceschanged = loadVoices;
  }

  function pickVoice(lang) {
    if (!voices.length) loadVoices();
    const norm = voices.map((v) => ({ v, l: String(v.lang || '').toLowerCase().replace(/_/g, '-') }));
    const order = lang === 'zh'
      ? ['zh-cn', 'zh-hans', 'zh-sg', 'zh-tw', 'zh-hant', 'zh-hk', 'zh']
      : ['en-us', 'en-gb', 'en-au', 'en-ca', 'en'];
    for (const key of order) {
      const found = norm.find((x) => x.l === key || x.l.startsWith(key + '-') || (key.length === 2 && x.l.startsWith(key)));
      if (found) return found.v;
    }
    return null;
  }

  function clearSpeaking() {
    $$('.is-speaking').forEach((el) => {
      el.classList.remove('is-speaking');
      el.setAttribute('aria-label', el.dataset.speak ? `Listen to ${el.dataset.speak}` : 'Listen');
    });
  }

  function stopSpeaking() {
    speakToken += 1;
    if (currentAudio) {
      try { currentAudio.pause(); } catch (_) { /* ignore */ }
      currentAudio = null;
    }
    if (hasSpeech) { try { synth.cancel(); } catch (_) { /* ignore */ } }
    clearSpeaking();
    state.activeSpeakBtn = null;
  }

  /* Spoken audio is requested for the exact word or sentence shown on the card.
     Order: dictionary/Google text-to-speech audio first, browser voice as fallback. */
  const TTS_MAX_CHUNK = 180;
  function googleTtsUrl(text, lang) {
    return 'https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=' +
      (lang === 'zh' ? 'zh-CN' : 'en-US') + '&q=' + encodeURIComponent(text);
  }
  function youdaoUrl(text, lang) {
    return lang === 'zh'
      ? 'https://dict.youdao.com/dictvoice?le=zh&audio=' + encodeURIComponent(text)
      : 'https://dict.youdao.com/dictvoice?type=2&audio=' + encodeURIComponent(text);
  }

  function markSpeaking(btn, on) {
    if (!btn) return;
    btn.classList.toggle('is-speaking', on);
    btn.setAttribute('aria-label', on ? 'Stop' : (btn.dataset.speak ? `Listen to ${btn.dataset.speak}` : 'Listen'));
  }

  function finishSpeaking(btn, token) {
    if (token !== speakToken) return;
    currentAudio = null;
    markSpeaking(btn, false);
    if (state.activeSpeakBtn === btn) state.activeSpeakBtn = null;
  }

  function speakWithBrowser(text, lang, btn, token) {
    if (!hasSpeech || !text || token !== speakToken) { finishSpeaking(btn, token); return; }
    const start = () => {
      if (token !== speakToken) { finishSpeaking(btn, token); return; }
      const u = new SpeechSynthesisUtterance(text);
      const voice = pickVoice(lang);
      if (voice) u.voice = voice;
      u.lang = (voice && voice.lang) || (lang === 'zh' ? 'zh-CN' : 'en-US');
      u.rate = state.rate;
      u.pitch = 1;
      u.onstart = () => { if (token === speakToken) markSpeaking(btn, true); };
      const done = () => finishSpeaking(btn, token);
      u.onend = done;
      u.onerror = done;
      try { synth.cancel(); } catch (_) { /* ignore */ }
      setTimeout(() => {
        if (token !== speakToken) return;
        try { synth.speak(u); } catch (_) { done(); }
      }, 80);
    };
    loadVoices();
    if (voices.length) { start(); return; }
    // Some browsers load the voice list late. Wait up to about one second, then speak anyway.
    let waited = 0;
    const timer = setInterval(() => {
      if (token !== speakToken) { clearInterval(timer); return; }
      loadVoices();
      waited += 100;
      if (voices.length || waited >= 900) { clearInterval(timer); start(); }
    }, 100);
  }

  function playTtsAudio(text, lang, btn, token) {
    const chunks = chunkText(cleanText(text), TTS_MAX_CHUNK);
    if (!chunks.length || chunks.some((c) => c.length > 200)) {
      speakWithBrowser(text, lang, btn, token);
      return;
    }
    // Chinese words: dictionary voice first. Sentences and English: Google voice first.
    const sources = (lang === 'zh' && chunks.length === 1) ? ['youdao', 'google'] : ['google', 'youdao'];
    let srcIdx = 0;
    let chunkIdx = 0;
    let started = false;
    let attempt = 0;

    const playChunk = () => {
      if (token !== speakToken) return;
      if (chunkIdx >= chunks.length) { finishSpeaking(btn, token); return; }
      const my = ++attempt;
      const source = sources[srcIdx];
      const url = source === 'youdao' ? youdaoUrl(chunks[chunkIdx], lang) : googleTtsUrl(chunks[chunkIdx], lang);
      const fail = () => {
        if (token !== speakToken || my !== attempt || started) return;
        srcIdx += 1;
        chunkIdx = 0;
        if (srcIdx >= sources.length) { speakWithBrowser(text, lang, btn, token); return; }
        playChunk();
      };
      let audio;
      try { audio = new Audio(url); } catch (_) { fail(); return; }
      currentAudio = audio;
      audio.preload = 'auto';
      try { audio.playbackRate = state.rate; } catch (_) { /* ignore */ }
      audio.addEventListener('playing', () => {
        if (token !== speakToken || my !== attempt) return;
        started = true;
        markSpeaking(btn, true);
      });
      audio.addEventListener('ended', () => {
        if (token !== speakToken || my !== attempt) return;
        chunkIdx += 1;
        playChunk();
      });
      audio.addEventListener('error', fail);
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => { if (token === speakToken && my === attempt && !started) fail(); });
      }
    };
    playChunk();
  }

  function speak(text, lang, btn) {
    if (!canListen || !text) return;
    const token = ++speakToken;
    const wasPlaying = !!(currentAudio && !currentAudio.paused) || (hasSpeech && (synth.speaking || synth.pending));
    const sameBtn = !!btn && btn === state.activeSpeakBtn;
    if (currentAudio) { try { currentAudio.pause(); } catch (_) { /* ignore */ } currentAudio = null; }
    if (hasSpeech) { try { synth.cancel(); } catch (_) { /* ignore */ } }
    clearSpeaking();
    state.activeSpeakBtn = null;
    if (wasPlaying && sameBtn) return;
    if (btn) state.activeSpeakBtn = btn;
    if (hasAudio) playTtsAudio(text, lang, btn, token);
    else speakWithBrowser(text, lang, btn, token);
  }

  /* ============================================================
     Network: dictionary APIs and translation
     ============================================================ */
  async function fetchJSON(url, timeout = 15000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (res.status === 404) return { notFound: true };
      if (!res.ok) throw new Error(`The service answered with error ${res.status}.`);
      return { data: await res.json() };
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error('The lookup took too long. Check your connection and try again.');
      if (err instanceof TypeError) throw new Error('Could not reach the dictionary service. Check your connection and try again.');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /* ============================================================
     Offline dictionaries (ECDICT for English, CC-CEDICT for Chinese)
     Loaded on demand from /data/. No network lookup is needed.
     ============================================================ */
  let enDictPromise = null;
  function loadEnDict() {
    if (enDictPromise) return enDictPromise;
    enDictPromise = fetchJSON('data/en_dict.json', 30000).then((res) => {
      if (!res || !res.data || typeof res.data !== 'object') throw new Error('The English dictionary file could not be loaded.');
      return res.data;
    }).catch((err) => {
      enDictPromise = null;
      throw err;
    });
    return enDictPromise;
  }

  let enFormsPromise = null;
  function loadEnForms() {
    if (enFormsPromise) return enFormsPromise;
    enFormsPromise = fetchJSON('data/en_forms.json', 30000).then((res) => {
      if (!res || !res.data || typeof res.data !== 'object') throw new Error('The English word forms file could not be loaded.');
      return res.data;
    }).catch((err) => {
      enFormsPromise = null;
      throw err;
    });
    return enFormsPromise;
  }

  let zhDictPromise = null;
  function loadZhDict() {
    if (zhDictPromise) return zhDictPromise;
    zhDictPromise = fetchJSON('data/zh_dict.json', 30000).then((res) => {
      if (!res || !res.data || typeof res.data !== 'object') throw new Error('The Chinese dictionary file could not be loaded.');
      return res.data;
    }).catch((err) => {
      zhDictPromise = null;
      throw err;
    });
    return zhDictPromise;
  }

  // Returns { key, entry, base }. base is set when an inflected form (for example
  // "ran" or "studies") is matched to its base word in the offline dictionary.
  async function lookupEnglishOffline(word) {
    const key = cleanText(String(word || '')).toLowerCase();
    if (!key) return null;
    const dict = await loadEnDict();
    if (Object.prototype.hasOwnProperty.call(dict, key)) return { key, entry: dict[key], base: '' };
    const forms = await loadEnForms();
    const base = Object.prototype.hasOwnProperty.call(forms, key) ? cleanText(String(forms[key] || '')).toLowerCase() : '';
    if (base && base !== key && Object.prototype.hasOwnProperty.call(dict, base)) {
      return { key, entry: dict[base], base };
    }
    return null;
  }

  async function lookupChineseOffline(text) {
    const key = cleanText(toSimplified(text));
    if (!key) return null;
    const dict = await loadZhDict();
    return Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : null;
  }

  /* Pinyin -> 汉字 candidates (data/zh_pinyin.json, loaded on demand).
     Typing "kai xing" in 中文 mode suggests 开心 under the search box,
     and a lookup converts to the top candidate with a candidate banner. */
  let pinyinIndexPromise = null;
  let pinyinTimer = null;
  let pinyinToken = 0;

  function loadPinyinIndex() {
    if (pinyinIndexPromise) return pinyinIndexPromise;
    pinyinIndexPromise = fetchJSON('data/zh_pinyin.json', 30000).then((res) => {
      if (!res || !res.data || typeof res.data !== 'object') throw new Error('The pinyin index could not be loaded.');
      return res.data;
    }).catch((err) => {
      pinyinIndexPromise = null;
      throw err;
    });
    return pinyinIndexPromise;
  }

  function normalizePinyinKey(text) {
    return String(text || '').toLowerCase().replace(/ü/g, 'u').replace(/u:/g, 'u').replace(/v/g, 'u').replace(/[^a-z]/g, '');
  }

  function isPinyinLike(text) {
    const t = cleanText(text);
    return /^[A-Za-z\s']+$/.test(t) && /[A-Za-z]/.test(t) && normalizePinyinKey(t).length >= 2;
  }

  function pinyinSuggestionWanted(text) {
    return state.langPref === 'zh' && isPinyinLike(text);
  }

  // Exact toneless key first, then common learner variants: final -ng/-n
  // confusion (typing "kai xing" for 开心 kāi xīn) on the whole string or
  // on the last syllable. Exact matches always win over variants.
  function pinyinKeyVariants(text) {
    const tokens = cleanText(text).toLowerCase().split(/\s+/).filter(Boolean).map((t) => normalizePinyinKey(t)).filter(Boolean);
    const base = tokens.join('');
    const keys = [base];
    const add = (k) => { if (k && k.length >= 2 && !keys.includes(k)) keys.push(k); };
    if (base.endsWith('ng')) add(base.slice(0, -1));
    else if (base.endsWith('n')) add(base + 'g');
    if (tokens.length >= 2) {
      const last = tokens[tokens.length - 1];
      const head = tokens.slice(0, -1).join('');
      if (last.endsWith('ng')) add(head + last.slice(0, -1));
      else if (last.endsWith('n')) add(head + last + 'g');
    }
    return keys;
  }

  /* Built-in pinyin IME state (中文 mode). The pending segment is the
     trailing run of letters/spaces in the search box; choosing a candidate
     replaces that segment (or its consumed prefix) with 汉字, and any
     remaining letters stay pending so sentences can be built word by word. */
  let imeCands = [];
  let imeSelected = 0;
  let imeExpanded = false;
  let imeConsumed = 0;
  let imeSegmentRaw = '';
  let pinyinSyllables = null;
  let engSuggestPromise = null;
  let engTimer = null;
  let engToken = 0;

  function getPinyinSyllables(idx) {
    if (pinyinSyllables) return pinyinSyllables;
    const set = new Set();
    for (const list of Object.values(idx)) {
      if (!Array.isArray(list)) continue;
      for (const p of list) {
        if (!Array.isArray(p) || !p[1]) continue;
        for (const syl of String(p[1]).split(/\s+/)) {
          const s = normalizePinyinKey(syl);
          if (s) set.add(s);
        }
      }
    }
    pinyinSyllables = set;
    return set;
  }

  // Segment a spaceless toneless string into valid syllables (longest first).
  function segmentPinyin(norm, syllables) {
    const memo = new Map();
    const rec = (pos) => {
      if (pos === norm.length) return [];
      if (memo.has(pos)) return memo.get(pos);
      let out = null;
      const maxL = Math.min(6, norm.length - pos);
      for (let L = maxL; L >= 1; L--) {
        const s = norm.slice(pos, pos + L);
        if (syllables.has(s)) {
          const rest = rec(pos + L);
          if (rest) { out = [s, ...rest]; break; }
        }
      }
      memo.set(pos, out);
      return out;
    };
    return rec(0);
  }

  function trailingPinyinSegment(value) {
    const m = String(value || '').match(/((?:[A-Za-z']+\s*)+)$/);
    if (!m) return '';
    return /[A-Za-z]/.test(m[1]) ? m[1] : '';
  }

  function imeMapPairs(raw, consumed) {
    return raw
      .filter((p) => Array.isArray(p) && p[0])
      .slice(0, 12)
      .map((p) => ({ word: cleanText(p[0]), py: cleanText(p[1] || ''), gloss: cleanText(p[2] || ''), consumed }))
      .filter((c) => c.word);
  }

  async function findImeCandidates(rawSegment) {
    const norm = normalizePinyinKey(rawSegment);
    if (norm.length < 1) return { cands: [], consumed: 0 };
    const idx = await loadPinyinIndex();
    for (const key of pinyinKeyVariants(rawSegment)) {
      const raw = idx[key];
      if (Array.isArray(raw) && raw.length) return { cands: imeMapPairs(raw, norm.length), consumed: norm.length };
    }
    const syllables = getPinyinSyllables(idx);
    const seg = segmentPinyin(norm, syllables);
    if (seg) {
      for (let k = seg.length; k >= 1; k--) {
        const keyK = seg.slice(0, k).join('');
        const raw = idx[keyK];
        if (Array.isArray(raw) && raw.length) return { cands: imeMapPairs(raw, keyK.length), consumed: keyK.length };
      }
    }
    // Typo guard: only a near-complete segmentable prefix may suggest —
    // the candidate key itself must cover all but at most 2 letters.
    for (let end = norm.length - 1; end >= Math.max(2, norm.length - 2); end--) {
      const seg2 = segmentPinyin(norm.slice(0, end), syllables);
      if (!seg2) continue;
      for (let k = seg2.length; k >= 1; k--) {
        const keyK = seg2.slice(0, k).join('');
        if (keyK.length < norm.length - 2) continue;
        const raw = idx[keyK];
        if (Array.isArray(raw) && raw.length) return { cands: imeMapPairs(raw, keyK.length), consumed: keyK.length };
      }
    }
    return { cands: [], consumed: 0 };
  }

  function renderImeBar() {
    if (!pinyinBarEl) return;
    if (!imeCands.length) { pinyinBarEl.hidden = true; pinyinBarEl.innerHTML = ''; return; }
    const showCount = imeExpanded ? imeCands.length : Math.min(5, imeCands.length);
    const chips = imeCands.slice(0, showCount).map((c, i) => {
      const num = i < 5 ? `<span class="pinyin-num">${i + 1}</span>` : '';
      const gloss = c.gloss ? `<span class="pinyin-gloss">${esc(c.gloss)}</span>` : '';
      return `<button type="button" class="pinyin-chip${i === imeSelected ? ' is-selected' : ''}" data-pinyin-idx="${i}" lang="zh-Hans">${num}<span class="pinyin-word">${esc(c.word)}</span><small>${esc(pinyinTones(c.py))}</small>${gloss}</button>`;
    }).join('');
    const more = imeCands.length > 5 ? `<button type="button" class="pinyin-more" data-pinyin-more>${imeExpanded ? 'Less' : 'More'}</button>` : '';
    pinyinBarEl.innerHTML = '<span class="pinyin-label">汉字</span>' + chips + more;
    pinyinBarEl.hidden = false;
  }

  function pickImeCandidate(i) {
    const c = imeCands[i];
    if (!c) return;
    const seg = imeSegmentRaw || trailingPinyinSegment(input.value);
    if (!seg) return;
    const before = input.value.slice(0, input.value.length - seg.length);
    const remaining = normalizePinyinKey(seg).slice(c.consumed || normalizePinyinKey(seg).length);
    input.value = before + c.word + remaining;
    clearBtn.hidden = !input.value.trim();
    imeCands = []; imeSelected = 0; imeExpanded = false; imeSegmentRaw = '';
    pinyinToken += 1;
    if (remaining) refreshPinyinBar();
    else if (pinyinBarEl) { pinyinBarEl.hidden = true; pinyinBarEl.innerHTML = ''; }
    try { input.setSelectionRange(input.value.length, input.value.length); } catch (_) { /* ignore */ }
  }

  async function refreshPinyinBar() {
    if (!pinyinBarEl) return;
    const token = ++pinyinToken;
    if (state.langPref !== 'zh') { imeCands = []; imeSegmentRaw = ''; pinyinBarEl.hidden = true; pinyinBarEl.innerHTML = ''; return; }
    const seg = trailingPinyinSegment(input ? input.value : '');
    imeSegmentRaw = seg;
    if (!seg || normalizePinyinKey(seg).length < 1) { imeCands = []; pinyinBarEl.hidden = true; pinyinBarEl.innerHTML = ''; return; }
    let res = { cands: [], consumed: 0 };
    try { res = await findImeCandidates(seg); } catch (_) { res = { cands: [], consumed: 0 }; }
    if (token !== pinyinToken) return;
    imeCands = res.cands; imeConsumed = res.consumed; imeSelected = 0; imeExpanded = false;
    renderImeBar();
  }

  function schedulePinyinBar() {
    clearTimeout(pinyinTimer);
    pinyinTimer = setTimeout(() => { refreshPinyinBar(); }, 180);
  }

  /* English suggestions (Eng mode, from the second letter). */
  function loadEnSuggest() {
    if (engSuggestPromise) return engSuggestPromise;
    engSuggestPromise = fetchJSON('data/en_suggest.json', 30000).then((res) => {
      if (!res || !Array.isArray(res.data)) throw new Error('The English suggestion list could not be loaded.');
      return res.data;
    }).catch((err) => {
      engSuggestPromise = null;
      throw err;
    });
    return engSuggestPromise;
  }

  // Near-miss suggestions for a word that is not in the dictionary:
  // prefix completions first, then small edit distances over the
  // frequency-ordered English list, most common first.
  function editDistanceCapped(a, b, max) {
    const al = a.length;
    const bl = b.length;
    if (Math.abs(al - bl) > max) return max + 1;
    let prev = Array.from({ length: bl + 1 }, (_, i) => i);
    for (let i = 1; i <= al; i++) {
      const cur = [i];
      let rowMin = i;
      for (let j = 1; j <= bl; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return max + 1;
      prev = cur;
    }
    return prev[bl];
  }

  async function englishSuggestions(word) {
    const w = cleanText(word).toLowerCase().replace(/[^a-z'\-]/g, '');
    if (w.length < 3) return [];
    let list = [];
    try { list = await loadEnSuggest(); } catch (_) { return []; }
    if (!Array.isArray(list)) return [];
    const maxD = w.length <= 4 ? 2 : (w.length <= 7 ? 2 : 3);
    const scored = [];
    for (let idx = 0; idx < list.length; idx++) {
      const cand = list[idx];
      if (!cand || cand === w) continue;
      if (cand.startsWith(w)) { scored.push({ w: cand, d: 0, adj: 0, idx }); continue; }
      if (Math.abs(cand.length - w.length) > maxD) continue;
      const d = editDistanceCapped(w, cand, maxD);
      if (d > maxD) continue;
      // Rank intended words above merely similar short words: a
      // candidate containing the whole typed string ("gret" in
      // "regret") or sharing a 3+ letter prefix ("regt" -> "regret")
      // gets a head start over unrelated distance-1 words ("rest").
      let adj = d;
      if (cand.includes(w)) adj = d - 2;
      else {
        let lcp = 0;
        while (lcp < w.length && lcp < cand.length && w[lcp] === cand[lcp]) lcp++;
        if (lcp >= 3) adj = d - 1;
      }
      scored.push({ w: cand, d, adj, idx });
    }
    scored.sort((a, b) => (a.adj - b.adj) || (a.idx - b.idx));
    return scored.slice(0, 6).map((s) => s.w);
  }

  // Suggestions for a Chinese-mode miss: near-miss English words for any
  // Latin run (typing English in 中文 mode), plus real dictionary words
  // hiding inside the input (segmenter sub-words, then single characters).
  async function zhSuggestions(text) {
    const simp = toSimplified(cleanText(text));
    const out = [];
    const seen = new Set();
    const push = (t, lang) => {
      const key = lang + ':' + t;
      if (t && t !== simp && !seen.has(key)) { seen.add(key); out.push({ text: t, lang }); }
    };
    const latinRuns = simp.match(/[A-Za-z][A-Za-z'\-]*/g) || [];
    for (const run of latinRuns) {
      for (const w of await englishSuggestions(run)) push(w, 'en');
    }
    let dict = null;
    try { dict = await loadZhDict(); } catch (_) { dict = null; }
    if (dict) {
      for (const chip of zhSentenceChips(simp)) {
        if (Object.prototype.hasOwnProperty.call(dict, chip.text)) push(chip.text, 'zh');
      }
      for (const ch of [...simp]) {
        if (/[\u3400-\u9FFF]/.test(ch) && Object.prototype.hasOwnProperty.call(dict, ch)) push(ch, 'zh');
      }
    }
    return out.slice(0, 6);
  }

  async function notFoundSuggestions(text, lang) {
    const t = cleanText(text);
    const hasCjk = /[\u3400-\u9FFF]/.test(t);
    if (lang === 'zh' || hasCjk) return zhSuggestions(t);
    if (/[A-Za-z]/.test(t)) {
      const first = t.split(/\s+/).filter(Boolean)[0] || '';
      return (await englishSuggestions(first)).map((w) => ({ text: w, lang: 'en' }));
    }
    return [];
  }

  async function refreshEngBar() {
    if (!engBarEl) return;
    const token = ++engToken;
    if (state.langPref !== 'en') { engBarEl.hidden = true; engBarEl.innerHTML = ''; return; }
    const val = input ? input.value : '';
    const m = val.match(/([A-Za-z][A-Za-z'\-]*)$/);
    if (!m || m[1].length < 2) { engBarEl.hidden = true; engBarEl.innerHTML = ''; return; }
    const prefix = m[1].toLowerCase();
    let list = [];
    try { list = await loadEnSuggest(); } catch (_) { list = []; }
    if (token !== engToken) return;
    const cands = (Array.isArray(list) ? list : []).filter((w) => w.startsWith(prefix) && w !== prefix).slice(0, 8);
    if (!cands.length) { engBarEl.hidden = true; engBarEl.innerHTML = ''; return; }
    engBarEl.innerHTML = '<span class="pinyin-label">Words</span>' + cands.map((w) =>
      `<button type="button" class="pinyin-chip eng-chip" data-eng-suggest="${esc(w)}">${esc(w)}</button>`).join('');
    engBarEl.hidden = false;
  }

  function scheduleEngBar() {
    clearTimeout(engTimer);
    engTimer = setTimeout(() => { refreshEngBar(); }, 120);
  }

  function chunkText(text, max) {
    if (text.length <= max) return [text];
    const pieces = text.match(/[^.!?。！？]+[.!?。！？]*\s*/g) || [text];
    const out = [];
    let cur = '';
    for (const p of pieces) {
      if (cur && (cur + p).length > max) { out.push(cur.trim()); cur = ''; }
      cur += p;
    }
    if (cur.trim()) out.push(cur.trim());
    return out.filter(Boolean);
  }

  /* ============================================================
     Dictionary lookup is offline-only (ECDICT + CC-CEDICT).
     The animated visual is built into the app; Tatoeba examples and
     online TTS still load after a result, in their own sections below.
     ============================================================ */

  /* ============================================================
     Build models
     ============================================================ */
  function plainEnglishFor(def) {
    let d = cleanText(def).replace(/\s*\([^)]*\)/g, '').replace(/\s*\[[^\]]*\]/g, '');
    d = stripTrail(d);
    if (!d) return '';
    d = d.replace(/^(A|An|The)\s+/, (m) => m.toLowerCase());
    if (/^to\s+/i.test(d)) return `It means to ${d.replace(/^to\s+/i, '')}.`;
    return `It means ${d}.`;
  }

  // ECDICT stores line breaks as a literal "\\n". Accept real newlines too.
  const splitEcdictLines = (value) => String(value || '').split(/\\n|\r?\n/).map(cleanText).filter(Boolean);

  function parseEcdictSenses(definition, translation) {
    const lines = splitEcdictLines(definition);
    const source = lines.length ? lines : splitEcdictLines(translation);
    const byPos = new Map();
    let currentPos = '';
    for (const line of source) {
      let text = line;
      const m = line.match(/^([A-Za-z]{1,6})\.\s+(.+)$/);
      if (m && POS_EN[m[1].toLowerCase()]) {
        currentPos = POS_EN[m[1].toLowerCase()];
        text = m[2];
      }
      const def = stripTrail(text);
      if (!def) continue;
      if (!byPos.has(currentPos)) byPos.set(currentPos, { pos: currentPos, defs: [] });
      const sense = byPos.get(currentPos);
      if (sense.defs.length >= 3) continue;
      if (sense.defs.some((d) => d.def.toLowerCase() === def.toLowerCase())) continue;
      sense.defs.push({ def, example: null });
    }
    return Array.from(byPos.values()).filter((s) => s.defs.length).slice(0, 4);
  }

  // Build a word model from one ECDICT entry: { p, d, t, pos, o, b, f, ex }.
  // baseForm is the base word when key is an inflected form (for example ran -> run).
  function extractEnglishWordOffline(key, entry, baseForm = '') {
    const senses = parseEcdictSenses(entry.d, entry.t);
    const flatDefs = senses.flatMap((s) => s.defs.map((d) => ({ pos: s.pos, def: d.def })));
    const primary = flatDefs[0] || { pos: '', def: '' };
    const clearest = flatDefs.find((d) => d.def.length >= 24) || primary;
    const zhLines = splitEcdictLines(entry.t).map((line) => line.replace(/^([a-z]{1,6}\.)\s*/i, '').trim()).filter(Boolean);
    const plainExtra = zhLines.slice(0, 3).join('；') || null;
    return {
      kind: 'word',
      lang: 'en',
      text: key,
      phonetic: cleanText(entry.p),
      pos: primary.pos || '',
      senses,
      example: null,
      sampleExamples: [],
      synonyms: [],
      plainTitle: 'In simple words',
      plainMain: plainEnglishFor(clearest.def),
      plainExtraLabel: plainExtra ? '中文' : '',
      plainExtra,
      plainNote: '',
      primaryDef: primary.def,
      source: 'ECDICT · offline dictionary (MIT)',
      note: baseForm ? `Base form: ${baseForm}` : '',
      chips: [],
      englishHint: baseForm || key,
    };
  }

  // Build a Chinese word model from CC-CEDICT readings: [{ py, def: [...] }].
  function extractChineseWordOffline(rawInput, readings) {
    const clean = (readings || [])
      .filter((r) => r && Array.isArray(r.def))
      .map((r) => ({ py: cleanText(r.py), def: r.def.map((d) => cleanText(d)).filter(Boolean) }))
      .filter((r) => r.py || r.def.length);
    if (!clean.length) return null;
    const pinyins = unique(clean.map((r) => (r.py ? pinyinTones(r.py) : '')));
    const senses = clean.slice(0, 4).map((r) => ({
      pos: '',
      label: r.py ? pinyinTones(r.py) : '',
      defs: r.def.slice(0, 4).map((d) => ({ def: stripTrail(d), example: null })),
    }));
    const firstDefs = clean[0].def;
    const primaryDef = stripTrail(firstDefs[0] || '');
    const glossy = firstDefs.slice(0, 3).map(stripTrail).filter(Boolean).join('; ');
    const hintSource = stripTrail(String(firstDefs[0] || '').replace(/^\([^)]*\)\s*/g, '').split(/[;；]/)[0]).replace(/^to\s+/i, '').replace(/^(a|an|the)\s+/i, '');
    return {
      kind: 'word',
      lang: 'zh',
      text: toSimplified(rawInput),
      phonetic: pinyins.join(' / '),
      pos: '',
      senses,
      example: null,
      sampleExamples: [],
      synonyms: [],
      plainTitle: 'In simple words',
      plainMain: glossy ? `It means ${glossy}.` : '',
      plainExtraLabel: '',
      plainExtra: null,
      plainNote: '',
      primaryDef,
      source: 'CC-CEDICT · offline dictionary (CC BY-SA 4.0)',
      note: '',
      chips: [],
      englishHint: hintSource,
    };
  }

  function extractEnglishSentence(text, translation) {
    return {
      kind: 'sentence',
      lang: 'en',
      text,
      phonetic: '',
      pos: '',
      senses: [],
      example: null,
      synonyms: [],
      translation,
      plainTitle: 'In simple words',
      plainMain: translation ? `This sentence means: 「${translation}」` : '',
      plainExtraLabel: '',
      plainExtra: null,
      primaryDef: '',
      source: '',
      note: '',
      chips: contentWords(text).map((w) => ({ text: w, lang: 'en' })),
    };
  }

  // Word chips for a Chinese sentence: small dictionary segmenter (vendor/zh-seg.js),
  // with function words and numbers removed.
  function zhSentenceChips(text) {
    const seg = window.WORDLENS_ZHSEG;
    if (!seg || !text) return [];
    try {
      return seg.chips(text, 6).map((w) => ({ text: w, lang: 'zh' }));
    } catch (_) {
      return [];
    }
  }

  function extractChineseSentence(text, translation) {
    const simple = toSimplified(text);
    return {
      kind: 'sentence',
      lang: 'zh',
      text: simple,
      phonetic: '',
      pos: '',
      senses: [],
      example: null,
      synonyms: [],
      translation,
      plainTitle: 'In simple words',
      plainMain: translation ? `This sentence means: “${translation}”` : '',
      plainExtraLabel: '',
      plainExtra: null,
      primaryDef: '',
      source: '',
      note: '',
      chips: zhSentenceChips(simple),
    };
  }

  /* ============================================================
     Lookup flows
     ============================================================ */
  function missingOfflineError() {
    return notFound();
  }

  // Offline first: English words come from ECDICT. No network call is made here.
  async function buildEnglish(text) {
    const tokens = text.split(/\s+/).filter(Boolean);
    const sentenceLike = /[.!?;:。！？]/.test(text) || tokens.length >= 3;

    if (!sentenceLike) {
      const key = cleanText(text).toLowerCase();
      const hit = await lookupEnglishOffline(key);
      if (hit) return extractEnglishWordOffline(hit.key, hit.entry, hit.base);
      // Two-word phrases that are not in the offline set fall through to a phrase result.
      // Mixed-script fragments are never English phrases either.
      const mixedScript = /[\u3400-\u9FFF]/.test(text) && /[A-Za-z]/.test(text);
      if (tokens.length === 1 || mixedScript) throw missingOfflineError(text, 'en');
    }

    return extractEnglishSentence(text, null);
  }

  // Offline first: Chinese words come from CC-CEDICT (simplified keys).
  async function buildChinese(text) {
    // Pure-Latin input is never a Chinese word or sentence, however
    // long ("importance" in 中文 mode): not-found with suggestions.
    if (!CJK_RE.test(text)) throw missingOfflineError(text, 'zh');
    const compact = text.replace(/\s+/g, '');
    const cjkCount = [...compact].filter((c) => /[\u3400-\u9FFF]/.test(c)).length;
    const sentenceLike = /[。！？；，,.!?;]/.test(text) || compact.length > 8;

    if (!sentenceLike) {
      const readings = await lookupChineseOffline(text);
      if (readings) return extractChineseWordOffline(text, readings);
      // Short misses are "not found" (offline only); longer pure-Chinese
      // compounds still show word chips. Mixed-script or pure-Latin input
      // (for example typing English in 中文 mode, giving "若gret") and
      // unconverted pinyin are never Chinese compounds: they must go to
      // the not-found prompt with suggestions, not render as a sentence.
      const latin = /[A-Za-z]/.test(compact);
      if (cjkCount <= 2 || latin) throw missingOfflineError(text, 'zh');
    }

    return extractChineseSentence(text, null);
  }

  /* ============================================================
     Rendering
     ============================================================ */
  function phoneticHtml(m) {
    return m.phonetic ? `<span class="phon">${esc(m.phonetic)}</span>` : '';
  }

  function highlightWord(text, word) {
    const body = cleanText(text);
    const w = cleanText(word);
    if (!w) return esc(body);
    const isAscii = /^[\x20-\x7E]+$/.test(w);
    let re;
    try {
      const escW = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      re = isAscii ? new RegExp(`(${escW}[A-Za-z]*)`, 'i') : new RegExp(`(${escW})`);
    } catch (_) {
      return esc(body);
    }
    const match = re.exec(body);
    if (!match) return esc(body);
    const start = match.index;
    const found = match[0];
    return `${esc(body.slice(0, start))}<mark class="word-mark">${esc(found)}</mark>${esc(body.slice(start + found.length))}`;
  }

  function listenButton(m, small) {
    if (!canListen) {
      return `<button type="button" class="listen-btn${small ? ' listen-btn--sm' : ''}" disabled aria-disabled="true">${SPEAKER_SVG}<span class="lbl-idle">Listen</span></button>`;
    }
    return `<button type="button" class="listen-btn${small ? ' listen-btn--sm' : ''}" data-speak="${esc(m.text)}" data-lang="${m.lang}" aria-label="Listen to ${esc(m.text)}">${SPEAKER_SVG}<span class="listen-bars" aria-hidden="true"><i></i><i></i><i></i></span><span class="lbl-idle">${small ? 'Hear it' : 'Listen'}</span><span class="lbl-busy">Speaking…</span></button>`;
  }

  function rateGroup() {
    const rates = [0.6, 0.8, 1].map((r) => `<button type="button" class="rate-chip${state.rate === r ? ' is-active' : ''}" data-rate="${r}" aria-pressed="${state.rate === r}">${r}×</button>`).join('');
    return `<div class="rate" role="group" aria-label="Voice speed"><span class="rate-label">Speed</span>${rates}</div>`;
  }

  function renderHero(m) {
    const isSentence = m.kind === 'sentence';
    const langName = m.lang === 'zh' ? '中文' : 'English';
    const posText = isSentence ? 'Sentence' : (m.pos ? posLabel(m.pos) : 'Word');
    const listenPanel = canListen
      ? `<div class="listen-panel">
          <div class="listen-bar">
            ${listenButton(m, false)}
            ${rateGroup()}
          </div>
        </div>`
      : '<p class="fine">Voice playback is not supported in this browser.</p>';
    return `<article class="card word-card ${isSentence ? 'is-sentence' : 'is-word'}">
      <div class="word-card-inner">
        <div class="word-head">
          <div class="badges">
            <span class="badge badge-${m.lang}">${langName}</span>
            <span class="badge badge-kind">${esc(posText)}</span>
          </div>
          <h2 class="word ${m.lang === 'zh' ? 'zh' : ''} ${isSentence ? 'sentence' : ''}" lang="${m.lang === 'zh' ? 'zh-Hans' : 'en'}">${esc(m.text)}</h2>
          ${m.phonetic ? `<p class="phon-line">${phoneticHtml(m)}</p>` : ''}
          ${m.note ? `<p class="word-note">${esc(m.note)}</p>` : ''}
        </div>
        ${listenPanel}
      </div>
    </article>`;
  }

  function renderSamplesBody(samples, lang, word) {
    const body = $('#samplesBody');
    if (!body) return;
    if (!samples || !samples.length) {
      body.innerHTML = '<p class="empty">No example sentences found for this word yet.</p>';
      return;
    }
    const zh = lang === 'zh';
    body.innerHTML = `<ol class="samples">${samples.map((s) => `<li class="sample">
        <p class="sample-text${zh ? ' zh' : ''}" lang="${zh ? 'en' : 'zh-Hans'}">${highlightWord(s.text, word)}</p>
        ${s.translation ? `<p class="sample-trans${zh ? '' : ' zh'}" lang="${zh ? 'en' : 'zh-Hans'}">${esc(s.translation)}</p>` : ''}
        <p class="sample-context">${esc(sampleContext(s.text, lang))}</p>
        ${canListen ? `<button type="button" class="sample-listen" data-speak="${esc(s.text)}" data-lang="${lang}" aria-label="Listen to ${esc(s.text)}">${SPEAKER_SVG}<span>Hear it</span></button>` : ''}
      </li>`).join('')}</ol>`;
  }

  // Standard example sentences: complete, natural sentences in wide
  // everyday use, with fragments such as "Happy." / "谢谢！" filtered
  // out. Tatoeba relevance order alone surfaces fragments like
  // "I regret leaving." — these scores rank fuller, common-vocabulary
  // sentences first; dictionary examples get a small boost.
  function isCompleteSample(text, lang) {
    const t = cleanText(text);
    if (!t) return false;
    if (lang === 'zh') {
      const chars = [...t].filter((c) => /[\u3400-\u9FFF]/.test(c));
      return chars.length >= 4 && chars.length <= 60 && /[。！？…]["'”’」』)]*$/.test(t);
    }
    const words = t.toLowerCase().match(/[a-z][a-z'\-]*/g) || [];
    return words.length >= 3 && words.length <= 30 && /[.!?]["'”’)]*$/.test(t);
  }

  function sentenceWords(text) {
    return String(text || '').toLowerCase().match(/[a-z][a-z'\-]*/g) || [];
  }

  function scoreEnglishSentence(text, target, dict) {
    const t = cleanText(text);
    const words = sentenceWords(t);
    if (words.length < 5 || words.length > 35) return null;
    if (!/[.!?]["'”’)]*$/.test(t)) return null;
    if (/\d|https?:|www\./i.test(t)) return null;
    // Dialogue fragments and list-like sentences model poor composition.
    if (/["“”]/.test(t) || (t.match(/,/g) || []).length > 3) return null;
    const toks = t.split(/\s+/).filter(Boolean);
    let proper = 0;
    for (let i = 1; i < toks.length; i++) {
      const tok = toks[i].replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
      if (/^[A-Z]/.test(tok) && tok !== 'I') proper += 1;
    }
    if (proper > 2) return null;
    const targetLow = cleanText(target).toLowerCase();
    const targetStem = targetLow.replace(/e$/, '');
    const isTarget = (w) => (w.startsWith(targetLow) && w.length - targetLow.length <= 4) || w === targetStem + 'ing';
    let known = 0; let oxford = 0; let unknown = 0;
    for (const w of words) {
      if (isTarget(w)) { known += 1; continue; }
      const e = dict ? dict[w] : null;
      if (dict && e) { known += 1; if (e.o === 1) oxford += 1; }
      else if (dict) unknown += 1;
      else known += 1;
    }
    if (dict && words.length && unknown / words.length > 0.35) return null;
    const avgLen = words.reduce((a, w) => a + w.length, 0) / Math.max(1, words.length);
    return oxford * 3 + known * 2 - unknown * 8 - Math.abs(words.length - 16) * 1.2 - Math.max(0, avgLen - 5.6) * 6 - proper * 4;
  }

  function scoreChineseSentence(text, target, dict) {
    const t = cleanText(text);
    const chars = [...t].filter((c) => /[\u3400-\u9FFF]/.test(c));
    if (chars.length < 8 || chars.length > 55) return null;
    if (!/[。！？…]["'”’」』)]*$/.test(t)) return null;
    // Dialogue snippets and price/number lines model poor composition.
    if (/["“”「」『』]|\d|[$%％]/.test(t)) return null;
    let rare = 0;
    if (dict) {
      for (const ch of chars) {
        if (!Object.prototype.hasOwnProperty.call(dict, ch) && !String(target).includes(ch)) rare += 1;
      }
      if (rare > 2) return null;
    }
    return 30 - Math.abs(chars.length - 22) - rare * 8;
  }

  function scoreSampleSentence(text, lang, word, dict) {
    return lang === 'zh' ? scoreChineseSentence(text, word, dict) : scoreEnglishSentence(text, word, dict);
  }

  // Short situation note for each example, derived only from cues that
  // are actually in the sentence (question/exclamation/formal wording/
  // reason connectors/first person). It elaborates where the sentence
  // fits — conversation, a comprehension passage, or composition —
  // without inventing a translation or a new example.
  function sampleContext(text, lang) {
    const t = cleanText(text);
    if (!t) return '';
    if (lang === 'zh') {
      if (/？["'”’」』)]*$/.test(t)) return 'Situation: asking a question — a pattern for interviews, discussions and reflective writing.';
      if (/！["'”’」』)]*$/.test(t)) return 'Situation: a strong feeling in the moment — expressive dialogue, or emphasis in writing.';
      if (/您|请|麻烦|多谢/.test(t)) return 'Situation: polite or formal wording — useful when speaking or writing to someone you respect.';
      if (/因为|由于|所以|如果|虽然|尽管|为了/.test(t)) return 'Situation: explaining a reason or condition — this pattern adds depth to composition sentences.';
      if (/^(我|我们|咱们)/.test(t)) return 'Situation: speaking about your own thoughts or feelings — common in personal recounts and essays.';
      return 'Situation: describing people or events — the kind of sentence used in stories, reports and comprehension passages.';
    }
    if (/\?["'”’)]*$/.test(t)) return 'Situation: asking a question — a pattern for interviews, discussions and reflective writing.';
    if (/!["'”’)]*$/.test(t)) return 'Situation: a strong feeling in the moment — expressive dialogue, or emphasis in writing.';
    if (/\b(inform|announce|apologise|apologize|sincerely|please)('|s|\b)|regret to (inform|say|announce)/i.test(t)) return 'Situation: polite or formal wording — useful in announcements, letters and formal emails.';
    if (/\b(because|since|although|though|if|when|while|so that)\b/i.test(t)) return 'Situation: explaining a reason or condition — this pattern adds depth to composition sentences.';
    if (/^(I|We|My|Our)\b/.test(t)) return 'Situation: speaking about your own thoughts or feelings — common in personal recounts and essays.';
    return 'Situation: describing people or events — the kind of sentence used in stories, reports and comprehension passages.';
  }

  // Token set used only to spot near-duplicate examples, so the four
  // shown sentences cover different situations instead of repeating
  // one frame ("I regret X" four times).
  function sampleTokens(text, lang) {
    const t = cleanText(text).toLowerCase();
    if (lang === 'zh') {
      const chars = [...t].filter((c) => /[\u3400-\u9FFF]/.test(c));
      const grams = new Set();
      for (let i = 0; i + 1 < chars.length; i++) grams.add(chars[i] + chars[i + 1]);
      return grams;
    }
    return new Set(sentenceWords(t));
  }

  function tokenOverlap(a, b) {
    if (!a.size || !b.size) return 0;
    let shared = 0;
    for (const tok of a) if (b.has(tok)) shared += 1;
    return shared / Math.min(a.size, b.size);
  }

  // Sample sentences load after the result is shown, so the dictionary never waits for them.
  async function loadSamples(model, req) {
    if (!model || model.kind !== 'word') return;
    const lang = model.lang;
    const zh = lang === 'zh';
    const word = model.text;
    try {
      const pool = [];
      const seen = new Set();
      const pushPool = (raw) => {
        const t = cleanText(zh ? toSimplified(raw) : raw);
        if (!t) return;
        const k = t.toLowerCase();
        if (seen.has(k)) return;
        seen.add(k);
        pool.push(t);
      };
      for (const ex of (model.sampleExamples || [])) pushPool(ex);
      const dictExampleCount = pool.length;
      // English inflected lookups ("ran") search/score with the base
      // word ("run") so phrase queries and scoring match real sentences.
      const scoringWord = zh ? word : (cleanText(model.englishHint || '') || word);
      try {
        // Single-word Tatoeba search is flooded by stem variants (for
        // "importance" almost every hit is "important"), leaving only
        // short fragments with the exact word. Phrase queries matched
        // to the word's part of speech ("the importance", "importance
        // of", "to regret") surface the fuller, composition-ready
        // sentences that actually contain the word. All queries run in
        // parallel; the pool filter below still requires the exact word.
        const baseWord = scoringWord;
        const queries = [{ q: word, limit: 200 }];
        if (!zh && /^[A-Za-z][A-Za-z'\-]*$/.test(baseWord)) {
          const posText = String(model.pos || '').toLowerCase();
          if (/verb|^v\b|动/.test(posText)) {
            queries.push({ q: 'to ' + baseWord, limit: 120 });
            queries.push({ q: baseWord + ' that', limit: 120 });
          } else if (/adj|形/.test(posText)) {
            queries.push({ q: 'very ' + baseWord, limit: 120 });
            queries.push({ q: 'the ' + baseWord, limit: 120 });
          } else {
            queries.push({ q: 'the ' + baseWord, limit: 120 });
            queries.push({ q: baseWord + ' of', limit: 120 });
          }
        }
        const lists = await Promise.all(queries.map(async ({ q, limit }) => {
          try {
            const url = 'https://api.tatoeba.org/unstable/sentences?lang=' + (zh ? 'cmn' : 'eng') +
              '&q=' + encodeURIComponent(q) + '&sort=relevance&limit=' + limit;
            const res = await fetchJSON(url, 8000);
            return res && res.data && Array.isArray(res.data.data) ? res.data.data : [];
          } catch (_) { return []; }
        }));
        for (const list of lists) {
          for (const row of list) {
            const raw = cleanText(row && row.text);
            if (!raw) continue;
            const text = zh ? toSimplified(raw) : raw;
            if (zh) {
              if (!text.includes(word) || text.length < 3 || text.length > 90) continue;
            } else {
              if (text.length < 6 || text.length > 240) continue;
            const wordRe = (w) => new RegExp('(^|[^A-Za-z])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:s|es|d|ed|ing|ful)?([^A-Za-z]|$)', 'i');
            if (!wordRe(word).test(text) && !(baseWord !== word && wordRe(baseWord).test(text))) continue;
            }
            pushPool(text);
          }
        }
      } catch (_) { /* Tatoeba is optional: keep dictionary examples. */ }
      if (req !== state.requestId) return;
      let dict = null;
      try { dict = zh ? await loadZhDict() : await loadEnDict(); } catch (_) { dict = null; }
      if (req !== state.requestId) return;
      const entries = pool.map((text, idx) => {
        const base = scoreSampleSentence(text, lang, scoringWord, dict);
        return {
          text, idx,
          score: base === null ? null : base + (idx < dictExampleCount ? 6 : 0),
          tokens: sampleTokens(text, lang),
        };
      });
      const ranked = entries
        .filter((s) => s.score !== null)
        .sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
      // If ranking found fewer than four fuller sentences (small
      // corpora such as "regret"), top up with the remaining complete
      // sentences in relevance order rather than showing fewer examples.
      if (ranked.length < 4) {
        const rankedIdx = new Set(ranked.map((s) => s.idx));
        for (const e of entries) {
          if (ranked.length >= 4) break;
          if (!rankedIdx.has(e.idx) && isCompleteSample(e.text, lang)) ranked.push(e);
        }
      }
      // Greedy diversity pass: skip near-duplicates of an already-picked
      // sentence so the four examples show different angles/situations;
      // a second pass fills any remaining slots in score order.
      const pickedEntries = [];
      for (const maxOverlap of [0.55, 1.01]) {
        for (const e of ranked) {
          if (pickedEntries.length >= 4) break;
          if (pickedEntries.includes(e)) continue;
          if (pickedEntries.some((p) => tokenOverlap(p.tokens, e.tokens) > maxOverlap)) continue;
          pickedEntries.push(e);
        }
        if (pickedEntries.length >= 4) break;
      }
      const picked = pickedEntries.map((s) => s.text);
      const samples = picked.map((text) => ({ text, translation: null }));
      // Examples load without translations (offline dictionaries carry none).
      state.samples = { model, samples, lang, word, zh };
      renderSamplesBody(samples, lang, word);
      // Remember the first shown example on the saved entry (if this
      // word is saved) so Print/Download exports can include it.
      if (samples.length) updateSavedEntry(word, { example: cleanText(samples[0].text).slice(0, 300) });
    } catch (_) {
      if (req === state.requestId) renderSamplesBody(null, lang, word);
    }
  }

  function sentenceMeaningHtml(m) {
    if (m.translation) {
      return `<p class="meaning-text ${m.lang === 'zh' ? '' : 'zh'}" lang="${m.lang === 'zh' ? 'en' : 'zh-Hans'}">${esc(m.translation)}</p>`;
    }
    return '<p class="empty">Full sentence translation is not in the offline dictionaries (ECDICT / CC-CEDICT cover words, not sentences). Tap a word below to see its meaning.</p>';
  }

  // The visual usage map holds all the learning content, so no definition is shown twice.
  function renderMapCard(m) {
    const nodes = [];
    const isSentence = m.kind === 'sentence';
    const zh = m.lang === 'zh';

    if (isSentence) {
      nodes.push({
        tone: 'teal',
        label: 'What it means',
        html: `<div id="sentenceMeaning">${sentenceMeaningHtml(m)}</div>`,
      });
      if (m.chips && m.chips.length) {
        nodes.push({
          tone: 'gold',
          label: 'Look up a word from this sentence',
          html: `<p class="chips-hint">Tap a word to see its definition, voice, and usage map.</p>
            <div class="word-chips">${m.chips.map((c) => `<button type="button" class="word-chip" data-lookup="${esc(c.text)}" lang="${c.lang === 'zh' ? 'zh-Hans' : 'en'}">${esc(c.text)}</button>`).join('')}</div>`,
        });
      }
    } else {
      if (m.plainMain) {
        const extra = m.plainExtra ? `<div class="plain-extra">
            <span class="extra-label">${esc(m.plainExtraLabel)}</span>
            <p lang="${zh ? 'en' : 'zh-Hans'}">${esc(m.plainExtra)}</p>
          </div>` : '';
        nodes.push({
          tone: 'teal',
          label: esc(m.plainTitle || 'In simple words'),
          html: `<p class="plain-main ${zh ? 'zh' : ''}" lang="${zh ? 'en' : 'zh-Hans'}">${esc(m.plainMain)}</p>
            ${extra}${m.plainNote ? `
            <p class="fine">${esc(m.plainNote)}</p>` : ''}`,
        });
      }

      const sensesHtml = m.senses.map((s) => `
        <div class="sense">
          ${s.label || s.pos ? `<span class="pos-tag">${esc(s.label || posLabel(s.pos))}</span>` : ''}
          <ol class="defs">
            ${s.defs.map((d) => `<li><p class="def">${esc(d.def)}</p>${d.example ? `<p class="def-ex">${m.lang === 'en' ? `“${esc(d.example)}”` : esc(d.example)}</p>` : ''}</li>`).join('')}
          </ol>
        </div>`).join('');
      const synHtml = m.synonyms && m.synonyms.length
        ? `<div class="syn-row"><span>Similar words</span>${m.synonyms.map((s) => `<button type="button" class="syn-chip" data-lookup="${esc(s)}">${esc(s)}</button>`).join('')}</div>`
        : '';
      const enExtra = zh ? '' : `<p class="fine">British entry: <a href="${esc(oxfordLearnerUrl(m.englishHint || m.text))}" target="_blank" rel="noopener">Read the full entry at Oxford Learner's</a> (free, authoritative British learner dictionary).</p>`
        + (/^Community/.test(m.source || '') ? '' : `<div class="online-more">
            <button type="button" class="ghost-btn" data-online-dict="more">${SEARCH_SVG} More senses online — British / Singapore</button>
            <p class="fine">Tap to fetch Wiktionary senses (community dictionary, via freedictionaryapi.com). British and Singapore senses are shown first.</p>
            <div id="onlineMoreBody" class="online-more-body"></div>
          </div>`);
      nodes.push({
        tone: 'coral',
        label: 'Dictionary definition',
        html: `<p class="dict-source"><span class="source-pill">${esc(m.source)}</span></p>
          ${sensesHtml || '<p class="empty">No definition text was returned.</p>'}
          ${synHtml}${enExtra}`,
      });

      nodes.push({
        tone: 'gold',
        label: 'How it is used',
        html: '<div class="samples-body" id="samplesBody"><p class="samples-loading">Finding sample sentences…</p></div>',
      });
    }

    return `<article class="card map-card">
      <header class="card-head">
        <h3 class="card-kicker">${MAP_SVG} Visual usage map</h3>
        <span class="source-pill">Step by step</span>
      </header>
      <ol class="map">
        ${nodes.map((n, i) => `<li class="map-node tone-${n.tone}">
          <span class="map-num" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
          <div class="map-box">
            <span class="map-label">${n.label}</span>
            ${n.html}
          </div>
        </li>`).join('')}
      </ol>
    </article>`;
  }

  function render(m, moveFocus) {
    statusEl.hidden = true;
    statusEl.innerHTML = '';
    stopSpeaking();

    if (howStepsEl) howStepsEl.hidden = true;
    const hero = renderHero(m);
    const map = renderMapCard(m);

    const foot = `<div class="result-foot">
        <button type="button" class="ghost-btn" data-action="new-search">${UP_SVG} Look up another word</button>
      </div>`;
    const pinyinBanner = (m.pinyinCandidates && m.pinyinCandidates.length)
      ? `<div class="pinyin-banner" role="status"><span class="pinyin-label">Pinyin “${esc(m.pinyinFor || '')}” →</span>${m.pinyinCandidates.map((w) => `<button type="button" class="pinyin-chip" data-pinyin="${esc(w)}" lang="zh-Hans">${esc(w)}</button>`).join('')}</div>`
      : '';
    resultEl.innerHTML = `${pinyinBanner}<div class="result-grid">${hero}${map}</div>${foot}`;
    resultEl.removeAttribute('aria-busy');
    resultEl.hidden = false;
    if (moveFocus) {
      const heading = resultEl.querySelector('.word');
      if (heading) {
        heading.setAttribute('tabindex', '-1');
        try { heading.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
      }
    }
    if (!reducedMotion) resultEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const SKELETON = `<div class="result-grid sk-grid" aria-hidden="true">
      <article class="card sk-card sk-hero">
        <div class="sk sk-pill"></div>
        <div class="sk sk-title"></div>
        <div class="sk sk-line sk-w30"></div>
      </article>
      <article class="card sk-card sk-map">
        <div class="sk sk-pill"></div>
        <div class="sk-row"><span class="sk sk-round"></span><span class="sk sk-line"></span></div>
        <div class="sk-row"><span class="sk sk-round"></span><span class="sk sk-line sk-w80"></span></div>
        <div class="sk-row"><span class="sk sk-round"></span><span class="sk sk-line sk-w70"></span></div>
        <div class="sk-row"><span class="sk sk-round"></span><span class="sk sk-line"></span></div>
      </article>
    </div>
    <p class="sr-only" role="status">Looking up __TERM__…</p>`;

  function setLoading(text) {
    statusEl.hidden = true;
    statusEl.innerHTML = '';
    resultEl.setAttribute('aria-busy', 'true');
    resultEl.hidden = false;
    resultEl.innerHTML = SKELETON.replace('__TERM__', () => esc(text));
  }

  function showError(err, ctx) {
    resultEl.hidden = true;
    resultEl.innerHTML = '';
    resultEl.removeAttribute('aria-busy');
    statusEl.hidden = false;
    const missing = !!(err && err.code === 'notfound');
    const canOnlineEn = missing && !!(ctx && ctx.lang === 'en' && ctx.text);
    const title = missing ? 'We could not find that word' : 'Something went wrong';
    const text = missing
      ? 'This word is not in the offline dictionaries (ECDICT / CC-CEDICT). Check the spelling, or try the base form of the word.'
      : esc((err && err.message) || 'Please try again.');
    const onlineHtml = canOnlineEn
      ? `<button type="button" class="ghost-btn online-check-btn" data-online-dict="missing">${SEARCH_SVG} Check the online community dictionary</button>
         <p class="fine">Tap to fetch Wiktionary data (community-edited) via freedictionaryapi.com, with British/Singapore senses first. Or <a href="${esc(oxfordLearnerUrl(ctx.text))}" target="_blank" rel="noopener">read the British entry at Oxford Learner's</a>.</p>`
      : '';
    const sugg = (ctx && ctx.suggestions) || [];
    const suggHtml = missing && sugg.length
      ? `<p class="status-text">Did you mean:</p><div class="word-chips notfound-chips">${sugg.map((s) => `<button type="button" class="word-chip" data-lookup="${esc(s.text)}" data-lookup-lang="${esc(s.lang)}" lang="${s.lang === 'zh' ? 'zh-Hans' : 'en'}">${esc(s.text)}</button>`).join('')}</div>`
      : '';
    const shownText = missing && ctx && ctx.text
      ? `We could not find “${esc(ctx.text)}” in the offline dictionaries (ECDICT / CC-CEDICT). Check the spelling, or try the base form of the word.`
      : text;
    statusEl.innerHTML = `<div class="status-card error" role="alert">
      <span class="status-icon" aria-hidden="true">${missing ? '?' : '!'}</span>
      <div>
        <p class="status-title">${title}</p>
        <p class="status-text">${shownText}</p>
        ${suggHtml}
        ${onlineHtml}
      </div>
    </div>`;
  }

  /* ============================================================
     Online community dictionary (English only, tap-only)
     freedictionaryapi.com wraps Wiktionary (CC BY-SA). It is NOT a
     learner dictionary: senses are ranked so Singapore/Singlish and
     British senses come first, the RP pronunciation is preferred,
     and every English result links to the authoritative Oxford
     Learner's entry. Chinese lookup stays offline-only (CC-CEDICT).
     ============================================================ */
  const ONLINE_DICT_TIMEOUT_MS = 5000;

  function oxfordLearnerUrl(word) {
    const slug = cleanText(word).toLowerCase().replace(/\s+/g, '-');
    return 'https://www.oxfordlearnersdictionaries.com/definition/english/' + encodeURIComponent(slug);
  }

  const SG_TAG_SET = new Set(['singapore', 'singaporean', 'singlish']);
  const GB_TAG_SET = new Set(['uk', 'britain', 'british', 'united kingdom', 'great britain']);

  function onlineSenseScore(tags) {
    const t = (tags || []).map((x) => String(x).toLowerCase().trim());
    if (t.some((x) => SG_TAG_SET.has(x))) return 100;
    if (t.some((x) => GB_TAG_SET.has(x))) return 40;
    return 0;
  }

  function onlineSenseBadge(tags) {
    const t = (tags || []).map((x) => String(x).toLowerCase().trim());
    if (t.some((x) => SG_TAG_SET.has(x))) return t.includes('singlish') ? 'Singlish' : 'Singapore';
    if (t.some((x) => GB_TAG_SET.has(x))) return 'British';
    return '';
  }

  function pickRpPronunciation(pronunciations) {
    const list = (pronunciations || []).filter((p) => p && p.text);
    if (!list.length) return '';
    const rp = list.find((p) => (p.tags || []).some((t) => /received pronunciation/i.test(String(t))));
    return cleanText((rp || list[0]).text);
  }

  function zhTranslationOf(sense) {
    const trs = (sense && sense.translations) || [];
    const hit = trs.find((t) => t && t.language && (t.language.code === 'zh' || /^chinese/i.test(t.language.name || '')));
    return hit ? cleanText(hit.word) : '';
  }

  // Flatten entries into senses ranked: Singapore/Singlish, then British, then rest (stable).
  function rankOnlineSenses(entries) {
    const flat = [];
    let order = 0;
    for (const e of entries || []) {
      for (const s of e.senses || []) {
        const def = cleanText(s.definition);
        if (!def) continue;
        const example = cleanText((s.examples && s.examples[0]) || (s.quotes && s.quotes[0] && s.quotes[0].text) || '');
        flat.push({ pos: e.partOfSpeech || '', def, tags: s.tags || [], example, zh: zhTranslationOf(s), score: onlineSenseScore(s.tags), order: order++ });
      }
    }
    flat.sort((a, b) => (b.score - a.score) || (a.order - b.order));
    return flat;
  }

  async function fetchOnlineEntries(word) {
    const url = 'https://freedictionaryapi.com/api/v1/entries/en/' + encodeURIComponent(cleanText(word));
    const res = await fetchJSON(url, ONLINE_DICT_TIMEOUT_MS);
    if (!res || res.notFound || !res.data) return null;
    const entries = Array.isArray(res.data.entries) ? res.data.entries : [];
    return entries.length ? { word: cleanText(res.data.word) || cleanText(word), entries } : null;
  }

  function buildOnlineEnglishModel(term, payload) {
    const flat = rankOnlineSenses(payload.entries);
    if (!flat.length) return null;
    const word = payload.word || cleanText(term);
    const byPos = new Map();
    for (const s of flat) {
      const key = s.pos || '';
      if (!byPos.has(key)) byPos.set(key, { pos: key, defs: [] });
      const g = byPos.get(key);
      if (g.defs.length >= 3) continue;
      g.defs.push({ def: s.def, example: s.example || null });
    }
    const senses = Array.from(byPos.values()).slice(0, 4);
    const best = flat[0];
    const zhHit = flat.find((s) => s.zh);
    const synonyms = [];
    for (const e of payload.entries) {
      for (const s of e.synonyms || []) synonyms.push(s);
      for (const s of e.senses || []) for (const x of s.synonyms || []) synonyms.push(x);
    }
    const sampleExamples = [];
    for (const s of flat) if (s.example && !sampleExamples.includes(s.example)) sampleExamples.push(s.example);
    let phonetic = '';
    for (const e of payload.entries) { phonetic = pickRpPronunciation(e.pronunciations); if (phonetic) break; }
    return {
      kind: 'word', lang: 'en', text: word, phonetic, pos: best.pos || '',
      senses, example: best.example || null,
      sampleExamples: sampleExamples.slice(0, 4), synonyms: unique(synonyms).slice(0, 6),
      plainTitle: 'In simple words', plainMain: plainEnglishFor(best.def),
      plainExtraLabel: zhHit ? '中文' : '', plainExtra: zhHit ? zhHit.zh : null,
      plainNote: 'Community dictionary (Wiktionary) via freedictionaryapi.com, with British/Singapore senses first. Community-edited — for an authoritative British learner entry, open the Oxford Learner’s link below.',
      primaryDef: best.def, source: 'Community dictionary · Wiktionary (online, tap-to-load)',
      note: '', chips: [], englishHint: word,
    };
  }

  function onlineSensesHtml(flat) {
    if (!flat || !flat.length) return '<p class="empty">No senses found online.</p>';
    return '<ol class="defs online-defs">' + flat.slice(0, 8).map((s) => {
      const badge = onlineSenseBadge(s.tags);
      const pos = s.pos ? `<span class="pos-tag">${esc(posLabel(s.pos))}</span>` : '';
      const badgeHtml = badge ? `<span class="online-badge">${esc(badge)}</span>` : '';
      const ex = s.example ? `<p class="def-ex">“${esc(s.example)}”</p>` : '';
      const zhTxt = s.zh ? `<p class="def-zh" lang="zh-Hans">${esc(s.zh)}</p>` : '';
      return `<li>${pos}${badgeHtml}<p class="def">${esc(s.def)}</p>${ex}${zhTxt}</li>`;
    }).join('') + '</ol>';
  }

  async function runOnlineBritish(btn) {
    const kind = btn && btn.dataset ? btn.dataset.onlineDict : '';
    const word = cleanText(state.onlineTerm || '');
    if (!word) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Checking online…'; }
    let payload = null;
    try { payload = await fetchOnlineEntries(word); } catch (_) { payload = null; }
    if (kind === 'more') {
      const body = $('#onlineMoreBody');
      if (body) {
        body.innerHTML = payload
          ? onlineSensesHtml(rankOnlineSenses(payload.entries)) + '<p class="fine">Community dictionary (Wiktionary), loaded on tap. British/Singapore senses are shown first; wording and order are community-edited.</p>'
          : '<p class="empty">The online community dictionary did not answer. Check your connection and try again.</p>';
      }
      return;
    }
    const model = payload ? buildOnlineEnglishModel(word, payload) : null;
    if (!model) {
      showError(new Error('The online community dictionary did not find this word either. Check the spelling or your connection.'));
      return;
    }
    const req = ++state.requestId;
    state.current = model;
    state.samples = null;
    render(model, false);
    syncUrl(word);
    saveToSaved(model);
    loadSamples(model, req);
  }

  /* ============================================================
     URL state
     ============================================================ */
  function syncUrl(text) {
    try {
      const url = new URL(window.location.href);
      if (text) url.searchParams.set('q', text); else url.searchParams.delete('q');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch (_) { /* ignore */ }
  }

  /* ============================================================
     Saved words (kept in this browser for review)
     ============================================================ */
  const SAVED_KEY = 'wordlens.saved.v1';
  const SAVED_MAX = 500;
  let savedQuery = '';
  let clearArmedTimer = null;

  function firstGlossSegment(text) {
    const t = stripTrail(cleanText(text));
    if (!t) return '';
    const part = t.split(/[;；]/).map(cleanText).filter(Boolean)[0] || t;
    return part.length > 60 ? part.slice(0, 60).trim() : part;
  }

  // Older saved entries (before the quiz fields) kept only `meaning`
  // ("It means …." / "This sentence means: …"). Derive a quiz answer from it.
  function legacyAnswer(entry) {
    let m = cleanText((entry && entry.meaning) || '');
    m = m.replace(/^It means\s+/i, '').replace(/^This sentence means:\s*/, '');
    m = m.replace(/^[「“"']+/, '').replace(/[」”"']+$/, '');
    return stripTrail(m).slice(0, 120);
  }

  function loadSaved() {
    try {
      const raw = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((x) => x && typeof x.term === 'string' && x.term.trim())
        .map((x) => {
          // Self-healing migration: a saved entry's language follows
          // its term's script, not whatever mode saved it. Entries
          // mis-saved by older routing (e.g. English "importance"
          // stored as a Chinese sentence) move to the right language
          // — and a single Latin word back to a word — on load.
          const termText = cleanText(x.term);
          const scriptLang = CJK_RE.test(termText) ? 'zh' : 'en';
          const singleLatinWord = scriptLang === 'en' && /^[A-Za-z][A-Za-z'\-]*$/.test(termText);
          const e = {
            term: termText,
            lang: scriptLang,
            kind: (x.kind === 'sentence' && !singleLatinWord) ? 'sentence' : 'word',
            pos: typeof x.pos === 'string' ? x.pos : '',
            meaning: typeof x.meaning === 'string' ? cleanText(x.meaning) : '',
            at: Number(x.at) || 0,
            answer: typeof x.answer === 'string' ? cleanText(x.answer).slice(0, 180) : '',
            answerLang: (x.answerLang === 'zh' || x.answerLang === 'en') ? x.answerLang : '',
            detail: typeof x.detail === 'string' ? cleanText(x.detail).slice(0, 180) : '',
            phon: typeof x.phon === 'string' ? cleanText(x.phon).slice(0, 120) : '',
            example: typeof x.example === 'string' ? cleanText(x.example).slice(0, 300) : '',
            quizWord: typeof x.quizWord === 'string' ? cleanText(x.quizWord).slice(0, 80) : '',
            qBox: Math.max(0, Math.min(5, Math.floor(Number(x.qBox) || 0))),
            qDue: Number(x.qDue) || 0,
            qReps: Math.max(0, Math.floor(Number(x.qReps) || 0)),
            qHits: Math.max(0, Math.floor(Number(x.qHits) || 0)),
            qMiss: Math.max(0, Math.floor(Number(x.qMiss) || 0)),
          };
          if (!e.answer) {
            e.answer = legacyAnswer(e);
            e.answerLang = e.answer ? (e.lang === 'zh' ? 'en' : 'en') : '';
            if (e.kind === 'sentence' && e.answer) e.answerLang = e.lang === 'zh' ? 'en' : 'zh';
          }
          return e;
        });
    } catch (_) { return []; }
  }

  function storeSaved(list) {
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(list)); } catch (_) { /* ignore quota errors */ }
  }

  // Quiz answer for a fresh lookup, in the direction opposite the prompt:
  // EN word -> Chinese meaning (ECDICT t), ZH word -> English gloss (CC-CEDICT).
  function quizAnswerForModel(model, meaning) {
    let answer = '';
    let answerLang = '';
    let detail = '';
    if (model.kind === 'sentence') {
      if (model.translation) {
        answer = cleanText(model.translation).slice(0, 180);
        answerLang = model.lang === 'zh' ? 'en' : 'zh';
      }
    } else if (model.lang === 'zh') {
      answer = firstGlossSegment(model.primaryDef || meaning);
      answerLang = answer ? 'en' : '';
      detail = cleanText(model.phonetic || '').slice(0, 120);
    } else {
      const zhAns = firstGlossSegment(model.plainExtra || '');
      if (zhAns) { answer = zhAns; answerLang = 'zh'; }
      else { answer = firstGlossSegment(model.primaryDef || meaning); answerLang = answer ? 'en' : ''; }
      detail = cleanText(model.primaryDef || '').slice(0, 180);
    }
    return { answer, answerLang, detail };
  }

  function saveToSaved(model) {
    if (!model || !model.text) return;
    const term = cleanText(model.text);
    if (!term) return;
    const meaning = cleanText(model.kind === 'sentence'
      ? (model.translation || model.plainMain || '')
      : (model.plainMain || model.primaryDef || '')).slice(0, 180);
    const qa = quizAnswerForModel(model, meaning);
    const entry = {
      term,
      lang: model.lang === 'zh' ? 'zh' : 'en',
      kind: model.kind === 'sentence' ? 'sentence' : 'word',
      pos: model.kind === 'sentence' ? '' : (model.pos || ''),
      meaning,
      at: Date.now(),
      answer: qa.answer,
      answerLang: qa.answerLang,
      detail: qa.detail,
      phon: cleanText(model.phonetic || '').slice(0, 120),
      example: cleanText(model.example || '').slice(0, 300),
      quizWord: '',
      qBox: 0, qDue: 0, qReps: 0, qHits: 0, qMiss: 0,
    };
    const key = term.toLowerCase();
    const all = loadSaved();
    const existing = all.find((x) => x.term.toLowerCase() === key);
    if (existing) {
      // Re-looking-up a word refreshes its meaning but keeps quiz progress.
      entry.qBox = existing.qBox; entry.qDue = existing.qDue;
      entry.qReps = existing.qReps; entry.qHits = existing.qHits; entry.qMiss = existing.qMiss;
      if (!entry.answer && existing.answer) {
        entry.answer = existing.answer; entry.answerLang = existing.answerLang;
        entry.detail = existing.detail || entry.detail; entry.quizWord = existing.quizWord || '';
      }
      if (!entry.phon && existing.phon) entry.phon = existing.phon;
      if (!entry.example && existing.example) entry.example = existing.example;
    }
    const list = all.filter((x) => x.term.toLowerCase() !== key);
    list.unshift(entry);
    storeSaved(list.slice(0, SAVED_MAX));
    renderSaved();
  }

  function updateSavedEntry(term, patch) {
    const key = cleanText(term).toLowerCase();
    if (!key || !patch) return;
    const list = loadSaved();
    const i = list.findIndex((x) => x.term.toLowerCase() === key);
    if (i < 0) return;
    Object.assign(list[i], patch);
    storeSaved(list.slice(0, SAVED_MAX));
    renderSaved();
  }

  // Sentences have no offline translation, so a saved sentence becomes
  // quizzable via its first word that exists in the offline dictionary:
  // the quiz asks what that word (quizWord) means in the sentence.
  async function enrichSentenceQuiz(model) {
    if (!model || model.kind !== 'sentence' || !Array.isArray(model.chips) || !model.chips.length) return;
    for (const chip of model.chips.slice(0, 6)) {
      try {
        if (chip.lang === 'zh') {
          const readings = await lookupChineseOffline(chip.text);
          if (!readings) continue;
          const wm = extractChineseWordOffline(chip.text, readings);
          const ans = wm ? firstGlossSegment(wm.primaryDef) : '';
          if (!ans) continue;
          updateSavedEntry(model.text, {
            answer: ans, answerLang: 'en',
            detail: cleanText(wm.phonetic || '').slice(0, 120),
            quizWord: cleanText(wm.text || chip.text),
          });
          return;
        }
        const hit = await lookupEnglishOffline(chip.text);
        if (!hit) continue;
        const wm = extractEnglishWordOffline(hit.key, hit.entry, hit.base);
        const zhAns = firstGlossSegment(wm.plainExtra || '');
        updateSavedEntry(model.text, {
          answer: zhAns || firstGlossSegment(wm.primaryDef),
          answerLang: zhAns ? 'zh' : 'en',
          detail: cleanText(wm.primaryDef || '').slice(0, 180),
          quizWord: cleanText(hit.base || hit.key),
        });
        return;
      } catch (_) { /* try the next chip */ }
    }
  }

  function removeSaved(term) {
    const key = cleanText(term).toLowerCase();
    storeSaved(loadSaved().filter((x) => x.term.toLowerCase() !== key));
    renderSaved();
  }

  function clearSaved() {
    storeSaved([]);
    renderSaved();
  }

  // One task per screen: Search (lookup + result), Saved (reference list),
  // Play (Review game). The bottom tab bar switches views; only one shows.
  function showView(view) {
    state.view = (view === 'saved' || view === 'quiz') ? view : 'search';
    const sv = $('#searchView');
    if (sv) sv.hidden = state.view !== 'search';
    if (quizSection) quizSection.hidden = state.view !== 'quiz';
    if (savedSection) savedSection.hidden = state.view !== 'saved';
    $$('[data-nav]').forEach((b) => {
      const on = b.dataset.nav === state.view;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (state.view === 'search' && howStepsEl && !state.current) howStepsEl.hidden = false;
  }

  function renderSaved() {
    const list = loadSaved();
    const has = list.length > 0;
    if (savedSection) savedSection.hidden = state.view !== 'saved';
    if (savedJump) savedJump.hidden = false;
    if (savedClear) savedClear.hidden = !has;
    if (savedCount) savedCount.textContent = String(list.length);
    if (savedSearchRow) savedSearchRow.hidden = !has;
    if (exportOpenBtn) exportOpenBtn.hidden = !has;
    if (!savedList) return;
    if (!has) {
      if (savedCountNote) savedCountNote.hidden = true;
      savedList.innerHTML = '<li class="saved-item saved-empty">No saved words yet. Look up a word and it will be saved here for later — then tap Play to quiz yourself.</li>';
      return;
    }
    // The Eng/中文 toggle filters this list to that language only;
    // the search box then narrows it by word or meaning.
    const langName = state.langPref === 'zh' ? '中文' : 'English';
    const q = savedQuery.trim().toLowerCase();
    let visible = list.filter((x) => x.lang === state.langPref);
    if (q) {
      visible = visible.filter((x) => [x.term, x.meaning, x.answer, x.phon].join(' ').toLowerCase().includes(q));
    }
    if (savedCountNote) {
      if (visible.length < list.length) {
        savedCountNote.textContent = q
          ? `${visible.length} of ${list.length} saved words match your search.`
          : `${visible.length} ${langName} word${visible.length === 1 ? '' : 's'} saved.`;
        savedCountNote.hidden = false;
      } else {
        savedCountNote.hidden = true;
      }
    }
    if (!visible.length) {
      savedList.innerHTML = q
        ? `<li class="saved-item saved-empty">No saved ${langName} words match “${esc(savedQuery.trim())}”. Try a different spelling, or clear the search.</li>`
        : `<li class="saved-item saved-empty">No saved ${langName} words yet. Switch to look up a ${langName} word and it will be saved here.</li>`;
      return;
    }
    savedList.innerHTML = visible.map((x) => {
      const langName = x.lang === 'zh' ? '中文' : 'English';
      let meta = x.kind === 'sentence' ? 'Sentence' : (x.pos ? posLabel(x.pos) : 'Word');
      if (x.qReps > 0) meta += x.qBox >= 4 ? ' · Mastered' : (x.qDue && x.qDue <= Date.now() ? ' · Review due' : ' · In review');
      return `<li class="saved-item">
        <button type="button" class="saved-open" data-lookup="${esc(x.term)}">
          <span class="saved-top">
            <span class="saved-term${x.lang === 'zh' ? ' zh' : ''}" lang="${x.lang === 'zh' ? 'zh-Hans' : 'en'}">${esc(x.term)}</span>
            <span class="badge badge-${x.lang}">${langName}</span>
            <span class="badge badge-kind">${esc(meta)}</span>
          </span>
          ${x.meaning ? `<span class="saved-meaning">${esc(x.meaning)}</span>` : ''}
        </button>
        <button type="button" class="saved-remove" data-remove-saved="${esc(x.term)}" aria-label="Remove ${esc(x.term)} from saved words">${TRASH_SVG}</button>
      </li>`;
    }).join('');
  }

  /* ============================================================
     Export saved words: pick a language scope and individual words,
     then download a Word document or print / save as PDF. The sheet
     respects the Saved tab's current search filter.
     ============================================================ */
  let exportScope = 'en';
  let exportPool = [];
  const exportSelected = new Set();
  const exportKeyOf = (x) => x.lang + ':' + x.term;

  function exportPoolFor(scope) {
    let pool = loadSaved().filter((x) => scope === 'both' || x.lang === scope);
    const q = savedQuery.trim().toLowerCase();
    if (q) pool = pool.filter((x) => [x.term, x.meaning, x.answer, x.phon].join(' ').toLowerCase().includes(q));
    return pool;
  }

  function exportOptions() {
    const meaningEl = $('#exportOptMeaning');
    const phonEl = $('#exportOptPhon');
    const posEl = $('#exportOptPos');
    const exampleEl = $('#exportOptExample');
    const layoutEl = document.querySelector('input[name="exportLayout"]:checked');
    return {
      meaning: !meaningEl || meaningEl.checked,
      phon: !phonEl || phonEl.checked,
      pos: !!(posEl && posEl.checked),
      example: !exampleEl || exampleEl.checked,
      columns: !!layoutEl && layoutEl.value === 'columns',
    };
  }

  function exportDateStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function buildExportInner(entries, opts) {
    const groups = { en: [], zh: [] };
    for (const x of entries) groups[x.lang === 'zh' ? 'zh' : 'en'].push(x);
    const scopeLabel = exportScope === 'both' ? 'English & 中文' : (exportScope === 'zh' ? '中文' : 'English');
    let html = `<h1>WordLens saved words — ${esc(scopeLabel)}</h1>`
      + `<p class="print-meta">${entries.length} word${entries.length === 1 ? '' : 's'} · ${exportDateStamp()}</p>`;
    for (const lang of ['en', 'zh']) {
      const rows = groups[lang];
      if (!rows.length) continue;
      html += `<h2>${lang === 'zh' ? '中文' : 'English'} (${rows.length})</h2>`;
      const showSecondCol = opts.meaning || opts.example;
      if (opts.columns) {
        html += '<table><thead><tr><th>Word</th>' + (showSecondCol ? '<th>Meaning</th>' : '') + '</tr></thead><tbody>';
        for (const x of rows) {
          html += `<tr><td><span class="print-term" lang="${lang === 'zh' ? 'zh-Hans' : 'en'}">${esc(x.term)}</span>`
            + (opts.phon && x.phon ? `<span class="print-phon">${esc(x.phon)}</span>` : '')
            + (opts.pos && x.pos ? `<span class="print-pos">${esc(posLabel(x.pos))}</span>` : '')
            + '</td>';
          if (showSecondCol) {
            html += '<td>'
              + (opts.meaning && x.meaning ? `${esc(x.meaning)}` : '')
              + (opts.example && x.example ? `<span class="print-example">“${esc(x.example)}”</span>` : '')
              + '</td>';
          }
          html += '</tr>';
        }
        html += '</tbody></table>';
      } else {
        for (const x of rows) {
          html += `<div class="print-row"><span class="print-term" lang="${lang === 'zh' ? 'zh-Hans' : 'en'}">${esc(x.term)}</span>`
            + (opts.phon && x.phon ? `<span class="print-phon">${esc(x.phon)}</span>` : '')
            + (opts.pos && x.pos ? `<span class="print-pos">${esc(posLabel(x.pos))}</span>` : '')
            + (opts.meaning && x.meaning ? `<span class="print-meaning">${esc(x.meaning)}</span>` : '')
            + (opts.example && x.example ? `<span class="print-example">“${esc(x.example)}”</span>` : '')
            + '</div>';
        }
      }
    }
    return html;
  }

  function buildWordDocument(inner) {
    return '<!doctype html><html><head><meta charset="utf-8"><style>'
      + 'body{font-family:"PingFang SC","Microsoft YaHei","Noto Sans SC",Calibri,Arial,sans-serif;color:#1B1233;margin:24px}'
      + 'h1{font-size:22px;margin:0 0 4px}.print-meta{color:#666;font-size:12px;margin:0 0 18px}'
      + 'h2{font-size:16px;margin:20px 0 8px;border-bottom:2px solid #1B1233;padding-bottom:4px}'
      + 'table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #ccc;padding:7px 9px;text-align:left;vertical-align:top}th{background:#f2eefc}'
      + '.print-row{padding:8px 0;border-bottom:1px solid #e3ddf2}.print-term{font-weight:700;font-size:15px}'
      + '.print-phon{color:#777;font-size:12px;margin-left:8px}.print-pos{color:#999;font-size:11px;text-transform:uppercase;margin-left:6px}'
      + '.print-meaning{display:block;margin-top:2px}.print-example{display:block;margin-top:3px;color:#555;font-style:italic}'
      + `</style></head><body>${inner}</body></html>`;
  }

  function selectedExportEntries() {
    return exportPool.filter((x) => exportSelected.has(exportKeyOf(x)));
  }

  function syncExportActions() {
    const n = selectedExportEntries().length;
    const wordBtn = $('#exportWordBtn');
    const printBtn = $('#exportPrintBtn');
    const hint = $('#exportHint');
    if (wordBtn) wordBtn.disabled = n === 0;
    if (printBtn) printBtn.disabled = n === 0;
    if (hint) hint.hidden = n > 0;
  }

  function refreshExportList(resetSelection) {
    exportPool = exportPoolFor(exportScope);
    if (resetSelection) {
      exportSelected.clear();
      for (const x of exportPool) exportSelected.add(exportKeyOf(x));
    } else {
      const keys = new Set(exportPool.map(exportKeyOf));
      for (const k of [...exportSelected]) if (!keys.has(k)) exportSelected.delete(k);
    }
    const listEl = $('#exportList');
    const noteEl = $('#exportNote');
    if (noteEl) {
      const q = savedQuery.trim();
      noteEl.textContent = q
        ? `Showing your current Saved search “${q}” — ${exportPool.length} word${exportPool.length === 1 ? '' : 's'} in scope.`
        : `${exportPool.length} saved word${exportPool.length === 1 ? '' : 's'} in scope — tap to include or exclude each one.`;
    }
    if (listEl) {
      if (!exportPool.length) {
        listEl.innerHTML = '<p class="fine">No saved words match this scope and search.</p>';
      } else {
        let html = '';
        for (const lang of ['en', 'zh']) {
          const rows = exportPool.filter((x) => x.lang === lang);
          if (!rows.length) continue;
          html += `<div class="export-group"><div class="export-group-head"><strong>${lang === 'zh' ? '中文' : 'English'} (${rows.length})</strong>`
            + `<span class="export-group-actions"><button type="button" class="export-mini-btn" data-export-group-all="${lang}">Select all</button>`
            + `<button type="button" class="export-mini-btn" data-export-group-none="${lang}">None</button></span></div>`;
          for (const x of rows) {
            const key = exportKeyOf(x);
            html += `<label class="export-row"><input type="checkbox" data-export-key="${esc(key)}"${exportSelected.has(key) ? ' checked' : ''}>`
              + `<span><span class="export-term${lang === 'zh' ? ' zh' : ''}" lang="${lang === 'zh' ? 'zh-Hans' : 'en'}">${esc(x.term)}</span>`
              + (x.meaning ? `<span class="export-preview">${esc(x.meaning)}</span>` : '')
              + '</span></label>';
          }
          html += '</div>';
        }
        listEl.innerHTML = html;
      }
    }
    syncExportActions();
  }

  function syncExportScopeBtns() {
    $$('.export-scope-btn').forEach((b) => {
      const on = b.dataset.exportScope === exportScope;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  function openExport() {
    exportScope = state.langPref === 'zh' ? 'zh' : 'en';
    syncExportScopeBtns();
    refreshExportList(true);
    const dlg = exportDialogEl;
    if (!dlg) return;
    if (typeof dlg.showModal === 'function') { try { dlg.showModal(); return; } catch (_) { /* fall through */ } }
    dlg.setAttribute('open', '');
  }

  function closeExport() {
    const dlg = exportDialogEl;
    if (!dlg) return;
    if (typeof dlg.close === 'function') dlg.close();
    else dlg.removeAttribute('open');
  }

  function downloadExportWord() {
    const entries = selectedExportEntries();
    if (!entries.length) return;
    const doc = buildWordDocument(buildExportInner(entries, exportOptions()));
    const blob = new Blob(['\ufeff' + doc], { type: 'application/msword' });
    const scopeName = exportScope === 'both' ? 'both' : (exportScope === 'zh' ? 'chinese' : 'english');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wordlens-saved-${scopeName}-${exportDateStamp()}.doc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function printExport() {
    const entries = selectedExportEntries();
    if (!entries.length) return;
    const area = $('#printArea');
    if (area) area.innerHTML = buildExportInner(entries, exportOptions());
    window.print();
  }

  /* ============================================================
     Review game (gamified recall of saved words)
     Modes: multiple choice, flashcards, timed matching.
     Scheduling: simple spaced repetition (Leitner boxes).
     Rewards: XP, levels, daily streak — kept in localStorage.
     ============================================================ */
  const QUIZ_KEY = 'wordlens.quiz.v1';
  const SRS_INTERVALS_MS = [0, 86400000, 3 * 86400000, 7 * 86400000, 14 * 86400000, 30 * 86400000];
  const XP_LEVELS = [0, 100, 250, 500, 900, 1400, 2100, 3000, 4200, 5800];
  function storedScrabbleDifficulty() {
    try {
      const v = localStorage.getItem('wordlens.scrabbleDifficulty.v1');
      return (v === 'easy' || v === 'expert') ? v : 'hard';
    } catch (_) { return 'hard'; }
  }
  function boardDiffHint(diff) {
    if (diff === 'easy') return 'Easy: the computer plays short, low-scoring words and sometimes misses its turn.';
    if (diff === 'expert') return 'Expert: the computer hunts premium squares and long words, and always plays its strongest move.';
    return 'Hard: the computer plays its best-scoring move each turn.';
  }

  const quizState = {
    mode: 'mcq', screen: 'home', summaryMode: '', boardDifficulty: storedScrabbleDifficulty(),
    queue: [], idx: 0, choices: [], locked: false, picked: '', lastXp: 0, flipped: false,
    correct: 0, answered: 0, combo: 0, bestCombo: 0, earned: 0, missed: [],
    summaryTime: 0, summaryBonus: 0, match: null, timerId: null, boardGame: null, boardLoading: false,
  };

  function shuffle(arr) {
    const a = (arr || []).slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function todayKey(ts) {
    const d = new Date(ts || Date.now());
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(QUIZ_KEY) || '{}');
      if (!raw || typeof raw !== 'object') return {};
      return {
        xp: Math.max(0, Math.floor(Number(raw.xp) || 0)),
        answered: Math.max(0, Math.floor(Number(raw.answered) || 0)),
        hits: Math.max(0, Math.floor(Number(raw.hits) || 0)),
        rounds: Math.max(0, Math.floor(Number(raw.rounds) || 0)),
        streak: Math.max(0, Math.floor(Number(raw.streak) || 0)),
        bestStreak: Math.max(0, Math.floor(Number(raw.bestStreak) || 0)),
        lastDay: typeof raw.lastDay === 'string' ? raw.lastDay : '',
      };
    } catch (_) { return {}; }
  }

  function storeProgress(p) {
    try { localStorage.setItem(QUIZ_KEY, JSON.stringify(p)); } catch (_) { /* ignore quota errors */ }
  }

  function touchStreak(p, now) {
    const t = todayKey(now);
    if (p.lastDay === t) return p;
    const yesterday = todayKey((now || Date.now()) - 86400000);
    p.streak = p.lastDay === yesterday ? (p.streak || 0) + 1 : 1;
    p.bestStreak = Math.max(p.bestStreak || 0, p.streak);
    p.lastDay = t;
    return p;
  }

  function addQuizXp(n) {
    const p = loadProgress();
    touchStreak(p);
    p.xp = (p.xp || 0) + Math.max(0, Math.floor(n) || 0);
    storeProgress(p);
    return p;
  }

  function levelForXp(xp) {
    let lv = 1;
    for (let i = 0; i < XP_LEVELS.length; i++) if (xp >= XP_LEVELS[i]) lv = i + 1;
    return lv;
  }

  function levelProgress(xp) {
    const level = levelForXp(xp);
    const cur = XP_LEVELS[level - 1] || 0;
    const next = level < XP_LEVELS.length ? XP_LEVELS[level] : null;
    const pct = next === null ? 100 : Math.max(0, Math.min(100, Math.round(((xp - cur) / (next - cur)) * 100)));
    return { level, cur, next, pct };
  }

  // Record one graded attempt: update the word's SRS box/due date and award XP.
  function recordQuizResult(term, correct, xpGain) {
    const key = cleanText(term).toLowerCase();
    if (!key) return;
    const now = Date.now();
    const list = loadSaved();
    const i = list.findIndex((x) => x.term.toLowerCase() === key);
    if (i >= 0) {
      const e = list[i];
      e.qReps = (e.qReps || 0) + 1;
      if (correct) e.qHits = (e.qHits || 0) + 1; else e.qMiss = (e.qMiss || 0) + 1;
      e.qBox = correct ? Math.min(5, (e.qBox || 0) + 1) : 0;
      e.qDue = now + (SRS_INTERVALS_MS[e.qBox] || 0);
      list[i] = e;
      storeSaved(list.slice(0, SAVED_MAX));
    }
    const p = loadProgress();
    touchStreak(p, now);
    p.xp = (p.xp || 0) + Math.max(0, Math.floor(xpGain) || 0);
    p.answered = (p.answered || 0) + 1;
    if (correct) p.hits = (p.hits || 0) + 1;
    storeProgress(p);
  }

  function quizEligible(list) {
    return (list || loadSaved()).filter((x) => x && x.answer);
  }

  function pickQuizQueue(n, list) {
    const now = Date.now();
    const pool = quizEligible(list).slice();
    pool.sort((a, b) => {
      const adue = !a.qDue || a.qDue <= now;
      const bdue = !b.qDue || b.qDue <= now;
      if (adue !== bdue) return adue ? -1 : 1;
      if (adue && bdue) return (a.qDue || 0) - (b.qDue || 0);
      return ((a.qBox || 0) - (b.qBox || 0)) || ((a.qDue || 0) - (b.qDue || 0));
    });
    return pool.slice(0, n);
  }

  function pickByTerm(term) {
    const k = cleanText(term).toLowerCase();
    if (!k) return null;
    return loadSaved().find((x) => x.term.toLowerCase() === k) || null;
  }

  function quizChoices(entry) {
    const others = quizEligible().filter(
      (x) => x.term.toLowerCase() !== entry.term.toLowerCase() && x.answer && x.answer !== entry.answer,
    );
    const sameGroup = others.filter((x) => (x.answerLang || '') === (entry.answerLang || '') && x.lang === entry.lang);
    const sameLang = others.filter((x) => x.lang === entry.lang && !sameGroup.includes(x));
    const rest = others.filter((x) => !sameGroup.includes(x) && !sameLang.includes(x));
    const picked = [...shuffle(sameGroup), ...shuffle(sameLang), ...shuffle(rest)].slice(0, 3);
    return shuffle([entry.answer, ...picked.map((x) => x.answer)]);
  }

  function quizPromptSub(entry) {
    if (entry.kind === 'sentence') {
      return entry.quizWord ? `In this sentence, what does “${entry.quizWord}” mean?` : 'What does this sentence mean?';
    }
    if (entry.lang === 'zh') return 'Choose the correct English meaning.';
    return entry.answerLang === 'zh' ? 'Choose the correct Chinese meaning.' : 'Choose the correct meaning.';
  }

  function quizPromptHtml(entry, sub) {
    const badge = entry.kind === 'sentence' ? 'Sentence' : (entry.pos ? posLabel(entry.pos) : 'Word');
    const langName = entry.lang === 'zh' ? '中文' : 'English';
    return `<div class="quiz-prompt">
      <div class="badges"><span class="badge badge-${entry.lang}">${langName}</span><span class="badge badge-kind">${esc(badge)}</span></div>
      <p class="quiz-term${entry.lang === 'zh' ? ' zh' : ''}${entry.kind === 'sentence' ? ' quiz-term--sentence' : ''}" lang="${entry.lang === 'zh' ? 'zh-Hans' : 'en'}">${esc(entry.term)}</p>
      ${entry.phon ? `<p class="phon-line"><span class="phon">${esc(entry.phon)}</span></p>` : ''}
      ${canListen ? listenButton({ text: entry.term, lang: entry.lang }, true) : ''}
      ${sub ? `<p class="quiz-sub">${esc(sub)}</p>` : ''}
    </div>`;
  }

  function quizProgressHtml(total) {
    const pct = total ? Math.round((quizState.idx / total) * 100) : 0;
    const combo = quizState.combo >= 2 ? `<span class="quiz-chip quiz-chip--combo">Combo ×${quizState.combo}</span>` : '';
    return `<div class="quiz-round-head">
      <span class="fine">Word ${Math.min(quizState.idx + 1, total)} of ${total}</span>${combo}
      <span class="fine">+${quizState.earned} XP this round</span>
    </div>
    <div class="quiz-levelbar" aria-hidden="true"><span data-pct="${pct}"></span></div>`;
  }

  function stopMatchTimer() {
    if (quizState.timerId) { clearInterval(quizState.timerId); quizState.timerId = null; }
  }

  function formatClock(s) {
    const sec = Math.max(0, Math.floor(s) || 0);
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }

  function startMatchTimer() {
    stopMatchTimer();
    quizState.timerId = setInterval(() => {
      const el = $('#matchTimer');
      const m = quizState.match;
      if (el && m && m.startedAt) el.textContent = formatClock((Date.now() - m.startedAt) / 1000);
    }, 250);
  }

  function spawnConfettiBurst(n) {
    if (reducedMotion || typeof document === 'undefined' || !document.body) return;
    const layer = document.createElement('div');
    layer.className = 'confetti-layer';
    layer.setAttribute('aria-hidden', 'true');
    const colors = ['#F5C451', '#FF7A59', '#8B7CFF', '#2DD4BF', '#F8E7B0'];
    const count = Math.max(6, Math.min(42, Math.floor(n) || 18));
    for (let i = 0; i < count; i++) {
      const piece = document.createElement('span');
      piece.className = 'confetti-piece' + (i % 3 === 0 ? ' is-round' : '');
      piece.style.left = (28 + Math.random() * 44) + 'vw';
      piece.style.top = '-4vh';
      piece.style.background = colors[i % colors.length];
      piece.style.animationDelay = (Math.random() * 0.22) + 's';
      if (piece.style.setProperty) {
        piece.style.setProperty('--drift', ((Math.random() * 2 - 1) * 20) + 'vw');
        piece.style.setProperty('--spin', ((Math.random() * 2 - 1) * 560) + 'deg');
      }
      layer.appendChild(piece);
    }
    document.body.appendChild(layer);
    setTimeout(() => { try { layer.remove(); } catch (_) { /* ignore */ } }, 1500);
  }

  function finishQuizRound(mode) {
    stopMatchTimer();
    quizState.screen = 'summary';
    quizState.summaryMode = mode || quizState.mode;
    const p = loadProgress();
    touchStreak(p);
    p.rounds = (p.rounds || 0) + 1;
    storeProgress(p);
  }

  function prepareCurrentChoices() {
    const e = pickByTerm(quizState.queue[quizState.idx] || '');
    quizState.choices = e ? quizChoices(e) : [];
  }

  function startMatchRound() {
    const items = pickQuizQueue(6);
    if (items.length < 2) { quizState.match = null; quizState.screen = 'home'; return; }
    const terms = items.map((x) => x.term);
    quizState.match = {
      items: terms,
      prompts: shuffle(terms.slice()),
      answers: shuffle(items.map((x) => ({ term: x.term, answer: x.answer }))),
      selectedPrompt: '', matched: {}, wrong: {}, matchedCount: 0,
      startedAt: 0, lastWrong: null, hint: '',
    };
    quizState.queue = terms.slice();
  }

  function startQuiz(mode) {
    stopMatchTimer();
    quizState.mode = (mode === 'flash' || mode === 'match' || mode === 'board') ? mode : 'mcq';
    quizState.screen = 'play';
    quizState.idx = 0; quizState.correct = 0; quizState.answered = 0;
    quizState.combo = 0; quizState.bestCombo = 0; quizState.earned = 0;
    quizState.missed = []; quizState.flipped = false; quizState.locked = false;
    quizState.picked = ''; quizState.lastXp = 0; quizState.summaryTime = 0; quizState.summaryBonus = 0;
    if (quizState.mode === 'board') {
      quizState.match = null;
      quizState.boardGame = null;
      quizState.boardLoading = true;
      renderQuiz();
      loadEnDict().then((dict) => {
        buildBoardDicts(dict);
        if (quizState.mode !== 'board' || quizState.screen !== 'play') return;
        initBoardGame();
        renderQuiz();
      }).catch(() => {
        quizState.boardLoading = false;
        quizState.screen = 'home';
        renderQuiz();
      });
      return;
    }
    if (quizState.mode === 'match') {
      if (quizEligible().length < 2) { quizState.screen = 'home'; renderQuiz(); return; }
      startMatchRound();
      renderQuiz();
      return;
    }
    quizState.match = null;
    quizState.queue = pickQuizQueue(quizState.mode === 'flash' ? 20 : 10).map((x) => x.term);
    prepareCurrentChoices();
    renderQuiz();
  }

  function quizAdvance() {
    quizState.idx += 1;
    quizState.locked = false; quizState.picked = ''; quizState.flipped = false; quizState.lastXp = 0;
    if (quizState.idx >= quizState.queue.length) finishQuizRound(quizState.mode);
    else prepareCurrentChoices();
    renderQuiz();
  }

  function answerMcq(btn) {
    if (quizState.locked) return;
    const entry = pickByTerm(quizState.queue[quizState.idx] || '');
    if (!entry) { quizAdvance(); return; }
    const picked = btn.dataset.quizChoice || '';
    const correct = picked === entry.answer;
    let xp = 0;
    if (correct) {
      quizState.combo += 1;
      quizState.bestCombo = Math.max(quizState.bestCombo, quizState.combo);
      xp = 10 + Math.min(10, (quizState.combo - 1) * 2);
    } else {
      quizState.combo = 0;
      quizState.missed.push(entry.term);
    }
    quizState.locked = true; quizState.picked = picked; quizState.lastXp = xp;
    quizState.answered += 1; if (correct) quizState.correct += 1;
    quizState.earned += xp;
    recordQuizResult(entry.term, correct, xp);
    renderQuiz();
    if (correct) spawnConfettiBurst(18);
  }

  function gradeFlash(got) {
    const entry = pickByTerm(quizState.queue[quizState.idx] || '');
    if (!entry) { quizAdvance(); return; }
    const xp = got ? 5 : 0;
    quizState.answered += 1;
    if (got) {
      quizState.correct += 1;
      quizState.combo += 1;
      quizState.bestCombo = Math.max(quizState.bestCombo, quizState.combo);
    } else {
      quizState.combo = 0;
      quizState.missed.push(entry.term);
    }
    quizState.earned += xp;
    recordQuizResult(entry.term, got, xp);
    if (got) spawnConfettiBurst(14);
    quizAdvance();
  }

  function matchPromptClick(btn) {
    const m = quizState.match;
    if (!m) return;
    const term = btn.dataset.matchPrompt || '';
    if (!term || m.matched[term]) return;
    if (!m.startedAt) { m.startedAt = Date.now(); startMatchTimer(); }
    m.selectedPrompt = term; m.lastWrong = null; m.hint = '';
    renderQuiz();
  }

  function matchAnswerClick(btn) {
    const m = quizState.match;
    if (!m) return;
    const aterm = btn.dataset.matchAnswer || '';
    if (!aterm || m.matched[aterm]) return;
    if (!m.selectedPrompt) { m.hint = 'Tap a word on the left first.'; renderQuiz(); return; }
    if (aterm === m.selectedPrompt) {
      const firstTry = !m.wrong[aterm];
      const xp = firstTry ? 8 : 4;
      quizState.earned += xp; quizState.answered += 1;
      if (firstTry) quizState.correct += 1; else quizState.missed.push(aterm);
      recordQuizResult(aterm, firstTry, xp);
      spawnConfettiBurst(firstTry ? 10 : 6);
      m.matched[aterm] = true; m.matchedCount += 1;
      m.selectedPrompt = ''; m.lastWrong = null; m.hint = '';
      if (m.matchedCount >= m.items.length) {
        const elapsed = m.startedAt ? Math.round((Date.now() - m.startedAt) / 1000) : 0;
        const bonus = Math.max(0, 30 - elapsed);
        quizState.summaryTime = elapsed; quizState.summaryBonus = bonus;
        if (bonus) { quizState.earned += bonus; addQuizXp(bonus); }
        spawnConfettiBurst(36);
        finishQuizRound('match');
        renderQuiz();
        return;
      }
    } else {
      m.wrong[m.selectedPrompt] = (m.wrong[m.selectedPrompt] || 0) + 1;
      m.lastWrong = { prompt: m.selectedPrompt, answer: aterm };
      m.hint = 'Those do not match — try again.';
      quizState.combo = 0;
    }
    renderQuiz();
  }

  function renderMcqPlay() {
    const total = quizState.queue.length;
    if (!total) return '<p class="empty">No quizzable words yet. Look up and save a few words first.</p>';
    const entry = pickByTerm(quizState.queue[quizState.idx] || '');
    if (!entry) return '<p class="empty">That word was removed from your saved list.</p><button type="button" class="ghost-btn" data-quiz-home>Back to review choices</button>';
    const choices = (quizState.choices && quizState.choices.length) ? quizState.choices : [entry.answer];
    const choiceHtml = choices.map((c) => {
      let cls = 'quiz-choice';
      if (quizState.locked) {
        if (c === entry.answer) cls += ' is-correct';
        else if (c === quizState.picked) cls += ' is-wrong';
      }
      return `<button type="button" class="${cls}" data-quiz-choice="${esc(c)}"${quizState.locked ? ' disabled' : ''}><span>${esc(c)}</span></button>`;
    }).join('');
    let feedback = '';
    if (quizState.locked) {
      const wasCorrect = quizState.picked === entry.answer;
      const head = wasCorrect
        ? `Correct! +${quizState.lastXp} XP`
        : `Not quite. The correct answer is: <strong>${esc(entry.answer)}</strong>`;
      const detail = entry.detail && entry.detail !== entry.answer ? `<span class="quiz-detail">${esc(entry.detail)}</span>` : '';
      feedback = `<div class="quiz-feedback ${wasCorrect ? 'is-good' : 'is-bad'}" role="status"><p>${head}</p>${detail}<button type="button" class="btn-go quiz-next" data-quiz-next>${quizState.idx + 1 >= total ? 'See results' : 'Next word'}</button></div>`;
    }
    return `${quizProgressHtml(total)}${quizPromptHtml(entry, quizPromptSub(entry))}<div class="quiz-choices">${choiceHtml}</div>${feedback}`;
  }

  function renderFlashPlay() {
    const total = quizState.queue.length;
    if (!total) return '<p class="empty">No quizzable words yet. Look up and save a few words first.</p>';
    const entry = pickByTerm(quizState.queue[quizState.idx] || '');
    if (!entry) return '<p class="empty">That word was removed from your saved list.</p><button type="button" class="ghost-btn" data-quiz-home>Back to review choices</button>';
    const answerHtml = quizState.flipped
      ? `<div class="quiz-answer">
          <p class="quiz-answer-label">Meaning</p>
          <p class="quiz-answer-text" lang="${entry.answerLang === 'zh' ? 'zh-Hans' : 'en'}">${esc(entry.answer)}</p>
          ${entry.quizWord ? `<p class="fine">Word in the sentence: <strong>${esc(entry.quizWord)}</strong></p>` : ''}
          ${entry.detail && entry.detail !== entry.answer ? `<p class="quiz-detail">${esc(entry.detail)}</p>` : ''}
          <div class="quiz-grade-row">
            <button type="button" class="ghost-btn quiz-grade-miss" data-quiz-grade="miss">Missed it</button>
            <button type="button" class="btn-go quiz-grade-got" data-quiz-grade="got">Got it · +5 XP</button>
          </div>
        </div>`
      : `<button type="button" class="ghost-btn quiz-flip" data-quiz-flip>Flip card to see the meaning</button>`;
    return `${quizProgressHtml(total)}${quizPromptHtml(entry, quizPromptSub(entry))}${answerHtml}`;
  }

  function renderMatchPlay() {
    const m = quizState.match;
    if (!m) return '<p class="empty">Save at least 2 quizzable words to play matching.</p>';
    const elapsed = m.startedAt ? formatClock((Date.now() - m.startedAt) / 1000) : '0:00';
    const promptHtml = m.prompts.map((t) => {
      const e = pickByTerm(t);
      let cls = 'quiz-match-btn';
      if (m.matched[t]) cls += ' is-done';
      else if (m.selectedPrompt === t) cls += ' is-selected';
      else if (m.lastWrong && m.lastWrong.prompt === t) cls += ' is-wrong';
      return `<button type="button" class="${cls}" data-match-prompt="${esc(t)}"${m.matched[t] ? ' disabled' : ''}><span class="${e && e.lang === 'zh' ? 'zh' : ''}">${esc(t)}</span></button>`;
    }).join('');
    const answerHtml = m.answers.map((a) => {
      let cls = 'quiz-match-btn';
      if (m.matched[a.term]) cls += ' is-done';
      else if (m.lastWrong && m.lastWrong.answer === a.term) cls += ' is-wrong';
      return `<button type="button" class="${cls}" data-match-answer="${esc(a.term)}"${m.matched[a.term] ? ' disabled' : ''}><span>${esc(a.answer)}</span></button>`;
    }).join('');
    return `<div class="quiz-round-head">
      <span class="fine">Time <strong id="matchTimer">${elapsed}</strong></span>
      <span class="fine">Matched ${m.matchedCount}/${m.items.length}</span>
      <span class="fine">+${quizState.earned} XP this round</span>
    </div>
    <p class="quiz-sub">Tap a word, then tap its meaning. Clean pairs earn 8 XP (4 XP after a miss); finishing fast earns a bonus.</p>
    ${m.hint ? `<p class="quiz-hint" role="status">${esc(m.hint)}</p>` : ''}
    <div class="quiz-match-grid">
      <div class="quiz-match-col">${promptHtml}</div>
      <div class="quiz-match-col">${answerHtml}</div>
    </div>`;
  }

  /* ============================================================
     Scrabble board game (Hasbro-style): 15x15 board, premium
     squares, tile bag/racks, dictionary-validated placements,
     computer opponent. Words are checked against the offline
     ECDICT dictionary already shipped with the app.
     ============================================================ */
  const TILE_VALUES = { A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10, '*': 0 };
  const TILE_COUNTS = { A: 9, B: 2, C: 2, D: 4, E: 12, F: 2, G: 3, H: 2, I: 9, J: 1, K: 1, L: 4, M: 2, N: 6, O: 8, P: 2, Q: 1, R: 6, S: 4, T: 6, U: 4, V: 2, W: 2, X: 1, Y: 2, Z: 1, '*': 2 };
  const BOARD_PREMIUMS = (() => {
    const m = new Map();
    const put = (list, t) => list.forEach(([r, c]) => m.set(r * 15 + c, t));
    put([[0, 0], [0, 7], [0, 14], [7, 0], [7, 14], [14, 0], [14, 7], [14, 14]], 'TW');
    put([[1, 1], [1, 13], [2, 2], [2, 12], [3, 3], [3, 11], [4, 4], [4, 10], [10, 4], [10, 10], [11, 3], [11, 11], [12, 2], [12, 12], [13, 1], [13, 13]], 'DW');
    put([[1, 5], [1, 9], [5, 1], [5, 5], [5, 9], [5, 13], [9, 1], [9, 5], [9, 9], [9, 13], [13, 5], [13, 9]], 'TL');
    put([[0, 3], [0, 11], [2, 6], [2, 8], [3, 0], [3, 7], [3, 14], [6, 2], [6, 6], [6, 8], [6, 12], [7, 3], [7, 11], [8, 2], [8, 6], [8, 8], [8, 12], [11, 0], [11, 7], [11, 14], [12, 6], [12, 8], [14, 3], [14, 11]], 'DL');
    m.set(7 * 15 + 7, 'DW');
    return m;
  })();
  let boardDictSet = null;
  let boardWordsByLen = null;

  function buildBoardDicts(dict) {
    const words = Object.keys(dict || {}).filter((w) => /^[a-z]{2,15}$/.test(w));
    boardDictSet = new Set(words);
    boardWordsByLen = {};
    for (const w of words) {
      if (!boardWordsByLen[w.length]) boardWordsByLen[w.length] = [];
      boardWordsByLen[w.length].push(w);
    }
  }

  function makeTileBag() {
    const bag = [];
    let id = 0;
    for (const [ch, n] of Object.entries(TILE_COUNTS)) {
      for (let i = 0; i < n; i++) bag.push({ id: id++, ch, val: TILE_VALUES[ch] || 0 });
    }
    return shuffle(bag);
  }

  function initBoardGame() {
    const bag = makeTileBag();
    const draw = (rack) => { while (rack.length < 7 && bag.length) rack.push(bag.pop()); };
    const bg = {
      board: new Array(225).fill(null),
      bag,
      racks: { player: [], cpu: [] },
      turn: 'player',
      scores: { player: 0, cpu: 0 },
      finalScores: null,
      log: ['Your turn — build a word that covers the centre star.'],
      scoreless: 0,
      busy: false,
      ended: false,
      xpEarned: 0,
      place: { tiles: [], start: -1, dir: 'H', exchangeMode: false, exchangeIds: [] },
    };
    draw(bg.racks.player);
    draw(bg.racks.cpu);
    quizState.boardGame = bg;
    quizState.boardLoading = false;
  }

  function computeBoardPlay(board, newTiles) {
    const fail = (reason) => ({ valid: false, reason, score: 0, mainWord: '', crosses: [] });
    if (!boardDictSet) return fail('Dictionary is still loading.');
    if (!newTiles.length) return fail('Place at least one tile.');
    const placedMap = new Map(newTiles.map((t) => [t.r * 15 + t.c, t]));
    const letterAt = (r, c) => {
      if (r < 0 || r > 14 || c < 0 || c > 14) return null;
      const p = placedMap.get(r * 15 + c);
      if (p) return p.ch;
      const b = board[r * 15 + c];
      return b ? b.ch : null;
    };
    const sameRow = newTiles.every((t) => t.r === newTiles[0].r);
    const sameCol = newTiles.every((t) => t.c === newTiles[0].c);
    if (!sameRow && !sameCol) return fail('Tiles must be in one row or one column.');
    const dirR = sameRow ? 0 : 1;
    const dirC = sameRow ? 1 : 0;
    const coords = newTiles.map((t) => (dirR ? t.r : t.c));
    const lo = Math.min(...coords);
    const hi = Math.max(...coords);
    for (let v = lo; v <= hi; v++) {
      const r = dirR ? v : newTiles[0].r;
      const c = dirC ? v : newTiles[0].c;
      if (!letterAt(r, c)) return fail('Gaps must be filled by tiles already on the board.');
    }
    // Extend the main run over adjacent existing tiles.
    let sr = newTiles[0].r;
    let sc = newTiles[0].c;
    while (letterAt(sr - dirR, sc - dirC)) { sr -= dirR; sc -= dirC; }
    let er = sr;
    let ec = sc;
    const runCells = [];
    while (letterAt(er, ec)) {
      runCells.push({ r: er, c: ec });
      er += dirR; ec += dirC;
    }
    const mainWord = runCells.map(({ r, c }) => letterAt(r, c)).join('');
    if (mainWord.length < 2) return fail('Your word needs at least two letters.');
    if (!boardDictSet.has(mainWord)) return fail(`“${mainWord.toUpperCase()}” is not in the dictionary.`);
    const runScore = (cells) => {
      let sum = 0;
      let wordMult = 1;
      for (const { r, c } of cells) {
        const idx = r * 15 + c;
        const placed = placedMap.get(idx);
        if (placed) {
          let v = placed.blank ? 0 : (TILE_VALUES[String(placed.ch).toUpperCase()] || 0);
          const prem = BOARD_PREMIUMS.get(idx);
          if (prem === 'DL') v *= 2;
          else if (prem === 'TL') v *= 3;
          else if (prem === 'DW') wordMult *= 2;
          else if (prem === 'TW') wordMult *= 3;
          sum += v;
        } else {
          const b = board[idx];
          sum += b ? (TILE_VALUES[String(b.ch).toUpperCase()] || 0) : 0;
        }
      }
      return sum * wordMult;
    };
    const crosses = [];
    for (const t of newTiles) {
      const pr = dirC;
      const pc = dirR;
      let r = t.r;
      let c = t.c;
      while (letterAt(r - pr, c - pc)) { r -= pr; c -= pc; }
      const cells = [];
      let wr = r;
      let wc = c;
      while (letterAt(wr, wc)) { cells.push({ r: wr, c: wc }); wr += pr; wc += pc; }
      if (cells.length >= 2) {
        const word = cells.map(({ r: cr, c: cc }) => letterAt(cr, cc)).join('');
        if (!boardDictSet.has(word)) return fail(`“${word.toUpperCase()}” (crossing) is not in the dictionary.`);
        crosses.push({ word, cells });
      }
    }
    const boardHasTiles = board.some(Boolean);
    if (!boardHasTiles) {
      if (newTiles.length < 2) return fail('Your first word needs at least two tiles.');
      if (!newTiles.some((t) => t.r === 7 && t.c === 7)) return fail('Your first word must cover the centre star.');
    } else {
      const inRun = runCells.some(({ r, c }) => board[r * 15 + c] && !placedMap.has(r * 15 + c));
      const adjacent = newTiles.some((t) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dr, dc]) => {
        const rr = t.r + dr;
        const cc = t.c + dc;
        return rr >= 0 && rr <= 14 && cc >= 0 && cc <= 14 && board[rr * 15 + cc] && !placedMap.has(rr * 15 + cc);
      }));
      if (!inRun && !adjacent) return fail('Your word must touch tiles already on the board.');
    }
    let score = runScore(runCells);
    for (const cross of crosses) score += runScore(cross.cells);
    if (newTiles.length === 7) score += 50;
    return { valid: true, reason: '', score, mainWord, crosses: crosses.map((x) => x.word), runCells };
  }

  function rackValue(rack) {
    return (rack || []).reduce((sum, t) => sum + (t.val || 0), 0);
  }

  function refillRack(bg, who) {
    while (bg.racks[who].length < 7 && bg.bag.length) bg.racks[who].push(bg.bag.pop());
  }

  function applyBoardPlay(bg, who, newTiles, result) {
    for (const t of newTiles) {
      bg.board[t.r * 15 + t.c] = { ch: t.ch, by: who, blank: !!t.blank };
    }
    bg.racks[who] = bg.racks[who].filter((x) => !newTiles.some((t) => t.tileId === x.id));
    bg.scores[who] += result.score;
    const bingo = newTiles.length === 7 ? ' — BINGO! +50' : '';
    const crossesTxt = result.crosses && result.crosses.length ? ` (crossing ${result.crosses.map((w) => w.toUpperCase()).join(', ')})` : '';
    bg.log.unshift(`${who === 'player' ? 'You played' : 'Computer played'} ${result.mainWord.toUpperCase()}${crossesTxt} for ${result.score} points${bingo}.`);
    bg.log = bg.log.slice(0, 6);
    bg.scoreless = 0;
    refillRack(bg, who);
    if (who === 'player') {
      bg.xpEarned += result.score;
      addQuizXp(result.score);
    }
  }

  function endBoardGame(bg, reason) {
    if (bg.ended) return;
    bg.ended = true;
    bg.busy = false;
    const pLeft = rackValue(bg.racks.player);
    const cLeft = rackValue(bg.racks.cpu);
    const final = { player: bg.scores.player, cpu: bg.scores.cpu };
    if (!bg.bag.length && (!bg.racks.player.length || !bg.racks.cpu.length)) {
      if (!bg.racks.player.length && bg.racks.cpu.length) { final.player += cLeft; final.cpu -= cLeft; }
      if (!bg.racks.cpu.length && bg.racks.player.length) { final.cpu += pLeft; final.player -= pLeft; }
    } else {
      final.player -= pLeft;
      final.cpu -= cLeft;
    }
    bg.finalScores = final;
    const winner = final.player === final.cpu ? 'It’s a tie!' : (final.player > final.cpu ? 'You win!' : 'Computer wins.');
    bg.log.unshift(`${reason} ${winner} Final: You ${final.player} — Computer ${final.cpu}.`);
    bg.log = bg.log.slice(0, 6);
    finishQuizRound('board');
  }

  function checkBoardEnd(bg) {
    if (bg.ended) return true;
    if (bg.scoreless >= 6) {
      endBoardGame(bg, 'Six scoreless turns passed — game over.');
      return true;
    }
    if (!bg.bag.length && (!bg.racks.player.length || !bg.racks.cpu.length)) {
      endBoardGame(bg, 'The tile bag is empty and a rack ran out — game over.');
      return true;
    }
    return false;
  }

  function boardAdvanceTurn(bg) {
    if (checkBoardEnd(bg)) { renderQuiz(); return; }
    bg.turn = bg.turn === 'player' ? 'cpu' : 'player';
    bg.place = { tiles: [], start: -1, dir: 'H', exchangeMode: false, exchangeIds: [] };
    if (bg.turn === 'cpu') {
      bg.busy = true;
      renderQuiz();
      setTimeout(() => cpuTakeTurn(), 650);
      return;
    }
    renderQuiz();
  }

  function cpuTakeTurn() {
    const bg = quizState.boardGame;
    if (!bg || bg.ended || bg.turn !== 'cpu') return;
    // Easy mode: the computer sometimes overlooks a move entirely and
    // spends its turn exchanging or passing instead.
    const overlooks = (quizState.boardDifficulty || 'hard') === 'easy' && Math.random() < 0.25;
    const play = overlooks ? null : findCpuPlay(bg);
    bg.busy = false;
    if (play) {
      applyBoardPlay(bg, 'cpu', play.newTiles, play);
    } else if (bg.bag.length) {
      const give = bg.racks.cpu.splice(0, Math.min(3, bg.racks.cpu.length));
      bg.bag.push(...give);
      bg.bag = shuffle(bg.bag);
      refillRack(bg, 'cpu');
      bg.scoreless += 1;
      bg.log.unshift('Computer exchanged tiles.');
      bg.log = bg.log.slice(0, 6);
    } else {
      bg.scoreless += 1;
      bg.log.unshift('Computer passed.');
      bg.log = bg.log.slice(0, 6);
    }
    bg.turn = 'player';
    bg.place = { tiles: [], start: -1, dir: 'H', exchangeMode: false, exchangeIds: [] };
    if (!checkBoardEnd(bg)) renderQuiz();
    else renderQuiz();
  }

  function canFormWord(word, rack) {
    const counts = {};
    let blanks = 0;
    for (const t of rack) {
      if (t.ch === '*') blanks += 1;
      else counts[t.ch.toLowerCase()] = (counts[t.ch.toLowerCase()] || 0) + 1;
    }
    let deficit = 0;
    const need = {};
    for (const ch of word) need[ch] = (need[ch] || 0) + 1;
    for (const ch of Object.keys(need)) {
      const missing = need[ch] - (counts[ch] || 0);
      if (missing > 0) deficit += missing;
      if (deficit > blanks) return false;
    }
    return true;
  }

  function tilesForWordOnLine(bg, cells, word) {
    // Returns newTiles if the rack can supply every non-board letter.
    const rack = bg.racks.cpu;
    const pool = rack.map((t) => ({ ...t }));
    const out = [];
    for (let i = 0; i < cells.length; i++) {
      const idx = cells[i];
      if (bg.board[idx]) continue;
      const want = word[i];
      let ti = pool.findIndex((t) => t.ch !== '*' && t.ch.toLowerCase() === want);
      let blank = false;
      if (ti < 0) { ti = pool.findIndex((t) => t.ch === '*'); blank = ti >= 0; }
      if (ti < 0) return null;
      const tile = pool.splice(ti, 1)[0];
      out.push({ r: Math.floor(idx / 15), c: idx % 15, ch: want, tileId: tile.id, blank });
    }
    return out.length ? out : null;
  }

  function findCpuPlay(bg) {
    if (!boardDictSet || !boardWordsByLen) return null;
    const rack = bg.racks.cpu;
    const diff = quizState.boardDifficulty || 'hard';
    const maxLen = diff === 'expert' ? 12 : 8;
    const plays = [];
    const consider = (newTiles) => {
      if (!newTiles || !newTiles.length) return;
      const res = computeBoardPlay(bg.board, newTiles);
      if (!res.valid) return;
      plays.push({ newTiles: newTiles.map((t) => ({ ...t })), ...res });
    };
    const boardEmpty = !bg.board.some(Boolean);
    if (boardEmpty) {
      for (let len = 2; len <= maxLen; len++) {
        for (const word of boardWordsByLen[len] || []) {
          if (!canFormWord(word, rack)) continue;
          for (let off = 0; off < word.length; off++) {
            const startC = 7 - off;
            if (startC < 0 || startC + word.length > 15) continue;
            const hCells = Array.from({ length: word.length }, (_, i) => 7 * 15 + startC + i);
            consider(tilesForWordOnLine(bg, hCells, word));
            const vCells = Array.from({ length: word.length }, (_, i) => (7 - off + i) * 15 + 7);
            if (vCells.every((idx) => idx >= 0 && idx < 225)) consider(tilesForWordOnLine(bg, vCells, word));
          }
        }
      }
    } else {
      // Anchor cells: occupied cells plus their empty neighbours. Spans
      // must touch an anchor, which keeps generation fast and connected.
      const anchors = new Set();
      bg.board.forEach((cell, idx) => {
        if (!cell) return;
        anchors.add(idx);
        const r = Math.floor(idx / 15);
        const c = idx % 15;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr >= 0 && rr < 15 && cc >= 0 && cc < 15) anchors.add(rr * 15 + cc);
        }
      });
      const tryLine = (cells) => {
        if (!cells.some((idx) => anchors.has(idx))) return;
        const len = cells.length;
        const pattern = cells.map((idx) => (bg.board[idx] ? bg.board[idx].ch : null));
        for (const word of boardWordsByLen[len] || []) {
          let ok = true;
          for (let i = 0; i < len; i++) {
            if (pattern[i] && pattern[i] !== word[i]) { ok = false; break; }
          }
          if (!ok) continue;
          consider(tilesForWordOnLine(bg, cells, word));
        }
      };
      for (let len = 2; len <= maxLen; len++) {
        for (let r = 0; r < 15; r++) {
          for (let c0 = 0; c0 + len <= 15; c0++) {
            tryLine(Array.from({ length: len }, (_, i) => r * 15 + c0 + i));
          }
        }
        for (let c = 0; c < 15; c++) {
          for (let r0 = 0; r0 + len <= 15; r0++) {
            tryLine(Array.from({ length: len }, (_, i) => (r0 + i) * 15 + c));
          }
        }
      }
    }
    if (!plays.length) return null;
    if (diff === 'easy') {
      // Weak play: short words only (when available), chosen from the
      // lowest-scoring quarter of everything it could legally play.
      let pool = plays.filter((x) => x.mainWord.length <= 5);
      if (!pool.length) pool = plays;
      pool.sort((a, b) => a.score - b.score);
      const cut = pool.slice(0, Math.max(1, Math.ceil(pool.length * 0.25)));
      return cut[Math.floor(Math.random() * cut.length)];
    }
    if (diff === 'expert') {
      // Strongest play, with a preference for landing tiles on
      // triple/double word squares (board control).
      const preference = (play) => {
        let bonus = 0;
        for (const t of play.newTiles) {
          const prem = BOARD_PREMIUMS.get(t.r * 15 + t.c);
          if (prem === 'TW') bonus += 6;
          else if (prem === 'DW') bonus += 4;
        }
        return play.score + bonus;
      };
      let bestPlay = plays[0];
      let bestPref = preference(bestPlay);
      for (const play of plays) {
        const v = preference(play);
        if (v > bestPref || (v === bestPref && Math.random() < 0.25)) { bestPlay = play; bestPref = v; }
      }
      return bestPlay;
    }
    // Hard (default): best-scoring legal play, ties broken at random.
    let best = plays[0];
    for (const play of plays) {
      if (play.score > best.score || (play.score === best.score && Math.random() < 0.25)) best = play;
    }
    return best;
  }

  function playerNewTiles(bg) {
    const place = bg.place;
    if (!place.tiles.length || place.start < 0) return null;
    if (place.tiles.some((t) => !t.ch)) return { needsLetter: true, tiles: [] };
    const dirR = place.dir === 'V' ? 1 : 0;
    const dirC = dirR ? 0 : 1;
    let r = Math.floor(place.start / 15);
    let c = place.start % 15;
    let k = 0;
    const out = [];
    while (k < place.tiles.length) {
      if (r > 14 || c > 14) return { overflow: true, tiles: out };
      if (!bg.board[r * 15 + c]) {
        const st = place.tiles[k];
        const tile = bg.racks.player.find((t) => t.id === st.id);
        out.push({ r, c, ch: st.ch, tileId: st.id, blank: !!(tile && tile.ch === '*') });
        k += 1;
      }
      r += dirR;
      c += dirC;
    }
    return out;
  }

  function boardPreview(bg) {
    const pre = playerNewTiles(bg);
    if (!pre) {
      return { newTiles: [], result: null, reason: bg.place.tiles.length ? 'Tap a board square to choose where your word starts.' : '' };
    }
    if (pre.needsLetter) return { newTiles: [], result: null, reason: 'Choose a letter for the blank tile.' };
    if (pre.overflow) return { newTiles: pre.tiles, result: null, reason: 'Your word runs off the board.' };
    const result = computeBoardPlay(bg.board, pre);
    return { newTiles: pre, result, reason: result.valid ? '' : result.reason };
  }

  function boardCellClick(idx) {
    const bg = quizState.boardGame;
    if (!bg || bg.turn !== 'player' || bg.busy || bg.ended || bg.place.exchangeMode) return;
    bg.place.start = idx;
    renderQuiz();
  }

  function boardRackClick(tileId) {
    const bg = quizState.boardGame;
    if (!bg || bg.turn !== 'player' || bg.busy || bg.ended) return;
    if (bg.place.exchangeMode) {
      const i = bg.place.exchangeIds.indexOf(tileId);
      if (i >= 0) bg.place.exchangeIds.splice(i, 1);
      else bg.place.exchangeIds.push(tileId);
      renderQuiz();
      return;
    }
    const si = bg.place.tiles.findIndex((t) => t.id === tileId);
    if (si >= 0) bg.place.tiles.splice(si, 1);
    else {
      const tile = bg.racks.player.find((t) => t.id === tileId);
      if (!tile) return;
      bg.place.tiles.push({ id: tileId, ch: tile.ch === '*' ? null : tile.ch.toLowerCase() });
    }
    renderQuiz();
  }

  function boardConfirmPlay() {
    const bg = quizState.boardGame;
    if (!bg || bg.turn !== 'player' || bg.busy || bg.ended || bg.place.exchangeMode) return;
    const { newTiles, result } = boardPreview(bg);
    if (!result || !result.valid) return;
    applyBoardPlay(bg, 'player', newTiles, result);
    spawnConfettiBurst(14);
    bg.place = { tiles: [], start: -1, dir: 'H', exchangeMode: false, exchangeIds: [] };
    boardAdvanceTurn(bg);
  }

  function boardPass() {
    const bg = quizState.boardGame;
    if (!bg || bg.turn !== 'player' || bg.busy || bg.ended) return;
    bg.scoreless += 1;
    bg.log.unshift('You passed.');
    bg.log = bg.log.slice(0, 6);
    bg.place = { tiles: [], start: -1, dir: 'H', exchangeMode: false, exchangeIds: [] };
    boardAdvanceTurn(bg);
  }

  function boardExchangeConfirm() {
    const bg = quizState.boardGame;
    if (!bg || bg.turn !== 'player' || bg.busy || bg.ended) return;
    const ids = bg.place.exchangeIds;
    if (!ids.length || !bg.bag.length) return;
    const returning = bg.racks.player.filter((t) => ids.includes(t.id));
    bg.racks.player = bg.racks.player.filter((t) => !ids.includes(t.id));
    bg.bag = shuffle([...bg.bag, ...returning]);
    refillRack(bg, 'player');
    bg.scoreless += 1;
    bg.log.unshift(`You exchanged ${ids.length} tile${ids.length === 1 ? '' : 's'}.`);
    bg.log = bg.log.slice(0, 6);
    bg.place = { tiles: [], start: -1, dir: 'H', exchangeMode: false, exchangeIds: [] };
    boardAdvanceTurn(bg);
  }

  function renderBoardPlay() {
    if (quizState.boardLoading || !quizState.boardGame) {
      return '<p class="empty">Loading the dictionary for Scrabble…</p>';
    }
    const bg = quizState.boardGame;
    const preview = bg.turn === 'player' && !bg.ended ? boardPreview(bg) : { newTiles: [], result: null, reason: '' };
    const ghostByIdx = new Map((preview.newTiles || []).map((t) => [t.r * 15 + t.c, t]));
    const myTurn = bg.turn === 'player' && !bg.busy && !bg.ended;
    let cellsHtml = '';
    for (let i = 0; i < 225; i++) {
      const r = Math.floor(i / 15);
      const c = i % 15;
      const cell = bg.board[i];
      const ghost = ghostByIdx.get(i);
      const prem = BOARD_PREMIUMS.get(i);
      let cls = 'board-cell';
      if (prem === 'TW') cls += ' is-tw';
      else if (prem === 'DW') cls += ' is-dw';
      else if (prem === 'TL') cls += ' is-tl';
      else if (prem === 'DL') cls += ' is-dl';
      if (cell) cls += cell.by === 'player' ? ' is-player' : ' is-cpu';
      else if (ghost) cls += ' is-preview';
      if (i === bg.place.start && myTurn) cls += ' is-start';
      const label = cell
        ? `${cell.ch.toUpperCase()} at row ${r + 1}, column ${c + 1}`
        : `Empty square row ${r + 1}, column ${c + 1}${prem ? `, ${prem}` : ''}`;
      const inner = cell
        ? `<span lang="en">${esc(cell.ch.toUpperCase())}</span>`
        : ghost
          ? `<span>${esc(ghost.ch.toUpperCase())}</span>`
          : `<span class="prem-label">${prem === 'DW' && i === 112 ? '★' : (prem || '')}</span>`;
      cellsHtml += `<button type="button" class="${cls}" data-board-cell="${i}" aria-label="${esc(label)}"${myTurn ? '' : ' disabled'}>${inner}</button>`;
    }
    const stagedHtml = bg.place.tiles.length
      ? bg.place.tiles.map((st, i) => {
        const tile = bg.racks.player.find((t) => t.id === st.id);
        const label = st.ch ? st.ch.toUpperCase() : '?';
        return `<button type="button" class="board-rack-tile stage-tile" data-board-stage="${i}" aria-label="Remove ${esc(label)} from your word"><span>${esc(label)}</span>${tile && tile.ch === '*' ? '' : `<span class="tile-val">${esc(String(TILE_VALUES[label] || ''))}</span>`}</button>`;
      }).join('')
      : '<span class="stage-placeholder">Tap rack tiles in order to build your word</span>';
    const needsLetter = bg.place.tiles.some((t) => !t.ch);
    const blankPicker = needsLetter
      ? `<div class="blank-picker" role="group" aria-label="Choose a letter for the blank tile">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((ch) => `<button type="button" class="blank-letter-btn" data-board-blankletter="${ch.toLowerCase()}">${ch}</button>`).join('')}</div>`
      : '';
    const rackHtml = bg.racks.player.map((t) => {
      const staged = bg.place.tiles.some((s) => s.id === t.id);
      const marked = bg.place.exchangeIds.includes(t.id);
      const cls = 'board-rack-tile' + (staged ? ' is-staged' : '') + (marked ? ' is-exchange' : '');
      return `<button type="button" class="${cls}" data-board-rack="${t.id}" aria-label="Tile ${esc(t.ch === '*' ? 'blank' : t.ch)}, ${t.val} points"${myTurn ? '' : ' disabled'}><span>${esc(t.ch === '*' ? '?' : t.ch)}</span><span class="tile-val">${t.val}</span></button>`;
    }).join('');
    let previewHtml = '';
    if (bg.ended) {
      previewHtml = `<p class="board-preview">${esc(bg.log[0] || 'Game over.')}</p>`;
    } else if (bg.place.exchangeMode) {
      previewHtml = `<p class="board-preview">Tap the tiles to exchange, then confirm. Exchanging counts as your turn.</p>`;
    } else if (bg.busy || bg.turn === 'cpu') {
      previewHtml = '<p class="board-preview">Computer is thinking…</p>';
    } else if (preview.result && preview.result.valid) {
      const crossesTxt = preview.result.crosses && preview.result.crosses.length ? ` (crossing ${preview.result.crosses.join(', ').toUpperCase()})` : '';
      previewHtml = `<p class="board-preview is-good">“${esc(preview.result.mainWord.toUpperCase())}”${esc(crossesTxt)} · ${preview.result.score} points${preview.newTiles.length === 7 ? ' — BINGO +50!' : ''}</p>`;
    } else if (preview.reason) {
      previewHtml = `<p class="board-preview is-bad">${esc(preview.reason)}</p>`;
    } else {
      previewHtml = '<p class="board-preview">Tap tiles in order, then tap the board square where your word starts.</p>';
    }
    const exchangeBtnHtml = bg.place.exchangeMode
      ? `<button type="button" class="btn-go" data-board-exchange-confirm${bg.place.exchangeIds.length ? '' : ' disabled'}>Exchange ${bg.place.exchangeIds.length} tile${bg.place.exchangeIds.length === 1 ? '' : 's'}</button>`
      : `<button type="button" class="btn-go" data-board-confirm${preview.result && preview.result.valid && myTurn ? '' : ' disabled'}>Play word${preview.result && preview.result.valid ? ` · ${preview.result.score} pts` : ''}</button>`;
    return `<div class="board-scorebar">
        <span class="quiz-chip">You <strong>${bg.scores.player}</strong></span>
        <span class="fine">Bag ${bg.bag.length} tiles · ${esc((quizState.boardDifficulty || 'hard')[0].toUpperCase() + quizState.boardDifficulty.slice(1))}</span>
        <span class="quiz-chip">Computer <strong>${bg.scores.cpu}</strong></span>
      </div>
      <p class="board-log" role="status">${esc(bg.log[0] || '')}</p>
      <div class="scrabble-board" role="group" aria-label="Scrabble board">${cellsHtml}</div>
      ${previewHtml}
      ${blankPicker}
      <div class="board-stage" aria-label="Tiles staged for your word">${stagedHtml}</div>
      <div class="board-controls">
        <button type="button" class="export-mini-btn board-dir-btn" data-board-dir="H" aria-pressed="${bg.place.dir === 'H'}">Across →</button>
        <button type="button" class="export-mini-btn board-dir-btn" data-board-dir="V" aria-pressed="${bg.place.dir === 'V'}">Down ↓</button>
        <button type="button" class="ghost-btn" data-board-shuffle-rack${myTurn ? '' : ' disabled'}>Shuffle rack</button>
        <button type="button" class="ghost-btn" data-board-exchange-mode aria-pressed="${bg.place.exchangeMode}"${myTurn ? '' : ' disabled'}>Exchange tiles</button>
        <button type="button" class="ghost-btn quiz-grade-miss" data-board-pass${myTurn ? '' : ' disabled'}>Pass turn</button>
        <button type="button" class="ghost-btn" data-board-clear${myTurn && (bg.place.tiles.length || bg.place.start >= 0) ? '' : ' disabled'}>Clear</button>
      </div>
      <div class="board-rack" aria-label="Your rack">${rackHtml}</div>
      <div class="board-confirm-row">${exchangeBtnHtml}</div>`;
  }

  function renderQuizSummary() {
    const mode = quizState.summaryMode || quizState.mode;
    const modeName = mode === 'flash' ? 'Flashcards' : (mode === 'match' ? 'Matching' : (mode === 'board' ? 'Scrabble' : 'Multiple choice'));
    if (mode === 'board' && quizState.boardGame) {
      const bg = quizState.boardGame;
      const fin = bg.finalScores || bg.scores;
      const winner = fin.player === fin.cpu ? 'It’s a tie!' : (fin.player > fin.cpu ? 'You win! 🏆' : 'Computer wins.');
      return `<div class="quiz-summary">
        <h3 class="quiz-summary-title">${TROPHY_SVG} Scrabble game complete</h3>
        <p class="quiz-summary-sub"><strong>${esc(winner)}</strong></p>
        <div class="quiz-stats">
          <span class="quiz-chip">You <strong>${fin.player}</strong></span>
          <span class="quiz-chip">Computer <strong>${fin.cpu}</strong></span>
          <span class="quiz-chip">+${bg.xpEarned} XP earned</span>
          <span class="quiz-chip">${esc((quizState.boardDifficulty || 'hard')[0].toUpperCase() + quizState.boardDifficulty.slice(1))} mode</span>
        </div>
        ${bg.log && bg.log[0] ? `<p class="quiz-summary-sub">${esc(bg.log[0])}</p>` : ''}
        <div class="quiz-grade-row">
          <button type="button" class="ghost-btn" data-quiz-home>Change mode</button>
          <button type="button" class="btn-go" data-quiz-again>Play again</button>
        </div>
      </div>`;
    }
    const total = quizState.answered || 0;
    const acc = total ? Math.round((quizState.correct / total) * 100) : 0;
    const missed = unique(quizState.missed || []);
    const extra = mode === 'match'
      ? `<span class="quiz-chip">Time ${formatClock(quizState.summaryTime || 0)}</span><span class="quiz-chip">Speed bonus +${quizState.summaryBonus || 0} XP</span>`
      : `<span class="quiz-chip">Best combo ×${quizState.bestCombo || 0}</span>`;
    const missedHtml = missed.length
      ? `<p class="quiz-summary-sub">These words will come back sooner. Tap one to look it up again:</p><div class="quiz-missed">${missed.map((t) => `<button type="button" class="word-chip" data-lookup="${esc(t)}">${esc(t)}</button>`).join('')}</div>`
      : '<p class="quiz-summary-sub">No misses — nice memory work.</p>';
    return `<div class="quiz-summary">
      <h3 class="quiz-summary-title">${TROPHY_SVG} ${modeName} round complete</h3>
      <div class="quiz-stats">
        <span class="quiz-chip"><strong>${quizState.correct}/${total}</strong> correct</span>
        <span class="quiz-chip">${acc}% accuracy</span>
        <span class="quiz-chip">+${quizState.earned} XP earned</span>
        ${extra}
      </div>
      ${missedHtml}
      <div class="quiz-grade-row">
        <button type="button" class="ghost-btn" data-quiz-home>Change mode</button>
        <button type="button" class="btn-go" data-quiz-again>Play again</button>
      </div>
    </div>`;
  }

  function renderQuizIntro(mode, eligCount, dueCount, savedCount, sentenceNoAnswer) {
    if (!eligCount && mode !== 'board') {
      return savedCount
        ? '<p class="empty">Your saved words cannot be quizzed yet. Sentences join the quiz once one of their words is found in the offline dictionary; single words are quizzable right away.</p>'
        : `<p class="empty">Nothing to review yet. Look up a word or sentence above — every successful lookup is saved here for later.</p><button type="button" class="btn-go" data-quiz-focus>Look up a word</button>`;
    }
    const desc = {
      mcq: 'See a saved word and pick its meaning. Correct answers build a combo for bonus XP; missed words come back sooner.',
      flash: 'Flip each card, say the meaning in your head, then grade yourself honestly. “Got it” moves the word later; “Missed it” brings it back soon.',
      match: 'Match each word to its meaning against the clock. Clean pairs earn more XP than pairs found after a miss.',
      board: 'The classic board game: place letter tiles on the 15×15 board to build words and score points, against the computer. Premium squares multiply letters and whole words — and using all 7 tiles at once earns a 50-point bingo!',
    }[mode] || '';
    const label = { mcq: 'Multiple choice', flash: 'Flashcards', match: 'Matching', board: 'Scrabble' }[mode] || 'Review';
    const needMore = (mode === 'match' || mode === 'mcq') && eligCount < 2;
    const sentenceNote = sentenceNoAnswer ? ` ${sentenceNoAnswer} saved sentence${sentenceNoAnswer === 1 ? '' : 's'} without a dictionary word yet ${sentenceNoAnswer === 1 ? 'is' : 'are'} not quizzable.` : '';
    const countLine = mode === 'board'
      ? '<p class="fine">You vs the computer · most points wins when the tile bag runs out or six scoreless turns pass.</p>'
      : `<p class="fine">${eligCount} quizzable saved entr${eligCount === 1 ? 'y' : 'ies'} · ${dueCount} due for review.${sentenceNote}</p>`;
    const diffSelector = mode === 'board'
      ? `<p class="export-label" id="boardDiffLabel">Difficulty</p>
      <div class="export-scope" role="group" aria-labelledby="boardDiffLabel">
        <button type="button" class="export-scope-btn" data-board-diff="easy" aria-pressed="${quizState.boardDifficulty === 'easy'}">Easy</button>
        <button type="button" class="export-scope-btn" data-board-diff="hard" aria-pressed="${quizState.boardDifficulty === 'hard'}">Hard</button>
        <button type="button" class="export-scope-btn" data-board-diff="expert" aria-pressed="${quizState.boardDifficulty === 'expert'}">Expert</button>
      </div>
      <p class="fine">${esc(boardDiffHint(quizState.boardDifficulty))}</p>`
      : '';
    return `<div class="quiz-intro">
      <p>${esc(desc)}</p>
      ${countLine}
      ${diffSelector}
      ${needMore
        ? '      <p class="fine">Save at least 2 quizzable words to play this mode (flashcards work with one).</p>'
        : `<button type="button" class="btn-go quiz-start" data-quiz-start="${mode}">Start ${esc(label)}</button>`}
    </div>`;
  }

  function renderQuiz() {
    if (!quizSection || !quizRoot) return;
    quizSection.hidden = state.view !== 'quiz';
    const list = loadSaved();
    const elig = quizEligible(list);
    const now = Date.now();
    const dueCount = elig.filter((x) => !x.qDue || x.qDue <= now).length;
    const sentenceNoAnswer = list.filter((x) => x.kind === 'sentence' && !x.answer).length;
    const p = loadProgress();
    const lp = levelProgress(p.xp || 0);
    const acc = p.answered ? Math.round((p.hits / p.answered) * 100) : 0;
    const tabs = [['mcq', 'Multiple choice'], ['flash', 'Flashcards'], ['match', 'Matching'], ['board', 'Scrabble']]
      .map(([k, label]) => `<button type="button" class="quiz-tab${quizState.mode === k ? ' is-active' : ''}" data-quiz-tab="${k}" aria-pressed="${quizState.mode === k}">${label}</button>`)
      .join('');
    const levelNote = lp.next === null ? 'Top level reached.' : `${lp.next - (p.xp || 0)} XP to level ${lp.level + 1}`;
    let body = '';
    if (quizState.screen === 'play') {
      body = quizState.mode === 'flash' ? renderFlashPlay()
        : (quizState.mode === 'match' ? renderMatchPlay()
          : (quizState.mode === 'board' ? renderBoardPlay() : renderMcqPlay()));
    } else if (quizState.screen === 'summary') {
      body = renderQuizSummary();
    } else {
      const introCount = elig.length;
      body = renderQuizIntro(quizState.mode, introCount, dueCount, list.length, sentenceNoAnswer);
    }
    quizRoot.innerHTML = `<div class="quiz-head">
        <h2 class="quiz-title">${SPARK_SVG} Review game</h2>
        <p class="quiz-sub">Test yourself on the words you looked up and saved. Missed words come back sooner; mastered words graduate.</p>
      </div>
      <div class="quiz-stats">
        <span class="quiz-chip"><strong>${p.xp || 0}</strong> XP</span>
        <span class="quiz-chip">Level ${lp.level}</span>
        <span class="quiz-chip quiz-chip--flame">${FLAME_SVG} Streak ${p.streak || 0} day${p.streak === 1 ? '' : 's'}</span>
        <span class="quiz-chip">${acc}% correct</span>
      </div>
      <div class="quiz-levelbar" aria-hidden="true"><span data-pct="${lp.pct}"></span></div>
      <p class="fine">${esc(levelNote)} · Best streak ${p.bestStreak || 0} day${p.bestStreak === 1 ? '' : 's'}</p>
      <div class="quiz-tabs" role="group" aria-label="Review game mode">${tabs}</div>
      ${body}`;
    // CSP forbids inline style attributes; set bar widths via CSSOM instead.
    quizRoot.querySelectorAll('.quiz-levelbar > span[data-pct]').forEach((el) => {
      el.style.width = (el.dataset.pct || 0) + '%';
    });
  }

  function handleQuizClick(target) {
    if (target.closest('#quizJump')) {
      showView('quiz');
      renderQuiz();
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
      return true;
    }
    const boardDiff = target.closest('[data-board-diff]');
    if (boardDiff) {
      const v = boardDiff.dataset.boardDiff;
      quizState.boardDifficulty = (v === 'easy' || v === 'expert') ? v : 'hard';
      try { localStorage.setItem('wordlens.scrabbleDifficulty.v1', quizState.boardDifficulty); } catch (_) { /* ignore */ }
      renderQuiz();
      return true;
    }
    const tab = target.closest('[data-quiz-tab]');
    if (tab) {
      stopMatchTimer();
      quizState.mode = tab.dataset.quizTab || 'mcq';
      quizState.screen = 'home'; quizState.match = null;
      renderQuiz();
      return true;
    }
    const start = target.closest('[data-quiz-start]');
    if (start) { startQuiz(start.dataset.quizStart || quizState.mode); return true; }
    const again = target.closest('[data-quiz-again]');
    if (again) { startQuiz(quizState.summaryMode || quizState.mode); return true; }
    const home = target.closest('[data-quiz-home]');
    if (home) { stopMatchTimer(); quizState.screen = 'home'; renderQuiz(); return true; }
    if (target.closest('[data-quiz-focus]')) {
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
      setTimeout(() => { try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); } }, reducedMotion ? 0 : 300);
      return true;
    }
    const choice = target.closest('[data-quiz-choice]');
    if (choice) { answerMcq(choice); return true; }
    if (target.closest('[data-quiz-next]')) { if (quizState.locked) quizAdvance(); return true; }
    if (target.closest('[data-quiz-flip]')) { quizState.flipped = true; renderQuiz(); return true; }
    const grade = target.closest('[data-quiz-grade]');
    if (grade) { gradeFlash(grade.dataset.quizGrade === 'got'); return true; }
    const mp = target.closest('[data-match-prompt]');
    if (mp) { matchPromptClick(mp); return true; }
    const ma = target.closest('[data-match-answer]');
    if (ma) { matchAnswerClick(ma); return true; }
    const bcell = target.closest('[data-board-cell]');
    if (bcell) { boardCellClick(Number(bcell.dataset.boardCell)); return true; }
    const brack = target.closest('[data-board-rack]');
    if (brack) { boardRackClick(Number(brack.dataset.boardRack)); return true; }
    const bstage = target.closest('[data-board-stage]');
    if (bstage) {
      const bg = quizState.boardGame;
      if (bg && bg.turn === 'player' && !bg.busy && !bg.ended) {
        bg.place.tiles.splice(Number(bstage.dataset.boardStage), 1);
        renderQuiz();
      }
      return true;
    }
    const bdir = target.closest('[data-board-dir]');
    if (bdir) {
      const bg = quizState.boardGame;
      if (bg) { bg.place.dir = bdir.dataset.boardDir === 'V' ? 'V' : 'H'; renderQuiz(); }
      return true;
    }
    const bbl = target.closest('[data-board-blankletter]');
    if (bbl) {
      const bg = quizState.boardGame;
      if (bg) {
        const blank = bg.place.tiles.find((t) => !t.ch);
        if (blank) blank.ch = (bbl.dataset.boardBlankletter || '').toLowerCase();
        renderQuiz();
      }
      return true;
    }
    if (target.closest('[data-board-confirm]')) { boardConfirmPlay(); return true; }
    if (target.closest('[data-board-exchange-confirm]')) { boardExchangeConfirm(); return true; }
    if (target.closest('[data-board-exchange-mode]')) {
      const bg = quizState.boardGame;
      if (bg && bg.turn === 'player' && !bg.busy && !bg.ended) {
        bg.place.exchangeMode = !bg.place.exchangeMode;
        if (bg.place.exchangeMode) bg.place.tiles = [];
        else bg.place.exchangeIds = [];
        renderQuiz();
      }
      return true;
    }
    if (target.closest('[data-board-shuffle-rack]')) {
      const bg = quizState.boardGame;
      if (bg && bg.turn === 'player' && !bg.busy) { bg.racks.player = shuffle(bg.racks.player); renderQuiz(); }
      return true;
    }
    if (target.closest('[data-board-pass]')) { boardPass(); return true; }
    if (target.closest('[data-board-clear]')) {
      const bg = quizState.boardGame;
      if (bg) { bg.place.tiles = []; bg.place.start = -1; bg.place.exchangeIds = []; renderQuiz(); }
      return true;
    }
    return false;
  }

  /* ============================================================
     Main lookup
     ============================================================ */
  async function runLookup(raw, opts = {}) {
    const text = cleanText(raw);
    if (!text) { input.focus(); return; }
    stopSpeaking();
    if (state.view !== 'search') showView('search');
    pinyinToken += 1;
    crossLangToken += 1;
    if (pinyinBarEl) pinyinBarEl.hidden = true;
    if (engBarEl) engBarEl.hidden = true;
    if (crossLangBarEl) { crossLangBarEl.hidden = true; crossLangBarEl.innerHTML = ''; }
    const req = ++state.requestId;
    state.current = null;
    state.samples = null;
    setLoading(text);
    const lang = state.langPref === 'zh' || detectLang(text) === 'zh' ? 'zh' : 'en';
    try {
      let model = null;
      let convertedText = text;
      if (state.langPref === 'zh') {
        const seg = trailingPinyinSegment(text);
        if (seg) {
          try {
            const res = await findImeCandidates(seg);
            if (res.cands.length) {
              const before = text.slice(0, text.length - seg.length);
              const remaining = normalizePinyinKey(seg).slice(res.consumed);
              const target = before + res.cands[0].word + remaining;
              const converted = await buildChinese(target).catch(() => null);
              if (converted) {
                model = converted;
                convertedText = target;
                model.pinyinFor = cleanText(seg);
                model.pinyinCandidates = res.cands.map((c) => c.word);
              }
            }
          } catch (_) { model = null; }
        }
      }
      if (!model) {
        // Route by the text's own script, not the toggle: the toggle is
        // a preference (placeholder, IME, Saved filter), while the word
        // itself decides the dictionary. Latin text in 中文 mode goes
        // to English when it is a real English word; otherwise (failed
        // pinyin conversion) it takes the Chinese not-found path.
        if (CJK_RE.test(text)) {
          model = await buildChinese(text);
        } else if (state.langPref === 'zh' && isPinyinLike(text)) {
          const single = cleanText(text).toLowerCase();
          const enHit = /^[a-z][a-z'\-]*$/.test(single) ? await lookupEnglishOffline(single).catch(() => null) : null;
          model = enHit ? extractEnglishWordOffline(enHit.key, enHit.entry, enHit.base) : await buildChinese(text);
        } else {
          model = await buildEnglish(text);
        }
      }
      if (req !== state.requestId) return;
      state.current = model;
      render(model, opts.moveFocus !== false);
      syncUrl(convertedText);
      saveToSaved(model);
      if (model.kind === 'sentence') enrichSentenceQuiz(model);
      loadSamples(model, req);
    } catch (err) {
      if (req !== state.requestId) return;
      state.onlineTerm = text;
      // Not-found lookups clear any previous result (showError empties
      // the result area) and offer likely intended words as chips.
      let suggestions = [];
      if (err && err.code === 'notfound') {
        try { suggestions = await notFoundSuggestions(text, lang); } catch (_) { suggestions = []; }
        if (req !== state.requestId) return;
      }
      showError(err, { lang, text, suggestions });
      syncUrl(text);
    }
  }

  /* ============================================================
     Controls
     ============================================================ */
  function storedLangPref() {
    try { return localStorage.getItem('wordlens.lang.v1') === 'zh' ? 'zh' : 'en'; } catch (_) { return 'en'; }
  }

  // Cross-language prompt on toggle: if the search box still holds a
  // word from the other language (for example "importance" typed in
  // Eng mode, then the user switches to 中文), look up its translation
  // in the offline dictionary and offer it as a tappable chip. Tapping
  // loads that word's entry in the new language. The typed text itself
  // is never changed by switching.
  let crossLangToken = 0;
  function zhCandidatesFromEnEntry(entry) {
    const lines = splitEcdictLines(entry.t)
      .map((line) => line.replace(/^([a-z]{1,6}\.)\s*/i, '').replace(/^\[[^\]]*\]\s*/, '').trim())
      .filter(Boolean);
    const segs = [];
    for (const seg of lines.join('\n').split(/[,，、；\n]/)) {
      const t = cleanText(seg);
      if (t && /[\u3400-\u9FFF]/.test(t) && !segs.includes(t)) segs.push(t);
    }
    return segs.slice(0, 6);
  }

  async function crossLangPromptForToggle() {
    const token = ++crossLangToken;
    const bar = crossLangBarEl;
    if (!bar || !input) return;
    bar.hidden = true;
    bar.innerHTML = '';
    const raw = cleanText(input.value || '');
    if (!raw) return;
    const lang = state.langPref;
    let chips = [];
    let label = '';
    try {
      if (lang === 'zh' && /^[A-Za-z][A-Za-z'\-]*$/.test(raw)) {
        const hit = await lookupEnglishOffline(raw.toLowerCase());
        if (!hit) return;
        const validated = [];
        for (const seg of zhCandidatesFromEnEntry(hit.entry)) {
          const readings = await lookupChineseOffline(seg).catch(() => null);
          if (!readings) continue;
          const glosses = readings.flatMap((r) => r.def || []).map((g) => cleanText(g).toLowerCase());
          const exact = glosses.some((g) => g === raw.toLowerCase() || g.split(/[;,(]/)[0].trim() === raw.toLowerCase());
          validated.push({ text: seg, exact });
          if (validated.length >= 3 && exact) break;
        }
        // Exact-gloss matches first (importance -> 重要性, whose gloss
        // is "importance"), then ECDICT order; stable sort keeps order.
        validated.sort((a, b) => (b.exact === a.exact ? 0 : (a.exact ? -1 : 1)));
        chips = validated.slice(0, 3).map((v) => ({ text: v.text, lang: 'zh' }));
        label = `“${raw}” in 中文：`;
      } else if (lang === 'en' && /^[\u3400-\u9FFF]+$/.test(raw.replace(/\s+/g, ''))) {
        const compact = raw.replace(/\s+/g, '');
        const readings = await lookupChineseOffline(compact);
        if (!readings || !readings.length) return;
        const cands = [];
        for (const gloss of (readings[0].def || []).slice(0, 3)) {
          const core = cleanText(gloss)
            .replace(/^to feel\s+/i, '')
            .replace(/^to be\s+/i, '')
            .replace(/^to\s+/i, '')
            .replace(/^(a|an|the)\s+/i, '')
            .split(/[;,(]/)[0].trim().toLowerCase();
          const words = core.split(/\s+/).filter(Boolean);
          const cand = words.length === 1 ? core : (words.length === 2 && words[0] === 'feel' ? words[1] : null);
          if (cand && /^[a-z][a-z'\-]*$/.test(cand) && !cands.includes(cand)) cands.push(cand);
        }
        for (const cand of cands) {
          const hit = await lookupEnglishOffline(cand).catch(() => null);
          if (hit) chips.push({ text: cand, lang: 'en' });
          if (chips.length >= 3) break;
        }
        label = `“${compact}” in English:`;
      }
    } catch (_) { return; }
    if (token !== crossLangToken || !chips.length) return;
    bar.innerHTML = `<span class="pinyin-label">${esc(label)}</span>` + chips.map((c) =>
      `<button type="button" class="pinyin-chip eng-chip" data-crosslang="${esc(c.text)}" data-crosslang-lang="${esc(c.lang)}" lang="${c.lang === 'zh' ? 'zh-Hans' : 'en'}">${esc(c.text)}</button>`).join('');
    bar.hidden = false;
  }

  // Two-way Eng/中文 switch. Switching never touches text already typed.
  function setLangPref(lang) {
    state.langPref = lang === 'zh' ? 'zh' : 'en';
    try { localStorage.setItem('wordlens.lang.v1', state.langPref); } catch (_) { /* ignore */ }
    $$('.lang-btn').forEach((b) => {
      const on = b.dataset.lang === state.langPref;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    input.placeholder = PLACEHOLDER[state.langPref];
    if (state.langPref === 'zh') input.setAttribute('lang', 'zh-Hans');
    else if (state.langPref === 'en') input.setAttribute('lang', 'en');
    else input.removeAttribute('lang');
    langHint.textContent = HINTS[state.langPref];
    if (pinyinBarEl) { pinyinBarEl.hidden = true; pinyinBarEl.innerHTML = ''; }
    if (savedSearchEl) {
      savedSearchEl.placeholder = state.langPref === 'zh' ? '搜索已保存的中文词语…' : 'Search saved English words…';
      savedSearchEl.setAttribute('lang', state.langPref === 'zh' ? 'zh-Hans' : 'en');
    }
    // The toggle also filters the Saved tab to this language only.
    renderSaved();
    // Offer the typed word's translation in the new language, if any.
    crossLangPromptForToggle();
  }

  if (savedSearchEl) {
    savedSearchEl.addEventListener('input', () => {
      savedQuery = savedSearchEl.value;
      renderSaved();
    });
    savedSearchEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && savedSearchEl.value) {
        savedSearchEl.value = '';
        savedQuery = '';
        renderSaved();
      }
    });
  }

  function setRate(r) {
    if (!Number.isFinite(r)) return;
    state.rate = r;
    if (currentAudio) { try { currentAudio.playbackRate = r; } catch (_) { /* ignore */ } }
    $$('.rate-chip').forEach((b) => {
      const on = parseFloat(b.dataset.rate) === r;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    runLookup(input.value);
  });

  input.addEventListener('input', () => {
    clearBtn.hidden = !input.value.trim();
    crossLangToken += 1;
    if (crossLangBarEl) { crossLangBarEl.hidden = true; crossLangBarEl.innerHTML = ''; }
    schedulePinyinBar();
    scheduleEngBar();
  });

  // IME keyboard rules (中文 mode, only while candidates are showing):
  // Space picks the selected candidate, 1-5 pick by number, arrows move,
  // Enter picks instead of searching. With nothing pending, Enter searches.
  input.addEventListener('keydown', (e) => {
    if (state.langPref !== 'zh') return;
    if (!imeCands.length || !pinyinBarEl || pinyinBarEl.hidden) return;
    if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      pickImeCandidate(imeSelected);
    } else if (/^[1-5]$/.test(e.key)) {
      const n = Number(e.key) - 1;
      if (imeCands[n]) { e.preventDefault(); pickImeCandidate(n); }
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      imeSelected = Math.min(imeCands.length - 1, imeSelected + 1);
      renderImeBar();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      imeSelected = Math.max(0, imeSelected - 1);
      renderImeBar();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pickImeCandidate(imeSelected);
    }
  });

  document.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    const langBtn = target.closest('.lang-btn');
    if (langBtn) {
      setLangPref(langBtn.dataset.lang);
      if (langBtn.closest('.topbar-lang')) {
        try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); }
      }
      return;
    }

    const navBtn = target.closest('[data-nav]');
    if (navBtn) {
      showView(navBtn.dataset.nav);
      if (navBtn.dataset.nav === 'quiz') renderQuiz();
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
      return;
    }

    const actionBtn = target.closest('[data-action="new-search"]');
    if (actionBtn) {
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
      setTimeout(() => {
        try { input.focus({ preventScroll: true }); input.select(); } catch (_) { input.focus(); }
      }, reducedMotion ? 0 : 380);
      return;
    }


    if (target.closest('#savedJump')) {
      if (savedSection && !savedSection.hidden) {
        savedSection.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      }
      return;
    }

    if (target.closest('#savedClear')) {
      if (!savedClear) return;
      if (!savedClear.classList.contains('is-armed')) {
        savedClear.classList.add('is-armed');
        savedClear.textContent = 'Tap again to clear';
        clearTimeout(clearArmedTimer);
        clearArmedTimer = setTimeout(() => {
          savedClear.classList.remove('is-armed');
          savedClear.textContent = 'Clear all';
        }, 3000);
        return;
      }
      clearTimeout(clearArmedTimer);
      savedClear.classList.remove('is-armed');
      savedClear.textContent = 'Clear all';
      clearSaved();
      return;
    }

    const removeSavedBtn = target.closest('[data-remove-saved]');
    if (removeSavedBtn) { removeSaved(removeSavedBtn.dataset.removeSaved); return; }

    const speakBtn = target.closest('[data-speak]');
    if (speakBtn) { speak(speakBtn.dataset.speak, speakBtn.dataset.lang, speakBtn); return; }

    const rateBtn = target.closest('.rate-chip');
    if (rateBtn) { setRate(parseFloat(rateBtn.dataset.rate)); return; }

    if (handleQuizClick(target)) return;

    const onlineBtn = target.closest('[data-online-dict]');
    if (onlineBtn) {
      if (onlineBtn.dataset.onlineDict === 'more' && state.current) {
        state.onlineTerm = cleanText(state.current.englishHint || state.current.text || '');
      }
      runOnlineBritish(onlineBtn);
      return;
    }

    const imeChip = target.closest('[data-pinyin-idx]');
    if (imeChip) { pickImeCandidate(Number(imeChip.dataset.pinyinIdx) || 0); return; }

    if (target.closest('[data-pinyin-more]')) {
      imeExpanded = !imeExpanded;
      renderImeBar();
      return;
    }

    const engChip = target.closest('[data-eng-suggest]');
    if (engChip) {
      const w = engChip.dataset.engSuggest || '';
      if (w) {
        input.value = input.value.replace(/([A-Za-z][A-Za-z'\-]*)$/, w);
        clearBtn.hidden = !input.value.trim();
        if (engBarEl) { engBarEl.hidden = true; engBarEl.innerHTML = ''; }
        runLookup(input.value);
      }
      return;
    }

    const crossChip = target.closest('[data-crosslang]');
    if (crossChip) {
      const q = crossChip.dataset.crosslang || '';
      const crossLang = crossChip.dataset.crosslangLang || '';
      if (crossLang === 'en' || crossLang === 'zh') setLangPref(crossLang);
      crossLangToken += 1;
      if (crossLangBarEl) { crossLangBarEl.hidden = true; crossLangBarEl.innerHTML = ''; }
      input.value = q;
      clearBtn.hidden = !q.trim();
      runLookup(q);
      return;
    }

    const pinyinChip = target.closest('[data-pinyin]');
    if (pinyinChip) {
      const w = pinyinChip.dataset.pinyin || '';
      if (w) {
        input.value = w;
        clearBtn.hidden = !w.trim();
    if (pinyinBarEl) { pinyinBarEl.hidden = true; pinyinBarEl.innerHTML = ''; }
    if (engBarEl) { engBarEl.hidden = true; engBarEl.innerHTML = ''; }
        runLookup(w);
      }
      return;
    }

    const lookupBtn = target.closest('[data-lookup]');
    if (lookupBtn) {
      const q = lookupBtn.dataset.lookup || '';
      const lookupLang = lookupBtn.dataset.lookupLang || '';
      if (lookupLang === 'en' || lookupLang === 'zh') setLangPref(lookupLang);
      input.value = q;
      clearBtn.hidden = !q.trim();
      runLookup(q);
      return;
    }

    if (target.closest('#clearBtn')) {
      input.value = '';
      clearBtn.hidden = true;
      input.focus();
    }
  });

  /* ============================================================
     Keyboard shortcuts
     ============================================================ */
  document.addEventListener('keydown', (e) => {
    const el = e.target instanceof HTMLElement ? e.target : null;
    const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    if (!typing && (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k'))) {
      e.preventDefault();
      input.focus();
      input.select();
      return;
    }
    if (e.key === 'Escape' && el === input) {
      if (input.value) {
        input.value = '';
        clearBtn.hidden = true;
      }
      input.blur();
    }
  });

  /* ============================================================
     Init
     ============================================================ */
  // Attributions dialog: open from the footer sources text, close with the button, Escape, or a backdrop click.
  // The footer sources text lives behind the top-bar "About & sources" button.
  const sourcesToggle = $('#sourcesToggle');
  const sourcesText = $('#sourcesText');
  if (sourcesToggle && sourcesText) {
    sourcesToggle.addEventListener('click', () => {
      const willShow = sourcesText.hidden;
      sourcesText.hidden = !willShow;
      sourcesToggle.setAttribute('aria-expanded', String(willShow));
      if (willShow) sourcesText.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    });
  }

  const attrDialog = $('#attributionsDialog');
  const attrOpen = $('#attributionsOpen');
  const attrClose = $('#attributionsClose');
  if (attrDialog && attrOpen) {
    attrOpen.addEventListener('click', () => {
      if (typeof attrDialog.showModal === 'function') { try { attrDialog.showModal(); return; } catch (_) { /* fall through */ } }
      attrDialog.setAttribute('open', '');
    });
    if (attrClose) {
      attrClose.addEventListener('click', () => {
        if (typeof attrDialog.close === 'function') attrDialog.close();
        else attrDialog.removeAttribute('open');
      });
    }
    attrDialog.addEventListener('click', (e) => {
      if (e.target === attrDialog && typeof attrDialog.close === 'function') attrDialog.close();
    });
  }

  if (exportOpenBtn) exportOpenBtn.addEventListener('click', openExport);
  const exportCloseBtn = $('#exportClose');
  if (exportCloseBtn) exportCloseBtn.addEventListener('click', closeExport);
  if (exportDialogEl) {
    exportDialogEl.addEventListener('click', (e) => {
      if (e.target === exportDialogEl && typeof exportDialogEl.close === 'function') exportDialogEl.close();
    });
  }
  $$('.export-scope-btn').forEach((b) => {
    b.addEventListener('click', () => {
      exportScope = b.dataset.exportScope || 'both';
      syncExportScopeBtns();
      refreshExportList(true);
    });
  });
  const exportListEl = $('#exportList');
  if (exportListEl) {
    exportListEl.addEventListener('change', (e) => {
      const cb = e.target && e.target.dataset ? e.target.closest('[data-export-key]') : null;
      if (!cb) return;
      if (cb.checked) exportSelected.add(cb.dataset.exportKey);
      else exportSelected.delete(cb.dataset.exportKey);
      syncExportActions();
    });
    exportListEl.addEventListener('click', (e) => {
      const allBtn = e.target.closest('[data-export-group-all]');
      const noneBtn = e.target.closest('[data-export-group-none]');
      if (allBtn) {
        for (const x of exportPool) if (x.lang === allBtn.dataset.exportGroupAll) exportSelected.add(exportKeyOf(x));
        refreshExportList(false);
      } else if (noneBtn) {
        for (const x of exportPool) if (x.lang === noneBtn.dataset.exportGroupNone) exportSelected.delete(exportKeyOf(x));
        refreshExportList(false);
      }
    });
  }
  const exportWordBtn = $('#exportWordBtn');
  if (exportWordBtn) exportWordBtn.addEventListener('click', downloadExportWord);
  const exportPrintBtn = $('#exportPrintBtn');
  if (exportPrintBtn) exportPrintBtn.addEventListener('click', printExport);

  // PWA: register the service worker (offline shell + dictionaries).
  // Failure is silent — the app works normally without it.
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  // Install banner: Android/Chrome fires beforeinstallprompt when the
  // install criteria are met; iOS Safari has no such event, so there
  // we show a one-line hint instead. Dismissal lasts for the session.
  const INSTALL_DISMISSED_KEY = 'wordlens.installDismissed.v1';
  let deferredInstallPrompt = null;
  const installBannerEl = $('#installBanner');
  const installBannerTextEl = $('#installBannerText');
  const installBannerBtnEl = $('#installBannerBtn');
  const installBannerCloseEl = $('#installBannerClose');
  const isStandaloneApp = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const installDismissed = () => {
    try { return sessionStorage.getItem(INSTALL_DISMISSED_KEY) === '1'; } catch (_) { return false; }
  };
  function showInstallBanner(mode) {
    if (!installBannerEl || isStandaloneApp() || installDismissed()) return;
    if (installBannerTextEl) {
      installBannerTextEl.textContent = mode === 'ios'
        ? 'To install WordLens: tap Share, then “Add to Home Screen”.'
        : 'Install WordLens for offline use — it works like an app, no app store needed.';
    }
    if (installBannerBtnEl) installBannerBtnEl.hidden = mode !== 'android';
    installBannerEl.hidden = false;
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    showInstallBanner('android');
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (installBannerEl) installBannerEl.hidden = true;
  });
  if (installBannerBtnEl) {
    installBannerBtnEl.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      const promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try { await promptEvent.prompt(); } catch (_) { /* ignore */ }
      try { await promptEvent.userChoice; } catch (_) { /* ignore */ }
      if (installBannerEl) installBannerEl.hidden = true;
    });
  }
  if (installBannerCloseEl) {
    installBannerCloseEl.addEventListener('click', () => {
      if (installBannerEl) installBannerEl.hidden = true;
      try { sessionStorage.setItem(INSTALL_DISMISSED_KEY, '1'); } catch (_) { /* ignore */ }
    });
  }
  (() => {
    const ua = navigator.userAgent || '';
    const isIosDevice = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isSafariBrowser = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    if (isIosDevice && isSafariBrowser) showInstallBanner('ios');
  })();

  setLangPref(storedLangPref());
  renderSaved();
  showView('search');

  const topbar = $('#topbar');
  if (topbar) {
    const onScroll = () => topbar.classList.toggle('is-scrolled', window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  const finePointer = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);

  const params = new URLSearchParams(window.location.search);
  const initial = cleanText(params.get('q') || '');
  if (initial) {
    input.value = initial;
    clearBtn.hidden = false;
    runLookup(initial, { moveFocus: false });
  } else if (finePointer) {
    try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); }
  }
})();
