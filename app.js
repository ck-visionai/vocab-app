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
  const PICTURE_SVG = ICON('<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m5 17 4.5-4.5 3 3L16 12l3 3"/>');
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
  const savedJump = $('#savedJump');
  const savedCount = $('#savedCount');
  const savedClear = $('#savedClear');
  const quizSection = $('#quizSection');
  const quizRoot = $('#quizRoot');
  const quizJump = $('#quizJump');
  const pinyinBarEl = $('#pinyinBar');
  const engBarEl = $('#engBar');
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
     Pictures (Wikipedia/Commons), Tatoeba examples, and online
     TTS still load after a result, in their own sections below.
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
      plainNote: 'Built from the ECDICT definition with simple wording rules. The 中文 line is the ECDICT translation. It is not an official entry.',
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
      plainNote: 'Built from the CC-CEDICT English glosses. It is a study aid, not an official entry.',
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
      if (tokens.length === 1) throw missingOfflineError(text, 'en');
    }

    return extractEnglishSentence(text, null);
  }

  // Offline first: Chinese words come from CC-CEDICT (simplified keys).
  async function buildChinese(text) {
    const compact = text.replace(/\s+/g, '');
    const sentenceLike = /[。！？；，,.!?;]/.test(text) || compact.length > 8;

    if (!sentenceLike) {
      const readings = await lookupChineseOffline(text);
      if (readings) return extractChineseWordOffline(text, readings);
      // Short misses are "not found" (offline only); longer compounds show word chips.
      if (compact.length <= 2) throw missingOfflineError(text, 'zh');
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
          <p class="listen-hint">${isSentence ? 'Pick 0.6× or 0.8× to hear the sentence more slowly.' : 'Pick 0.6× or 0.8× to hear the word more slowly.'}</p>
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

  function renderPictureShell() {
    return `<article class="card picture-card" id="pictureCard">
      <header class="card-head">
        <h3 class="card-kicker">${PICTURE_SVG} Picture</h3>
        <span class="source-pill">Visual meaning</span>
      </header>
      <div class="picture-body"><p class="samples-loading">Finding a picture…</p></div>
    </article>`;
  }

  function safeHttpUrl(u) {
    try {
      const url = new URL(String(u));
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
    } catch (_) { return ''; }
  }

  function imageLoads(url, timeout = 6000) {
    return new Promise((resolve) => {
      const img = new Image();
      let done = false;
      const finish = (info) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        resolve(info);
      };
      const timer = setTimeout(() => finish({ ok: false }), timeout);
      img.onload = () => finish({ ok: true, w: img.naturalWidth || 0, h: img.naturalHeight || 0 });
      img.onerror = () => finish({ ok: false });
      img.src = url;
    });
  }

  function scoreTitle(title, query) {
    const t = String(title || '').toLowerCase();
    const q = cleanText(query).toLowerCase();
    if (!q) return 0;
    const cleanT = t.replace(/^file:\s*/, '').replace(/\.[a-z0-9]+(\?|$)/, '').trim();
    if (cleanT === q) return 8;
    if (cleanT.startsWith(q)) return 6;
    if (t.includes(q)) return 4;
    const words = q.split(/\s+/).filter((w) => w.length >= 3);
    return words.some((w) => t.includes(w)) ? 2 : 0;
  }

  const WIKI_HOST = { en: 'en.wikipedia.org', zh: 'zh.wikipedia.org' };

  async function wikiPages(host, extra) {
    const url = 'https://' + host + '/w/api.php?action=query&' + extra +
      '&prop=pageimages|pageprops|info&inprop=url&piprop=thumbnail&pithumbsize=640&format=json&origin=*';
    const res = await fetchJSON(url, 7000);
    return res && res.data && res.data.query && res.data.query.pages ? Object.values(res.data.query.pages) : [];
  }

  function usableWikiPage(page) {
    return !!page && page.missing === undefined && !(page.pageprops && page.pageprops.disambiguation);
  }

  async function wikiThumbPicture(host, page, word) {
    if (!usableWikiPage(page)) return null;
    const thumb = page.thumbnail && page.thumbnail.source ? safeHttpUrl(page.thumbnail.source) : '';
    let thumbName = thumb;
    try { thumbName = decodeURIComponent(thumb); } catch (_) { /* ignore */ }
    if (!thumb || /\.svg/i.test(thumbName)) return null;
    const loaded = await imageLoads(thumb);
    if (!loaded.ok || loaded.w < 280) return null;
    const title = cleanText(page.title || '');
    const pageUrl = safeHttpUrl(page.fullurl) || ('https://' + host + '/wiki/' + encodeURIComponent(title || word));
    return {
      url: thumb,
      alt: title ? `${word}: ${title}` : `Picture for ${word}`,
      title,
      creditHtml: `Image from <a href="${esc(pageUrl)}" target="_blank" rel="noopener">Wikipedia: ${esc(title || word)}</a>`,
    };
  }

  // Picture relevance guards: a keyword hit is not a meaning match.
  // "FEEL Happy Table" (a supermarket) must never illustrate 开心/happy.
  const COMMONS_REJECT_RE = /\b(supermarket|department store|shopping mall|hypermarket|convenience store|parking lot|car park|restaurant|hotel|motel|signboard)\b|logo|icon|clipart|cartoon/i;
  const ABSTRACT_REJECT_RE = /\b(table|building|street|city|shop|store|sign|ball|toy|painting|illustration|drawing|artwork|sketch|sculpture|statue|poster|memorial|wellcome|engraving|etching|cat|dog|puppy|kitten|animal|pet|horse|bird|fish|insect|spider|hitler|nazi|wwii|world war|soldier|military|rally|protest|riot|funeral|war)\b/i;
  const EMOTION_TITLE_RE = /\b(happy|happiness|joy|joyful|smile|smiling|laugh|laughing|emotion|expression|portrait|sad|cry|crying|tear|tears|sorry|apologize|apologise|apologizing|apologising|disappointed|regret|worry|worried|anxious|afraid|scared|angry|lonely|bored|tired|thank|thanking|thanks|gratitude|grateful)\b/i;
  const EMOTION_HINT_RE = /\b(feel|feeling|emotion|happy|sad|sorrow|grief|regret|sorry|unhappy|disappointed|apolog\w*|joy|joyful|angry|fear|afraid|love|hope|proud|excited|nervous|anxious|calm|tired|bored|interested|curious|surprised|worried|lonely|grateful|thank|gratitude|welcome|jealous|embarrassed|pain|hungry|thirsty|sick|cry|tears)\b/i;

  function isAbstractPicture(model) {
    if (!model) return false;
    const pos = String(model.pos || '').toLowerCase();
    if (/^(adjective|adj|adverb|adv)/.test(pos)) return true;
    const firstDef = (model.senses && model.senses[0] && model.senses[0].defs && model.senses[0].defs[0] && model.senses[0].defs[0].def) || '';
    const hay = [model.englishHint || '', model.primaryDef || '', firstDef].join(' ');
    return EMOTION_HINT_RE.test(hay);
  }

  // Short action-phrase searches that return real-life photos of the
  // emotion being shown (a person smiling, crying, apologizing...),
  // instead of documents or artworks that merely mention the word.
  function abstractActionQueries(core) {
    const c = String(core || '').toLowerCase();
    if (/\b(thank|gratitude|grateful)\b/.test(c)) return ['thanking', 'thank you'];
    if (/\b(happy|happiness|joy|glad|delighted|cheerful|excited)\b/.test(c)) return ['happy smiling', 'smiling happy people'];
    if (/\b(sad|sorrow|regret|sorry|unhappy|grief|disappointed)\b/.test(c)) return ['crying woman', 'sad crying face', 'sorry apologizing'];
    if (/\b(angry|anger|mad|furious|annoyed)\b/.test(c)) return ['angry man face', 'angry woman'];
    if (/\b(afraid|scared|fear|anxious|worried|nervous)\b/.test(c)) return ['scared face', 'worried person'];
    if (/\b(tired|bored|sleepy|yawning)\b/.test(c)) return ['tired person face', 'yawning person'];
    if (/\b(love|affection|fond)\b/.test(c)) return ['couple in love smiling', 'hugging happy people'];
    return [String(core) + ' emotion', String(core) + ' face'];
  }

  function commonsTitleOk(title, abstract, mustWords) {
    const t = String(title || '');
    if (COMMONS_REJECT_RE.test(t)) return false;
    if (!abstract) return true;
    if (ABSTRACT_REJECT_RE.test(t)) return false;
    if (!/\.(jpe?g|gif)(\?|$)/i.test(t)) return false;
    const lower = t.toLowerCase();
    // Require a visible human/action cue (English or Chinese) in the title;
    // a bare keyword match (stage photo, logo, animal) falls through to
    // the animated scene instead of showing a misleading picture.
    const actionLike = /\b(woman|man|girl|boy|child|children|person|people|face|portrait|family|couple|student|teacher|baby|teenager|guy|lady|mother|father|friend|hand|hands|gesture|bow|bowing|nod|clasped|palms|firefighters?)\b/i.test(t)
      || /鞠躬|合十|感谢|微笑|笑容|大笑|哭|眼泪|鼓掌|朋友|老师/.test(t);
    if (!actionLike) return false;
    if (EMOTION_TITLE_RE.test(t)) return true;
    return (mustWords || []).some((w) => w && (lower.includes(String(w).toLowerCase()) || t.includes(String(w))));
  }

  // Wikipedia first: the lead image of the matching article, related articles, then a clean photo from the article body.
  // For abstract/emotion words only the article's own lead image is trusted (no body-photo guessing).
  async function wikiLeadPicture(word, lang, abstractOnlyLead) {
    const host = WIKI_HOST[lang] || WIKI_HOST.en;
    const pages = await wikiPages(host, 'redirects=1&titles=' + encodeURIComponent(word));
    const page = pages[0];
    const lead = await wikiThumbPicture(host, page, word);
    if (lead) return lead;
    if (abstractOnlyLead) return null;
    // Only use the article that matches the word itself, so the picture keeps the right meaning.
    if (!usableWikiPage(page) || !page.title) return null;
    for (const title of [page.title]) {
      try {
        const res = await fetchJSON('https://' + host + '/api/rest_v1/page/media-list/' + encodeURIComponent(title), 7000);
        const items = res && res.data && Array.isArray(res.data.items) ? res.data.items : [];
        const good = items.filter((it) => it && it.type === 'image' &&
          !/\.svg/i.test(it.title || '') &&
          !/icon|logo|flag|symbol|commons-logo|wiki|question book|edit-|ambox|padlock/i.test(it.title || '') &&
          Array.isArray(it.srcset) && it.srcset.length);
        for (const it of good.slice(0, 3)) {
          const src = safeHttpUrl(it.srcset[0].src);
          if (!src) continue;
          const loaded = await imageLoads(src);
          if (!loaded.ok || loaded.w < 280) continue;
          const fileName = cleanText(String(it.title || '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' '));
          const pageUrl = safeHttpUrl('https://' + host + '/wiki/' + encodeURIComponent(title));
          return {
            url: src,
            alt: fileName ? `${word}: ${fileName}` : `Picture for ${word}`,
            title: fileName,
            creditHtml: `Image from <a href="${esc(pageUrl)}" target="_blank" rel="noopener">Wikipedia: ${esc(title)}</a>`,
          };
        }
      } catch (_) { /* try the next title. */ }
    }
    return null;
  }

  // Wikimedia Commons search as the last resort for concrete words.
  // opts.abstract applies the emotion-title guard; opts.mustWords are
  // title substrings that also count as a relevance match.
  async function commonsPicture(query, word, opts) {
    const q = cleanText(query);
    if (!q) return null;
    const abstract = !!(opts && opts.abstract);
    const mustWords = (opts && opts.mustWords) || [];
    const url = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=' +
      encodeURIComponent(q + ' filetype:bitmap') +
      '&gsrnamespace=6&gsrlimit=' + (abstract ? 12 : 6) + '&prop=imageinfo|categories&cllimit=20&iiprop=url|extmetadata&iiurlwidth=640&format=json&origin=*';
    const res = await fetchJSON(url, 7000);
    const pages = res && res.data && res.data.query && res.data.query.pages ? Object.values(res.data.query.pages) : [];
    let candidates = pages
      .filter((p) => p && Array.isArray(p.imageinfo) && p.imageinfo[0] && p.imageinfo[0].thumburl && !/\.svg(\?|$)/i.test(p.title || ''))
      .filter((p) => commonsTitleOk(p.title, abstract, mustWords))
      .filter((p) => {
        // Abstract words need real-life photos, not artworks: Commons
        // categories expose paintings/illustrations the filename hides.
        if (!abstract) return true;
        const cats = (p.categories || []).map((c) => c.title || '').join(' ');
        return !/paintings?|illustration|drawing|artwork|engraving|sculpture|statues?/i.test(cats);
      })
      .map((p, i) => ({ p, i, score: scoreTitle(p.title, q) + (abstract && /\.gif(\?|$)/i.test(p.title || '') ? 3 : 0) }))
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .slice(0, abstract ? 5 : 3);
    if (abstract && candidates.length) {
      // Generator search often omits categories (and batch title queries
      // silently return none for some pages), so verify each candidate
      // with its own categories lookup. Fail closed per candidate: only
      // verified non-artwork photos may illustrate an abstract word;
      // otherwise the animated scene is safer than guessing by filename.
      const checks = await Promise.all(candidates.map(async (c) => {
        try {
          const r = await fetchJSON('https://commons.wikimedia.org/w/api.php?action=query&prop=categories&cllimit=20&titles=' + encodeURIComponent(c.p.title) + '&format=json&origin=*', 7000);
          const pg = r && r.data && r.data.query && r.data.query.pages ? Object.values(r.data.query.pages)[0] : null;
          return { title: c.p.title, ok: !!pg, cats: pg ? (pg.categories || []).map((x) => x.title || '').join(' ') : '' };
        } catch (_) {
          return { title: c.p.title, ok: false, cats: '' };
        }
      }));
      const byTitle = new Map(checks.map((x) => [x.title, x]));
      candidates = candidates.filter((c) => {
        const x = byTitle.get(c.p.title);
        return !!x && x.ok && !/paintings?|illustration|drawing|artwork|engraving|sculpture|statues?/i.test(x.cats);
      });
    }
    for (const c of candidates) {
      const info = c.p.imageinfo[0];
      const thumb = safeHttpUrl(info.thumburl);
      if (!thumb) continue;
      const loaded = await imageLoads(thumb);
      if (!loaded.ok || loaded.w < 280) continue;
      const meta = info.extmetadata || {};
      const strip = (v) => cleanText(String(v && v.value ? v.value : '').replace(/<[^>]*>/g, ''));
      const artist = strip(meta.Artist).slice(0, 60);
      const lic = strip(meta.LicenseShortName);
      const fileUrl = safeHttpUrl(info.descriptionurl);
      const title = cleanText(String(c.p.title || '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' '));
      const artistHtml = artist ? (fileUrl ? `<a href="${esc(fileUrl)}" target="_blank" rel="noopener">${esc(artist)}</a>` : esc(artist)) : '';
      const parts = ['Image'];
      if (artistHtml) parts.push(artistHtml);
      if (lic) parts.push(esc(lic));
      parts.push(fileUrl ? `<a href="${esc(fileUrl)}" target="_blank" rel="noopener">Wikimedia Commons</a>` : 'Wikimedia Commons');
      return {
        url: thumb,
        alt: title ? `${word}: ${title}` : `Picture for ${word}`,
        title,
        creditHtml: parts.join(' · '),
      };
    }
    return null;
  }

  // Built-in animated visual for abstract words when no clear real-life
  // photo/animation passes the Commons guards: a gradient-orb face whose
  // expression (smile, tear, bow of thanks...) animates with CSS.
  function animatedSceneKind(model, core) {
    const hay = [core || '', (model && model.englishHint) || '', (model && model.primaryDef) || ''].join(' ').toLowerCase();
    if (/\b(thank|gratitude|grateful)\b/.test(hay)) return 'thank';
    if (/\b(sad|sorrow|regret|grief|cry|tears|unhappy|disappointed|sorry)\b/.test(hay)) return 'sad';
    if (/\b(angry|anger|mad|furious|annoyed)\b/.test(hay)) return 'angry';
    if (/\b(afraid|scared|fear|anxious|worried|nervous)\b/.test(hay)) return 'worried';
    return 'happy';
  }

  function animatedSceneHtml(kind) {
    const label = {
      happy: 'Animated smiling face showing happiness',
      sad: 'Animated sad face with a tear, showing sadness or regret',
      thank: 'Animated face bowing in thanks',
      angry: 'Animated angry face',
      worried: 'Animated worried face',
    }[kind] || 'Animated face showing the feeling';
    const mouth = (kind === 'sad' || kind === 'worried')
      ? '<path d="M46 80q14-11 28 0" stroke="#1B1233" stroke-width="5" fill="none" stroke-linecap="round"/>'
      : (kind === 'angry'
        ? '<path d="M48 78h24" stroke="#1B1233" stroke-width="5" stroke-linecap="round"/>'
        : '<path d="M45 72q15 13 30 0" stroke="#1B1233" stroke-width="5" fill="none" stroke-linecap="round"/>');
    const brows = kind === 'angry'
      ? '<path d="M34 44l14 6M86 44l-14 6" stroke="#1B1233" stroke-width="5" stroke-linecap="round"/>'
      : '';
    const tear = (kind === 'sad' || kind === 'worried')
      ? '<path class="anim-tear" d="M38 62c3 5 5 8 5 11a5 5 0 1 1-10 0c0-3 2-6 5-11Z" fill="#7DD3FC"/>'
      : '';
    const heart = (kind === 'happy' || kind === 'thank')
      ? '<path class="anim-heart" d="M96 22c2 4 7 4 7 9 0 4-4 6-7 9-3-3-7-5-7-9 0-5 5-5 7-9Z" fill="#FF7A59"/>'
      : '';
    const hands = kind === 'thank'
      ? '<g class="anim-nod"><ellipse cx="52" cy="100" rx="7" ry="12" fill="#FFD9A8" transform="rotate(18 52 100)"/><ellipse cx="68" cy="100" rx="7" ry="12" fill="#FFD9A8" transform="rotate(-18 68 100)"/></g>'
      : '';
    const nodOpen = kind === 'thank' ? '<g class="anim-nod">' : '';
    const nodClose = kind === 'thank' ? '</g>' : '';
    return `<div class="anim-scene" role="img" aria-label="${esc(label)}">
      <svg viewBox="0 0 120 120" class="anim-bob" aria-hidden="true">
        <defs><linearGradient id="sceneGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8B7CFF"/><stop offset=".55" stop-color="#FF7A59"/><stop offset="1" stop-color="#F5C451"/></linearGradient></defs>
        ${heart}
        ${nodOpen}<circle cx="60" cy="62" r="42" fill="url(#sceneGrad)"/><circle cx="60" cy="62" r="42" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="2"/>${brows}<g class="anim-eyes"><circle cx="46" cy="56" r="4.5" fill="#1B1233"/><circle cx="74" cy="56" r="4.5" fill="#1B1233"/></g>${tear}${mouth}${nodClose}
        ${hands}
      </svg>
    </div>`;
  }

  function renderPictureCard(pic, word) {
    const card = $('#pictureCard');
    if (!card) return;
    if (!pic || (!pic.url && !pic.sceneKind)) {
      const grid = card.parentElement;
      card.remove();
      if (grid && grid.classList.contains('result-grid')) grid.classList.remove('has-picture');
      return;
    }
    const body = card.querySelector('.picture-body');
    if (!body) return;
    const visual = pic.sceneKind
      ? animatedSceneHtml(pic.sceneKind)
      : `<img class="picture-img" src="${esc(pic.url)}" alt="${esc(pic.alt || `Picture for ${word}`)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
    body.innerHTML = `<figure class="picture-figure">
        ${visual}
        <figcaption class="picture-cap">
          ${pic.title ? `<span class="picture-title">${esc(pic.title)}</span>` : ''}
          <span class="picture-credit">${pic.creditHtml}</span>
        </figcaption>
      </figure>`;
  }

  // The picture loads after the result is shown. Wikipedia comes first, Wikimedia Commons after it.
  async function loadPicture(model, req) {
    if (!model || model.kind !== 'word') return;
    const word = model.text;
    const zh = model.lang === 'zh';
    // For English inflected forms (ran -> run), search pictures with the base word.
    const pictureQuery = zh ? word : (cleanText(model.englishHint || '') || word);
    try {
      const abstract = isAbstractPicture(model);
      const nounLike = /^(noun|名)/i.test(model.pos || '');
      let core = '';
      const queries = [];
      if (zh) {
        // Use the offline CC-CEDICT English gloss, so no online translation is needed.
        const en = cleanText(model.englishHint || '').replace(/[.!?;。！？]+$/, '');
        if (en && /[A-Za-z]/.test(en)) {
          core = en.replace(/^to feel\s+/i, '').replace(/^to be\s+/i, '').replace(/^to\s+/i, '').replace(/^(a|an|the)\s+/i, '').split(/[;,(]/)[0].trim();
          if (!abstract) queries.push(en);
        }
      } else {
        core = cleanText(pictureQuery);
      }
      if (abstract && core) queries.push(...abstractActionQueries(core));
      queries.push(pictureQuery);
      const mustWords = [core, pictureQuery, word];
      const tryCommons = async () => {
        for (const q of queries) {
          if (req !== state.requestId) return null;
          let f = null;
          try { f = await commonsPicture(q, word, { abstract, mustWords }); } catch (_) { f = null; }
          if (f) return f;
        }
        return null;
      };
      let found = null;
      // Abstract/emotion words: real-life action photos first (a painting of
      // a sad woman does not teach "regret"); Wikipedia lead is the fallback.
      // Concrete words: Wikipedia lead first, Commons after it, as before.
      if (abstract) {
        found = await tryCommons();
        if (req !== state.requestId) return;
      }
      if (!found) {
        try { found = await wikiLeadPicture(pictureQuery, model.lang, abstract); } catch (_) { found = null; }
        if (req !== state.requestId) return;
      }
      if (!found && !abstract && (zh || nounLike || !model.pos)) {
        found = await tryCommons();
        if (req !== state.requestId) return;
      }
      if (!found && abstract) {
        found = { sceneKind: animatedSceneKind(model, core), title: word, creditHtml: 'Animated visual · WordLens' };
      }
      renderPictureCard(found, word);
    } catch (_) {
      if (req === state.requestId) renderPictureCard(null, word);
    }
  }

  function renderSamplesBody(samples, lang, word) {
    const body = $('#samplesBody');
    if (!body) return;
    if (!samples || !samples.length) {
      body.innerHTML = '<p class="empty">No example sentences found for this word yet.</p>';
      return;
    }
    const zh = lang === 'zh';
    const hasTrans = samples.some((s) => s.translation);
    body.innerHTML = `<ol class="samples">${samples.map((s) => `<li class="sample">
        <p class="sample-text${zh ? ' zh' : ''}" lang="${zh ? 'zh-Hans' : 'en'}">${highlightWord(s.text, word)}</p>
        ${s.translation ? `<p class="sample-trans${zh ? '' : ' zh'}" lang="${zh ? 'en' : 'zh-Hans'}">${esc(s.translation)}</p>` : ''}
        ${canListen ? `<button type="button" class="sample-listen" data-speak="${esc(s.text)}" data-lang="${lang}" aria-label="Listen to ${esc(s.text)}">${SPEAKER_SVG}<span>Hear it</span></button>` : ''}
      </li>`).join('')}</ol>
      <p class="fine">Standard examples showing natural, everyday usage. Use Hear it to listen.${hasTrans ? ' Translations are machine made.' : ''} Examples from <a href="https://tatoeba.org" target="_blank" rel="noopener">Tatoeba</a> (CC BY 2.0 FR).</p>`;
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
    if (words.length < 4 || words.length > 25) return null;
    if (!/[.!?]["'”’)]*$/.test(t)) return null;
    if (/\d|https?:|www\./i.test(t)) return null;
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
    return oxford * 3 + known * 2 - unknown * 8 - Math.abs(words.length - 10) * 1.2 - Math.max(0, avgLen - 5.2) * 6 - proper * 4;
  }

  function scoreChineseSentence(text, target, dict) {
    const t = cleanText(text);
    const chars = [...t].filter((c) => /[\u3400-\u9FFF]/.test(c));
    if (chars.length < 5 || chars.length > 40) return null;
    if (!/[。！？…]["'”’」』)]*$/.test(t)) return null;
    let rare = 0;
    if (dict) {
      for (const ch of chars) {
        if (!Object.prototype.hasOwnProperty.call(dict, ch) && !String(target).includes(ch)) rare += 1;
      }
      if (rare > 2) return null;
    }
    return 20 - Math.abs(chars.length - 12) - rare * 8;
  }

  function scoreSampleSentence(text, lang, word, dict) {
    return lang === 'zh' ? scoreChineseSentence(text, word, dict) : scoreEnglishSentence(text, word, dict);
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
      try {
        const url = 'https://api.tatoeba.org/unstable/sentences?lang=' + (zh ? 'cmn' : 'eng') +
          '&q=' + encodeURIComponent(word) + '&sort=relevance&limit=50';
        const res = await fetchJSON(url, 8000);
        const list = res && res.data && Array.isArray(res.data.data) ? res.data.data : [];
        for (const row of list) {
          const raw = cleanText(row && row.text);
          if (!raw) continue;
          const text = zh ? toSimplified(raw) : raw;
          if (zh) {
            if (!text.includes(word) || text.length < 3 || text.length > 70) continue;
          } else {
            if (text.length < 6 || text.length > 140) continue;
            const reWord = new RegExp('(^|[^A-Za-z])' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:s|es|d|ed|ing|ful)?([^A-Za-z]|$)', 'i');
            if (!reWord.test(text)) continue;
          }
          pushPool(text);
        }
      } catch (_) { /* Tatoeba is optional: keep dictionary examples. */ }
      if (req !== state.requestId) return;
      let dict = null;
      try { dict = zh ? await loadZhDict() : await loadEnDict(); } catch (_) { dict = null; }
      if (req !== state.requestId) return;
      const scored = pool
        .map((text, idx) => {
          const base = scoreSampleSentence(text, lang, word, dict);
          return { text, idx, score: base === null ? null : base + (idx < dictExampleCount ? 6 : 0) };
        })
        .filter((s) => s.score !== null)
        .sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
      // If ranking filtered everything out (rare words), fall back to
      // the first complete sentences in relevance order.
      const picked = scored.length
        ? scored.slice(0, 4).map((s) => s.text)
        : pool.filter((text) => isCompleteSample(text, lang)).slice(0, 4);
      const samples = picked.map((text) => ({ text, translation: null }));
      // Examples load without translations (offline dictionaries carry none).
      state.samples = { model, samples, lang, word, zh };
      renderSamplesBody(samples, lang, word);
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
          html: `<p class="chips-hint">Tap a word to see its definition, picture, voice, and usage map.</p>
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
          html: `<p class="plain-main ${zh ? 'zh' : ''}" lang="${zh ? 'zh-Hans' : 'en'}">${esc(m.plainMain)}</p>
            ${extra}
            <p class="fine">${esc(m.plainNote || 'Built from the dictionary definition with simple wording rules. It is not an official entry.')}</p>`,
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
    const isWord = m.kind === 'word';
    const picture = isWord ? renderPictureShell() : '';
    const map = renderMapCard(m);

    const foot = `<div class="result-foot">
        <button type="button" class="ghost-btn" data-action="new-search">${UP_SVG} Look up another word</button>
      </div>`;
    const pinyinBanner = (m.pinyinCandidates && m.pinyinCandidates.length)
      ? `<div class="pinyin-banner" role="status"><span class="pinyin-label">Pinyin “${esc(m.pinyinFor || '')}” →</span>${m.pinyinCandidates.map((w) => `<button type="button" class="pinyin-chip" data-pinyin="${esc(w)}" lang="zh-Hans">${esc(w)}</button>`).join('')}</div>`
      : '';
    resultEl.innerHTML = `${pinyinBanner}<div class="result-grid${isWord ? ' has-picture' : ''}">${hero}${picture}${map}</div>${foot}`;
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
    statusEl.innerHTML = `<div class="status-card error" role="alert">
      <span class="status-icon" aria-hidden="true">${missing ? '?' : '!'}</span>
      <div>
        <p class="status-title">${title}</p>
        <p class="status-text">${text}</p>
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
    loadPicture(model, req);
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
          const e = {
            term: cleanText(x.term),
            lang: x.lang === 'zh' ? 'zh' : 'en',
            kind: x.kind === 'sentence' ? 'sentence' : 'word',
            pos: typeof x.pos === 'string' ? x.pos : '',
            meaning: typeof x.meaning === 'string' ? cleanText(x.meaning) : '',
            at: Number(x.at) || 0,
            answer: typeof x.answer === 'string' ? cleanText(x.answer).slice(0, 180) : '',
            answerLang: (x.answerLang === 'zh' || x.answerLang === 'en') ? x.answerLang : '',
            detail: typeof x.detail === 'string' ? cleanText(x.detail).slice(0, 180) : '',
            phon: typeof x.phon === 'string' ? cleanText(x.phon).slice(0, 120) : '',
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
    if (!savedList) return;
    if (!has) {
      savedList.innerHTML = '<li class="saved-item saved-empty">No saved words yet. Look up a word and it will be saved here for later — then tap Play to quiz yourself.</li>';
      return;
    }
    savedList.innerHTML = list.map((x) => {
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
     Review game (gamified recall of saved words)
     Modes: multiple choice, flashcards, timed matching.
     Scheduling: simple spaced repetition (Leitner boxes).
     Rewards: XP, levels, daily streak — kept in localStorage.
     ============================================================ */
  const QUIZ_KEY = 'wordlens.quiz.v1';
  const SRS_INTERVALS_MS = [0, 86400000, 3 * 86400000, 7 * 86400000, 14 * 86400000, 30 * 86400000];
  const XP_LEVELS = [0, 100, 250, 500, 900, 1400, 2100, 3000, 4200, 5800];
  const quizState = {
    mode: 'mcq', screen: 'home', summaryMode: '',
    queue: [], idx: 0, choices: [], locked: false, picked: '', lastXp: 0, flipped: false,
    correct: 0, answered: 0, combo: 0, bestCombo: 0, earned: 0, missed: [],
    summaryTime: 0, summaryBonus: 0, match: null, timerId: null,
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
    quizState.mode = (mode === 'flash' || mode === 'match') ? mode : 'mcq';
    quizState.screen = 'play';
    quizState.idx = 0; quizState.correct = 0; quizState.answered = 0;
    quizState.combo = 0; quizState.bestCombo = 0; quizState.earned = 0;
    quizState.missed = []; quizState.flipped = false; quizState.locked = false;
    quizState.picked = ''; quizState.lastXp = 0; quizState.summaryTime = 0; quizState.summaryBonus = 0;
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

  function renderQuizSummary() {
    const mode = quizState.summaryMode || quizState.mode;
    const modeName = mode === 'flash' ? 'Flashcards' : (mode === 'match' ? 'Matching' : 'Multiple choice');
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
    if (!eligCount) {
      return savedCount
        ? '<p class="empty">Your saved words cannot be quizzed yet. Sentences join the quiz once one of their words is found in the offline dictionary; single words are quizzable right away.</p>'
        : `<p class="empty">Nothing to review yet. Look up a word or sentence above — every successful lookup is saved here for later.</p><button type="button" class="btn-go" data-quiz-focus>Look up a word</button>`;
    }
    const desc = {
      mcq: 'See a saved word and pick its meaning. Correct answers build a combo for bonus XP; missed words come back sooner.',
      flash: 'Flip each card, say the meaning in your head, then grade yourself honestly. “Got it” moves the word later; “Missed it” brings it back soon.',
      match: 'Match each word to its meaning against the clock. Clean pairs earn more XP than pairs found after a miss.',
    }[mode] || '';
    const label = { mcq: 'Multiple choice', flash: 'Flashcards', match: 'Matching' }[mode] || 'Review';
    const needMore = mode !== 'flash' && eligCount < 2;
    const sentenceNote = sentenceNoAnswer ? ` ${sentenceNoAnswer} saved sentence${sentenceNoAnswer === 1 ? '' : 's'} without a dictionary word yet ${sentenceNoAnswer === 1 ? 'is' : 'are'} not quizzable.` : '';
    return `<div class="quiz-intro">
      <p>${esc(desc)}</p>
      <p class="fine">${eligCount} quizzable saved entr${eligCount === 1 ? 'y' : 'ies'} · ${dueCount} due for review.${sentenceNote}</p>
      ${needMore
        ? '<p class="fine">Save at least 2 quizzable words to play this mode (flashcards work with one).</p>'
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
    const tabs = [['mcq', 'Multiple choice'], ['flash', 'Flashcards'], ['match', 'Matching']]
      .map(([k, label]) => `<button type="button" class="quiz-tab${quizState.mode === k ? ' is-active' : ''}" data-quiz-tab="${k}" aria-pressed="${quizState.mode === k}">${label}</button>`)
      .join('');
    const levelNote = lp.next === null ? 'Top level reached.' : `${lp.next - (p.xp || 0)} XP to level ${lp.level + 1}`;
    let body = '';
    if (quizState.screen === 'play') {
      body = quizState.mode === 'flash' ? renderFlashPlay() : (quizState.mode === 'match' ? renderMatchPlay() : renderMcqPlay());
    } else if (quizState.screen === 'summary') {
      body = renderQuizSummary();
    } else {
      body = renderQuizIntro(quizState.mode, elig.length, dueCount, list.length, sentenceNoAnswer);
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
    if (pinyinBarEl) pinyinBarEl.hidden = true;
    if (engBarEl) engBarEl.hidden = true;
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
      if (!model) model = lang === 'zh' ? await buildChinese(text) : await buildEnglish(text);
      if (req !== state.requestId) return;
      state.current = model;
      render(model, opts.moveFocus !== false);
      syncUrl(convertedText);
      saveToSaved(model);
      if (model.kind === 'sentence') enrichSentenceQuiz(model);
      loadSamples(model, req);
      loadPicture(model, req);
    } catch (err) {
      if (req !== state.requestId) return;
      state.onlineTerm = text;
      showError(err, { lang, text });
      syncUrl(text);
    }
  }

  /* ============================================================
     Controls
     ============================================================ */
  function storedLangPref() {
    try { return localStorage.getItem('wordlens.lang.v1') === 'zh' ? 'zh' : 'en'; } catch (_) { return 'en'; }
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
