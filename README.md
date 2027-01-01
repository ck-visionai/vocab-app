# WordLens

A small mobile-ready web app for English and Chinese learners.

Type a word or a sentence. Dictionary lookups are **offline-first**: ECDICT for English and CC-CEDICT for Chinese, shipped with the app. Chinese lookup is offline-only (CC-CEDICT is the single source, and its glosses are already Singapore-aware, e.g. 德士 “taxi (Singapore, Malaysia)”, 组屋 “HDB flats”). A missing English word can optionally be checked, on tap only, against a community Wiktionary dictionary (freedictionaryapi.com) that puts British/Singapore senses first, with a link to the authoritative British entry at Oxford Learner's. Every successful lookup is saved in the browser, and the **Review game** quizzes those saved words so they stick.

The result page has two parts: the **word card** (word, badges, pronunciation, and voice controls) and the **visual usage map**. The map holds all the learning content, so no definition is shown twice:

1. **In simple words** (step 01) — built from the dictionary definition with simple wording rules. English words also show the ECDICT Chinese translation (中文).
2. **Dictionary definition** (step 02) — from the offline ECDICT file (English) or the offline CC-CEDICT file (Chinese, with pinyin and English glosses). Chinese pinyin is shown with tone marks; polyphonic words list each reading.
3. **How it is used** (step 03) — up to 4 fuller example sentences using the word, with the word highlighted, a short **Situation** note under each (question, personal voice, formal wording, explaining a reason, describing events…) showing where it fits in conversation, comprehension passages or composition, and a **Hear it** button for each sentence. Examples are ranked for length and common vocabulary and de-duplicated so the four show different situations; phrase queries matched to the word's part of speech (e.g. “the importance”, “importance of”, “to regret”) supplement the single-word Tatoeba search so composition-ready sentences containing the exact word are found. Examples come from the free Tatoeba sentence corpus (`api.tatoeba.org`, no key). Example translations are not in the offline files and are not fetched.

For a sentence lookup the map has two steps: **What it means** and **Look up a word from this sentence** (tappable word chips). Full sentence translation is not in the offline dictionaries, so **What it means** explains that and points to the word chips.

- **Chinese sentence word chips** come from a small segmenter in `vendor/zh-seg.js`. It uses forward maximum matching with a compact dictionary of about 5,150 common 2-4 character words (the 5,000 most frequent words from the jieba dictionary, MIT, plus common everyday words). Unknown characters fall back to single characters. Function words (like 的, 了, 是, 我们) and numbers are left out. It shows up to 6 words. Input is converted to simplified Chinese first. Tapping a chip looks up that word.
- **Listen** — plays spoken audio of the exact word or sentence shown. Chinese words use the Youdao dictionary voice; English words and sentences use the Google Translate TTS voice. If both audio sources fail (for example offline), the browser's built-in voice is used. Speed chips: 0.6×, 0.8×, 1×. (This is voice playback only; no translation or dictionary data comes from Google.)
- **Saved words** — every successful lookup is saved in this browser for later review. The Saved words section lists them newest first, with the language, word type, and a short meaning. The Eng/中文 toggle filters the list to that language only, and a search box in the Saved tab narrows it by word or meaning. A saved entry's language follows its term's script (older misclassified entries are corrected on load). **Print / Download** in the Saved header opens an export sheet: choose English only / 中文 only / Both, tick which words to include (select-all/none per language, respecting the current search filter), toggle meaning/pronunciation/word-type and list vs two-column layout, then download a Word (.doc) file or print/save as PDF from the same styled sheet. Tap an entry to look it up again, use the bin button to remove one entry, or use **Clear all** (tap it twice to confirm). A **Saved** button with a count in the top bar jumps to the list. The list is kept in `localStorage` under `wordlens.saved.v1` and holds up to 500 entries; searching the same word again moves it to the top and refreshes its meaning.
- **Review game** — the **Review game** button in the top bar opens gamified recall practice over the saved words (see "Review game" below).
- **Attributions** — the top-bar **About & sources** button reveals the footer sources text, which carries an **Attributions** button. It opens a dialog that cites ECDICT (MIT), CC-CEDICT (CC BY-SA 4.0, MDBG), the tap-only online English dictionary (freedictionaryapi.com, Wiktionary-derived, CC BY-SA; authoritative British entries at Oxford Learner's), and the other online services still used for examples and voice (Tatoeba, Youdao/Google TTS, Google Fonts).

## Offline dictionary data

Raw source data goes in `scripts/data/` (gitignored and never uploaded). The app uses the generated files in `public/data/`:

| File | Source | License | Output |
| --- | --- | --- | --- |
| `scripts/data/ecdict.csv` | [ECDICT](https://github.com/skywind3000/ECDICT) | MIT | `public/data/en_dict.json` |
| `scripts/data/cedict_ts.u8` | [CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) | CC BY-SA 4.0 | `public/data/zh_dict.json` |
| `scripts/data/lemma.en.txt` | [ECDICT lemma map](https://raw.githubusercontent.com/skywind3000/ECDICT/master/lemma.en.txt) | MIT | `public/data/en_forms.json` |

Download and build:

```bash
cd vocab-app
mkdir -p scripts/data
curl -sSL -o scripts/data/cedict_ts.u8.gz https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz
gunzip -f scripts/data/cedict_ts.u8.gz
curl -sSL -o scripts/data/ecdict.csv https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv
curl -sSL -o scripts/data/lemma.en.txt https://raw.githubusercontent.com/skywind3000/ECDICT/master/lemma.en.txt
npm run build:dict        # runs: python3 scripts/build_dictionaries.py
```

`scripts/build_dictionaries.py` (Python 3 standard library only) does three jobs:

- **English (`en_dict.json`)**: keeps an ECDICT row only if `oxford == "1"`, or `bnc` is a positive integer <= 30000, or `frq` is a positive integer <= 30000. Rows with empty/0 `bnc` and `frq` are skipped unless `oxford == "1"`. Keys are lowercase. Each entry is compact JSON: `{ "p": phonetic, "d": definition, "t": translation, "pos": pos, "o": oxford_flag (1/0), "b": bnc_int, "f": frq_int, "ex": exchange }`.
- **English word forms (`en_forms.json`)**: builds the form-to-base map from `lemma.en.txt` as described above.
- **Chinese (`zh_dict.json`)**: parses CC-CEDICT lines `traditional simplified [pinyin] /meaning/meaning/`, skips `#` comments, and keys strictly by the simplified headword (so traditional-only duplicate keys are not stored). Entries with the same simplified word and pinyin are merged with duplicate meanings removed; different readings stay separate: `{ "simplified_word": [ { "py": "pinyin", "def": ["meaning 1", "…"] } ] }`. `CL:` classifier notes are dropped.

The script prints before/after counts, output file sizes, and sample entries for each file. Current output: about 35,300 English entries (~8.5 MB), about 32,000 inflected English forms (~0.7 MB), and about 121,900 simplified Chinese entries (~11.1 MB). The app loads each JSON file on demand (English or Chinese), only on the first word lookup for that language; `en_forms.json` loads only when an English word is not in `en_dict.json`. `npm run build` copies `public/data/*.json` to `dist/data/*.json`, so the app fetches `data/en_dict.json`, `data/en_forms.json`, and `data/zh_dict.json`.

- **English inflected forms (`en_forms.json`)**: `lemma.en.txt` lines `lemma/rank -> form1,form2,...` are reversed into `{ "ran": "run", "went": "go", ... }`. Only simple lowercase letter forms are kept, only when the base word is in `en_dict.json` and the form itself is not in `en_dict.json` (so words like “saw” or “better” keep their own entry). When two base words share a form, the more common base word wins. On a missing English word, the app looks up the base word offline and shows a **Base form: run** note under the word. Sample sentences are searched and scored with the base word.

## Offline-first dictionaries + tap-only online English check

Core sources are the two offline files: ECDICT (English) and CC-CEDICT (Chinese). Chinese lookup is offline-only — CC-CEDICT is the single Chinese source (online MDBG is the same dataset), and its glosses include Singapore senses such as 德士 "(Singapore, Malaysia) taxi" and 组屋 "HDB flats, public apartment flats (in Singapore and Malaysia)". Full-sentence translation is not offered (sentences are broken into tappable word chips instead).

For English only, a missing word (or "More senses online" on a hit) can be checked **on tap** against freedictionaryapi.com, which serves Wiktionary-derived data (CC BY-SA 4.0, community-edited — not a learner dictionary). British filtering is applied client-side: senses tagged Singapore/Singlish rank first, then senses tagged British/UK, then the rest (stable order otherwise), each shown with its badge; the Received Pronunciation IPA is preferred when present. Every English result also links to the free authoritative entry at Oxford Learner's Dictionaries (`oxfordlearnersdictionaries.com/definition/english/<word>`, spaces hyphenated). There is no machine-translation call anywhere in the code. The services that still run automatically after a result are only for example sentences (Tatoeba) and spoken audio (Youdao/Google TTS). The bundled OpenCC converter was removed earlier; the small `vendor/t2s-map.js` character map still converts traditional input to simplified Chinese.

Refresh the offline data by re-downloading and rebuilding (see "Offline dictionary data" above; the December 2026 CC-CEDICT release parses to 125,680 lines / 121,902 unique simplified keys in this build — the headline entry count includes traditional variants that merge). Note some compositional phrases such as 小贩中心 are still not entries; they resolve via their word chips (小贩 + 中心). The 中文 mode has a built-in Hanyu Pinyin input so students can type Chinese without a Chinese keyboard: as they type pinyin (tones optional, `v` types ü, spaces optional), 汉字 candidates appear under the search box from `data/zh_pinyin.json` (toneless pinyin → candidate words with glosses, built by `scripts/build_dictionaries.py` and fetched on demand), each with tone-mark pinyin and a short English gloss from CC-CEDICT, ranked most-common-first by jieba word frequencies (MIT, credited in Attributions) with vulgar words excluded from suggestions. Tap a candidate, or use Space/1–5/arrows/Enter; choosing keeps any remaining letters pending so sentences can be built word by word, and Search runs on Look up/Enter only when no pinyin is pending. Characters typed by the device's own Chinese keyboard are accepted as-is. The common learner slip `kai xing` still resolves to 开心 via an -ng/-n variant. In Eng mode, word suggestions from `data/en_suggest.json` (ECDICT frequency order) appear from the second letter.

## Review game (gamification)

The top-bar **Review game** button opens practice over the words in **Saved words** — nothing else is quizzed. Direction is mixed by saved language: an English word asks for its Chinese meaning, a Chinese word asks for its English gloss. Saved sentences are quizzed too: after a sentence lookup, the first word in the sentence that exists in the offline dictionary becomes the question ("In this sentence, what does *run* mean?"). A sentence with no dictionary word yet stays in the saved list but is not quizzable. Entries saved by older versions get a quiz answer derived from their stored meaning.

Four modes — the first three quiz the saved pool; Scrabble is a full board game against the computer using the offline dictionary:

- **Multiple choice** — pick the right meaning from up to 4 choices (distractors come from other saved words, preferring the same language/direction). 10 words per round, due words first. Correct: 10 XP, plus a combo bonus of +2 XP per consecutive correct answer (max +10). Wrong answers reset the combo and show the correct answer.
- **Flashcards** — flip one card at a time (up to 20 due words), say the meaning in your head, then grade yourself: **Got it** (+5 XP) or **Missed it** (0 XP).
- **Matching** — 6 words matched to their meanings against the clock. A clean pair earns 8 XP, a pair found after a miss 4 XP, plus a speed bonus of up to +30 XP for finishing quickly.
- **Scrabble** — the classic Hasbro-style board game on a 15×15 board: standard letter distribution and point values, premium squares (double/triple letter and word), a 7-tile rack and tile bag, and a 50-point bingo for using all seven tiles. Tap rack tiles in order to stage a word, tap the board square where it starts, choose Across/Down, and confirm; placements are validated against the offline ECDICT dictionary (including all crossing words). Exchange tiles or pass when stuck. The computer draws from the same bag and answers with its own dictionary-validated plays. The game ends when the bag empties and a rack runs out (remaining tile values are settled) or after six scoreless turns. Your word points also earn XP. Difficulty (chosen on the mode's intro screen and remembered): **Easy** — the computer plays short, low-scoring words and sometimes overlooks its turn; **Hard** (default) — the computer plays its best-scoring move; **Expert** — the computer searches longer words and prefers premium squares.

Scheduling is simple spaced repetition (Leitner boxes), stored per saved entry (`qBox`, `qDue`, `qReps`, `qHits`, `qMiss` in `wordlens.saved.v1`):

- A correct/flashcard-"Got it"/clean-match answer moves the word one box up; its next due date is 1, 3, 7, 14, or 30 days later (boxes 1–5). Box 4+ shows as **Mastered** in the saved list.
- A wrong answer resets the word to box 0, due again immediately (from the next round on), so missed words return sooner. The saved list badges entries as **Review due** / **In review** / **Mastered**.
- Round queues list due words first (oldest due first), then the rest by lowest box. Looking a word up again refreshes its saved meaning but keeps its quiz progress.

Rewards are kept separately in `localStorage` under `wordlens.quiz.v1` and survive clearing the saved list: total XP, answered/hits, rounds played, and a daily streak (local calendar day; practicing yesterday keeps the streak alive, a gap resets it to 1). Levels start at XP thresholds 0, 100, 250, 500, 900, 1400, 2100, 3000, 4200, 5800. Each round ends with a summary (score, accuracy, XP earned, missed words as tappable look-up chips). Nothing about the review game leaves the browser.

Saved entries additionally store the quiz material alongside the display fields: `answer` + `answerLang` (the correct choice), `detail` (the other-language definition or pinyin shown after answering), `phon` (pronunciation), and `quizWord` (the sentence word a sentence entry is quizzed on).

## Run

No build step is needed to run the app: the generated data files are already in `public/data/`. The app is plain modern JavaScript (ES2022) and a small Node.js server serves it with security headers and maps `/data/*` to `public/data/*`.

```bash
cd vocab-app
npm start            # runs: node server.mjs -> http://localhost:8000
```

Use `PORT=8080 npm start` to change the port. Requires Node.js 22 or newer. To open it on a phone on the same Wi-Fi: `HOST=0.0.0.0 npm start`, then open `http://<your-computer-ip>:8000` (private networks only).

Open the URL in Chrome, Edge, or Safari. Voice playback uses online text-to-speech audio, so it needs an internet connection. If that audio is unavailable, the app falls back to the browser's built-in speech synthesis.

## Security

- **Security headers** (from `server.mjs`): `Content-Security-Policy` (the app itself, Google Fonts, the tap-only freedictionaryapi.com English dictionary check, Tatoeba; media from Youdao and Google TTS; images are same-origin/data only), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`.
- **No secrets in the app.** All remaining online services are free and keyless.
- **Output escaping.** Every dictionary string and translation is HTML-escaped before it is shown.
- **Path safety.** The server refuses directory traversal, dotfiles, `server.mjs`, and `package.json`. Raw `scripts/data/` is never served.
- **External links** use `rel="noopener"`.

You can deep-link a lookup: `http://localhost:8000/?q=serendipity`. The address bar updates after each lookup. Inflected English words such as `ran`, `went`, `studies`, `built`, and `largest` resolve offline to their base words.

## Layout and UX

- Mobile first: one column, 44px or larger tap targets on touch screens, safe-area padding, no horizontal scroll. The search box and a sticky header stay easy to reach. The large **Eng / 中文** switch above the search box (mirrored in the top bar) sets the input language; the choice is remembered (`wordlens.lang.v1`) and switching never erases typed text. If the search box still holds a word from the other language when you switch (e.g. “importance” typed in Eng mode, then 中文 is tapped), a prompt bar under the search box offers that word’s translation from the offline dictionaries (“importance” in 中文： 重要性 …) as tappable chips; tapping one loads the translated word’s entry. The reverse (中文 word → English gloss) works the same way.
- Theme: "Midnight Gold" student-luxe — deep plum background, aurora violet/coral/gold gradients, glass cards, floating EN/ZH word chips and a gradient orb mascot in the hero (in-flow strip on phones, fixed side slots on wide desktops ≥1240px, hidden at tablet widths where they would collide with the headline), gold-gradient headline, and confetti bursts on correct quiz answers (all disabled under `prefers-reduced-motion`).
- Navigation: one task per screen — **Search** (lookup + result, with a 3-step guide on the landing view), **Saved** (reference list), and **Play** (Review game) — switched by the bottom tab bar; only one view is visible at a time. Saved items and quiz "missed word" chips jump back to Search to show the result.
- Tablet (760px and wider): the word card splits into word (left) and voice controls (right). The saved words list uses two columns.
- Desktop (1000px and wider): the visual usage map stays a vertical step timeline, centred and capped at a readable width.
- Keyboard: press `/` to jump to the search box. Press `Esc` to clear it. Press `Enter` to look up. The Attributions dialog closes with `Esc`, its close button, or a backdrop click.
- Loading shows a placeholder skeleton card, so the page does not jump when the result arrives.
- Motion is reduced when the OS asks for reduced motion. Hover effects only run on devices with a mouse.

## Install on a phone (PWA)

WordLens is an installable Progressive Web App. On Android Chrome, open the live site and tap install (bottom prompt, the in-app Install banner, or ⋮ menu → Install app / Add to Home screen); on iPhone Safari the in-app banner points to Share → Add to Home Screen. The service worker (`sw.js`) caches the app shell on install and each dictionary file after its first online use, so lookups keep working fully offline afterwards. Saved words stay in that browser profile's storage — use Saved → Print / Download to back them up. The build stamps `CACHE_VERSION` in the deployed `sw.js` from a hash of the shell files and dictionary data, so deploys never need a manual cache bump.

### Optional: Play Store app (Trusted Web Activity)

For a Play Store listing, wrap the PWA with Bubblewrap (needs JDK + Android SDK + a Play Console account):

1. Create a signing key and keep it safe (losing it means a new listing): `keytool -genkeypair -keystore wordlens-release.keystore -alias wordlens -keyalg RSA -keysize 2048 -validity 10000`, then get its SHA-256: `keytool -list -v -keystore wordlens-release.keystore`.
2. Put that fingerprint in `.well-known/assetlinks.json` (package `com.wordlens.app`) and deploy, so `https://wordlens-9qt.pages.dev/.well-known/assetlinks.json` serves it (the build already copies `.well-known/` into `dist/`).
3. `npx @bubblewrap/cli init --manifest https://wordlens-9qt.pages.dev/manifest.webmanifest` (keep package name `com.wordlens.app`), then `npx @bubblewrap/cli build` to produce the signed `.aab` for Play upload (and a sideloadable `.apk`).
4. Upload the `.aab` in Play Console. Never commit the keystore or its passwords to git.

## Hosting

The app is static files: `dist/` (built by `npm run build`). Any static host works. Use an HTTPS address.

- **Cloudflare Pages:** `npm run deploy` builds `dist/` and uploads it to the Pages project `wordlens` (`wrangler pages deploy dist --project-name wordlens --branch main --commit-dirty=true`). `_headers` is applied automatically.
- **Netlify / Vercel / GitHub Pages:** upload the contents of `dist/`. Netlify reads `_headers`; the page also has a CSP meta tag.
- `npm run build` copies `index.html`, `404.html`, `styles.css`, `app.js`, `favicon.svg`, `_headers`, `manifest.webmanifest`, `sw.js` (with its `CACHE_VERSION` stamped from a hash of the shell files and dictionary data), `vendor/` (segmenter + character map), `icons/`, `.well-known/` (Android asset links), and `public/data/` → `dist/data/`. `server.mjs`, `package.json`, `scripts/`, and raw `scripts/data/` are not uploaded.
- Live site: **https://wordlens-9qt.pages.dev**.

## Notes

- Simplified Chinese display: input is converted to simplified with a small character map (`vendor/t2s-map.js`, about 20 KB). CC-CEDICT is keyed by simplified headwords, so lookups use simplified text directly.
- Chinese pinyin comes from CC-CEDICT's numbered pinyin and is shown with tone marks in the app (`xue2 xi2` → `xué xí`). Polyphonic characters (多音字) show each reading as its own definition group.
- Example sentences come from Tatoeba (`api.tatoeba.org`). They load after the result is shown, without translations (the offline dictionaries carry none). If Tatoeba has no examples, the step says so.
- Spoken audio comes from Youdao (`dict.youdao.com/dictvoice`) and Google Translate TTS (`translate_tts`), both keyless. The app requests audio for the exact text shown on the card. If both fail, the browser's built-in voice speaks the same text, with a Mandarin voice preferred for Chinese and an English voice for English.
- Saved words are stored only in the browser (`localStorage`), newest first, and are not sent anywhere. The list survives page reloads and browser restarts on the same device and browser profile.
- The plain explanation is a study aid generated by rules, not by a human editor.
