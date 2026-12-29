#!/usr/bin/env python3
"""Build the offline dictionary files for WordLens.

Inputs (raw data, kept out of the client bundle and git):
  scripts/data/ecdict.csv       ECDICT (MIT), https://github.com/skywind3000/ECDICT
  scripts/data/lemma.en.txt     ECDICT lemma list (MIT), https://raw.githubusercontent.com/skywind3000/ECDICT/master/lemma.en.txt
  scripts/data/cedict_ts.u8     CC-CEDICT (CC BY-SA 4.0, MDBG), https://www.mdbg.net/chinese/dictionary?page=cc-cedict

Outputs (shipped with the static app, served at /data/):
  public/data/en_dict.json      Filtered English dictionary
  public/data/en_forms.json     Inflected English forms -> base word (lemmas in en_dict.json)
  public/data/zh_dict.json      Simplified Chinese dictionary with pinyin and English glosses
  public/data/zh_pinyin.json    Toneless pinyin -> [[simplified word, numbered pinyin, English gloss], ...]
                                ranked by jieba word frequency (MIT), vulgar entries excluded;
                                lets the app turn typed pinyin such as "kai xing" into 开心
  public/data/en_suggest.json   English words sorted by ECDICT frequency rank (for typing suggestions)

Usage:
  python3 scripts/build_dictionaries.py
"""
from __future__ import annotations

import csv
import json
import re
import sys
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "scripts" / "data"
OUT_DIR = ROOT / "public" / "data"

ECDICT_CSV = DATA_DIR / "ecdict.csv"
LEMMA_TXT = DATA_DIR / "lemma.en.txt"
CEDICT_TXT = DATA_DIR / "cedict_ts.u8"
EN_OUT = OUT_DIR / "en_dict.json"
EN_FORMS_OUT = OUT_DIR / "en_forms.json"
ZH_OUT = OUT_DIR / "zh_dict.json"
ZH_PINYIN_OUT = OUT_DIR / "zh_pinyin.json"
EN_SUGGEST_OUT = OUT_DIR / "en_suggest.json"
JIEBA_TXT = DATA_DIR / "jieba_dict.txt"
ZHSEG_JS = ROOT / "vendor" / "zh-seg.js"

# ECDICT filter limits.
MAX_RANK = 30000

CEDICT_RE = re.compile(r"^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+/(.+)/\s*$")
LEMMA_RE = re.compile(r"^([^/]+)/(\d+)\s*->\s*(.+)$")
LINE_BREAK_RE = re.compile(r"\\n|\r?\n")


def parse_int(value: str | None) -> int:
    try:
        n = int(str(value or "").strip())
        return n if n > 0 else 0
    except ValueError:
        return 0


def build_en_dict() -> dict[str, dict[str, object]]:
    if not ECDICT_CSV.exists():
        sys.exit(f"Missing input: {ECDICT_CSV}\nDownload it from https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv")

    rows_read = 0
    kept = 0
    skipped = 0
    oxford_kept = 0
    rank_kept = 0
    duplicates = 0
    entries: dict[str, dict[str, object]] = {}

    with ECDICT_CSV.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            rows_read += 1
            raw_word = (row.get("word") or "").strip()
            if not raw_word:
                skipped += 1
                continue
            key = raw_word.lower()
            oxford = (row.get("oxford") or "").strip() == "1"
            bnc = parse_int(row.get("bnc"))
            frq = parse_int(row.get("frq"))

            # Keep only common words: Oxford 3000, or BNC / COCA frequency rank <= 30000.
            in_bnc = 0 < bnc <= MAX_RANK
            in_frq = 0 < frq <= MAX_RANK
            if not (oxford or in_bnc or in_frq):
                skipped += 1
                continue
            if not oxford and bnc == 0 and frq == 0:
                skipped += 1
                continue

            entry = {
                "p": (row.get("phonetic") or "").strip(),
                "d": (row.get("definition") or "").strip(),
                "t": (row.get("translation") or "").strip(),
                "pos": (row.get("pos") or "").strip(),
                "o": 1 if oxford else 0,
                "b": bnc,
                "f": frq,
                "ex": (row.get("exchange") or "").strip(),
            }

            old = entries.get(key)
            if old is not None:
                duplicates += 1
                # Prefer the more common / richer row for the same lowercase key.
                old_rank = min(old["b"] or 10**9, old["f"] or 10**9)
                new_rank = min(bnc or 10**9, frq or 10**9)
                if (old["o"], -old_rank, -len(str(old["d"]))) >= (entry["o"], -new_rank, -len(str(entry["d"]))):
                    continue
            entries[key] = entry
            if oxford:
                oxford_kept += 1
            else:
                rank_kept += 1

    kept = len(entries)
    ordered = OrderedDict(sorted(entries.items(), key=lambda kv: kv[0]))
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with EN_OUT.open("w", encoding="utf-8") as fh:
        json.dump(ordered, fh, ensure_ascii=False, separators=(",", ":"))

    print("=== en_dict.json (ECDICT) ===")
    print(f"Rows read:            {rows_read}")
    print(f"Rows skipped:         {skipped}")
    print(f"Entries kept:         {kept}  (Oxford: {oxford_kept}, rank only: {rank_kept})")
    print(f"Duplicate keys merged:{duplicates}")
    print(f"Output:               {EN_OUT.relative_to(ROOT)}  ({EN_OUT.stat().st_size:,} bytes)")
    print("Sample entries:")
    for key in ("apple", "study", "serendipity"):
        if key in ordered:
            print(f"  {key}: {json.dumps(ordered[key], ensure_ascii=False)[:400]}")
        else:
            print(f"  {key}: (not in filtered set)")
    return ordered


def build_en_forms(entries: dict[str, dict[str, object]]) -> None:
    if not LEMMA_TXT.exists():
        sys.exit(f"Missing input: {LEMMA_TXT}\nDownload it from https://raw.githubusercontent.com/skywind3000/ECDICT/master/lemma.en.txt")

    lines_read = 0
    comments = 0
    bad_lines = 0
    skipped_punct = 0
    lemma_not_kept = 0
    form_already_kept = 0
    candidates: dict[str, tuple[int, str]] = {}

    with LEMMA_TXT.open("r", encoding="utf-8") as fh:
        for line in fh:
            lines_read += 1
            s = line.strip()
            if not s:
                continue
            if s.startswith(";"):
                comments += 1
                continue
            m = LEMMA_RE.match(s)
            if not m:
                bad_lines += 1
                continue
            lemma = m.group(1).strip().lower()
            rank = parse_int(m.group(2))
            # Keep simple words only (letters, lowercase). Phrases, hyphens and apostrophes are skipped.
            if len(lemma) < 2 or not lemma.isalpha() or not lemma.isascii():
                skipped_punct += 1
                continue
            if lemma not in entries:
                lemma_not_kept += 1
                continue
            lemma_rank = min(int(entries[lemma].get("b") or 10**9), int(entries[lemma].get("f") or 10**9), rank or 10**9)
            for raw_form in m.group(3).split(","):
                form = raw_form.strip().lower()
                if len(form) < 2 or not form.isalpha() or not form.isascii():
                    skipped_punct += 1
                    continue
                if form in entries:
                    form_already_kept += 1
                    continue
                old = candidates.get(form)
                # A form with more than one lemma uses the most common base word.
                if old is None or (lemma_rank, lemma) < old:
                    candidates[form] = (lemma_rank, lemma)

    ordered = OrderedDict(sorted((form, base[1]) for form, base in candidates.items()))
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with EN_FORMS_OUT.open("w", encoding="utf-8") as fh:
        json.dump(ordered, fh, ensure_ascii=False, separators=(",", ":"))

    print("\n=== en_forms.json (ECDICT lemma list) ===")
    print(f"Lines read:            {lines_read}  (comments: {comments}; bad lines: {bad_lines})")
    print(f"Skipped punctuation:   {skipped_punct}")
    print(f"Lemma not in en_dict:  {lemma_not_kept}")
    print(f"Form already in dict:  {form_already_kept}")
    print(f"Inflected forms kept:  {len(ordered)}")
    print(f"Output:                {EN_FORMS_OUT.relative_to(ROOT)}  ({EN_FORMS_OUT.stat().st_size:,} bytes)")
    print("Sample entries:")
    for form in ("ran", "went", "studies", "largest", "mice"):
        print(f"  {form}: {ordered.get(form, '(not mapped)')}")


def clean_gloss(defs: list[str]) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for raw in defs:
        d = raw.strip()
        if not d or d.startswith("CL:") or d.startswith("CL："):
            continue
        if d not in seen:
            seen.add(d)
            out.append(d)
    return out


def build_zh_dict() -> None:
    if not CEDICT_TXT.exists():
        sys.exit(f"Missing input: {CEDICT_TXT}\nDownload and gunzip https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz")

    lines_read = 0
    comments = 0
    entries_parsed = 0
    bad_lines = 0
    dropped_trad_diff = 0
    trad_only_skipped = 0
    merged_same_pinyin = 0

    words: dict[str, list[dict[str, object]]] = {}

    with CEDICT_TXT.open("r", encoding="utf-8") as fh:
        for line in fh:
            lines_read += 1
            s = line.strip()
            if not s:
                continue
            if s.startswith("#"):
                comments += 1
                continue
            m = CEDICT_RE.match(s)
            if not m:
                bad_lines += 1
                continue
            traditional, simplified, pinyin, raw_defs = m.groups()
            simplified = simplified.strip()
            pinyin = " ".join(pinyin.split())
            if not simplified or not pinyin:
                bad_lines += 1
                continue
            entries_parsed += 1
            if traditional != simplified:
                dropped_trad_diff += 1
            glosses = clean_gloss(raw_defs.split("/"))
            if not glosses:
                continue

            readings = words.setdefault(simplified, [])
            same = next((r for r in readings if r["py"] == pinyin), None)
            if same is None:
                readings.append({"py": pinyin, "def": glosses})
            else:
                merged_same_pinyin += 1
                have = set(same["def"])
                for g in glosses:
                    if g not in have:
                        same["def"].append(g)
                        have.add(g)

    # Remove words that ended up with no readings (for example only classifier glosses).
    words = {k: v for k, v in words.items() if v}
    trad_only_skipped = 0

    ordered = OrderedDict(sorted(words.items(), key=lambda kv: kv[0]))
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with ZH_OUT.open("w", encoding="utf-8") as fh:
        json.dump(ordered, fh, ensure_ascii=False, separators=(",", ":"))

    polyphonic = sum(1 for v in ordered.values() if len(v) > 1)
    print("\n=== zh_dict.json (CC-CEDICT) ===")
    print(f"Lines read:           {lines_read}")
    print(f"Comment lines:        {comments}")
    print(f"Entries parsed:       {entries_parsed}  (traditional != simplified: {dropped_trad_diff}; bad lines: {bad_lines})")
    print(f"Merged same pinyin:   {merged_same_pinyin}")
    print(f"Unique simplified words kept: {len(ordered)}  (polyphonic: {polyphonic})")
    print(f"Output:               {ZH_OUT.relative_to(ROOT)}  ({ZH_OUT.stat().st_size:,} bytes)")
    print("Sample entries:")
    for key in ("学习", "图书馆", "行"):
        if key in ordered:
            print(f"  {key}: {json.dumps(ordered[key], ensure_ascii=False)[:400]}")
        else:
            print(f"  {key}: (not found)")
    return ordered


def pinyin_key(py: str) -> str:
    s = py.lower().replace("ü", "u").replace("u:", "u").replace("v", "u")
    return re.sub(r"[^a-z]", "", s)


# Suggestions must never surface vulgar words (direct dictionary lookup
# still works for them; only the pinyin candidate index excludes them).
ZH_VULGAR_EXACT = {
    "操", "艹", "草泥马", "傻逼", "沙比", "煞笔", "滚蛋", "王八蛋", "王八", "混蛋",
    "贱人", "贱货", "婊子", "婊", "鸡巴", "屌", "屄", "傻屄", "傻B", "嫖", "嫖娼", "做爱", "性交",
    "手淫", "自慰", "色情", "阴茎", "阴道", "阴户", "肛交", "口交", "操你", "操你妈",
    "他妈的", "妈的", "你妈", "傻蛋", "蠢货", "废物", "垃圾", "人渣", "败类",
}
ZH_VULGAR_SUBSTR = ("操你", "草泥马", "傻逼", "沙比", "煞笔", "王八蛋", "鸡巴", "婊子", "嫖娼", "屄")
EN_VULGAR_RE = re.compile(r"\b(fuck|fucking|shit|bullshit|pussy|cunt|bitch|whore|motherfucker|asshole)\b", re.I)


def is_vulgar(word: str, gloss: str) -> bool:
    if word in ZH_VULGAR_EXACT:
        return True
    if any(s in word for s in ZH_VULGAR_SUBSTR):
        return True
    g = gloss.lower()
    if g.startswith("(vulgar)") or "(vulgar)" in g:
        return True
    return bool(EN_VULGAR_RE.search(gloss))


def first_gloss(defs: list[str]) -> str:
    if not defs:
        return ""
    return defs[0].split(";")[0].split("；")[0].strip()[:40]


def load_jieba_freq() -> dict[str, int]:
    """Word frequencies from jieba's dict.txt (MIT). The bundled file is
    scripts/data/jieba_dict.txt (downloaded from fxsjy/jieba); if absent,
    fall back to the frequency-rank order inside vendor/zh-seg.js, whose
    word list is also derived from jieba (MIT)."""
    freq: dict[str, int] = {}
    if JIEBA_TXT.exists():
        with JIEBA_TXT.open("r", encoding="utf-8") as fh:
            for line in fh:
                parts = line.split()
                if len(parts) >= 2:
                    try:
                        freq[parts[0]] = int(parts[1])
                    except ValueError:
                        pass
        if freq:
            return freq
    try:
        text = ZHSEG_JS.read_text(encoding="utf-8")
        m = re.search(r"DICT = '([^']*)'", text)
        if m:
            words = m.group(1).split()
            n = len(words)
            return {w: n - i for i, w in enumerate(words)}
    except OSError:
        pass
    return freq


def build_zh_pinyin_index(words: dict[str, list[dict[str, object]]]) -> None:
    """Toneless, spaceless pinyin -> candidate simplified words with glosses,
    ranked by jieba frequency (most common first), vulgar entries excluded.

    Lets the built-in pinyin IME offer 汉字 candidates while the student
    types pinyin ("kai xing" -> 开心). Words longer than 6 characters and
    keys with more than 12 candidates are trimmed.
    """
    freq = load_jieba_freq()
    index: dict[str, list[list[str]]] = {}
    skipped_vulgar = 0
    for word, readings in words.items():
        if len(word) > 6:
            continue
        for reading in readings:
            py = str(reading.get("py") or "")
            key = pinyin_key(py)
            if len(key) < 2 or len(key) > 36:
                continue
            gloss = first_gloss(list(reading.get("def") or []))
            if is_vulgar(word, gloss):
                skipped_vulgar += 1
                continue
            lst = index.setdefault(key, [])
            pair = [word, py, gloss]
            if pair not in lst:
                lst.append(pair)
    for key in index:
        index[key].sort(key=lambda pr: (-freq.get(pr[0], 0), pr[0], pr[1]))
        index[key] = index[key][:12]

    ordered = OrderedDict(sorted(index.items()))
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with ZH_PINYIN_OUT.open("w", encoding="utf-8") as fh:
        json.dump(ordered, fh, ensure_ascii=False, separators=(",", ":"))

    print("\n=== zh_pinyin.json (pinyin -> candidates) ===")
    print(f"Keys:                   {len(ordered)}")
    print(f"Candidate pairs:        {sum(len(v) for v in ordered.values())}  (vulgar skipped: {skipped_vulgar})")
    print(f"Frequency source:       jieba dict.txt (MIT), {len(freq):,} words ranked")
    print(f"Output:                 {ZH_PINYIN_OUT.relative_to(ROOT)}  ({ZH_PINYIN_OUT.stat().st_size:,} bytes)")
    print("Sample entries:")
    for key in ("kaixin", "xuexi", "luse", "zhongguo"):
        print(f"  {key}: {json.dumps(ordered.get(key), ensure_ascii=False)}")


def build_en_suggest(entries: dict[str, dict[str, object]]) -> None:
    """English words sorted by ECDICT frequency rank, for typing suggestions."""
    ranked: list[tuple[int, str]] = []
    for word, e in entries.items():
        if not re.fullmatch(r"[a-z][a-z'\-]*", word):
            continue
        rank = min(int(e.get("b") or 10**9), int(e.get("f") or 10**9))
        ranked.append((rank, word))
    ranked.sort()
    words = [w for _, w in ranked]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with EN_SUGGEST_OUT.open("w", encoding="utf-8") as fh:
        json.dump(words, fh, ensure_ascii=False, separators=(",", ":"))

    print("\n=== en_suggest.json (English suggestions) ===")
    print(f"Words kept:             {len(words)}")
    print(f"Output:                 {EN_SUGGEST_OUT.relative_to(ROOT)}  ({EN_SUGGEST_OUT.stat().st_size:,} bytes)")
    print(f"Sample 'ser…':          {[w for w in words if w.startswith('ser')][:5]}")


def main() -> None:
    en_entries = build_en_dict()
    build_en_forms(en_entries)
    zh_entries = build_zh_dict()
    build_zh_pinyin_index(zh_entries)
    build_en_suggest(en_entries)
    total = EN_OUT.stat().st_size + EN_FORMS_OUT.stat().st_size + ZH_OUT.stat().st_size + ZH_PINYIN_OUT.stat().st_size + EN_SUGGEST_OUT.stat().st_size
    print(f"\nTotal output size: {total:,} bytes ({(total / (1024 * 1024)):.2f} MB)")


if __name__ == "__main__":
    main()
