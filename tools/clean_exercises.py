#!/usr/bin/env python3
"""Clean the book exercises (textbook + workbook, lessons 0-20) into the app's exercise data.

    python3 tools/clean_exercises.py SOURCE.json [OUT.json]

SOURCE is the extraction (`exercises-all.json`: a list of lessons, each with its exercises). OUT defaults to
`data/exercises.json`, which is git-ignored: the book's texts never go into the public repo in plain text.
`tools/encrypt_exercises.py` turns it into `data/exercises.enc`; `tools/validate_exercises.py` checks it.

What it does (prints every item it changes):
  * every gap marker (two or more underscores) becomes `___`; each item gets `gaps` (the number of `___`);
  * every accepted answer gets exactly max(1, gaps) parts, one per gap:
      - a whole-word / whole-phrase answer for several gaps (siedem___a___cie -> "siedemnaście",
        duż___ rodzin___ -> "dużą rodzinę") is split into the gap contents ("n", "ś") by lining it up with the prompt;
      - a whole-word answer for a gap inside a word (hist___ria -> "historia", Polak___ -> "Polakiem") becomes the
        letters of the gap ("o", "iem"; "" for "no ending": test___ -> "test");
    the checker accepts the whole word or phrase again (it fills the gaps in), so nothing that was accepted is lost;
  * duplicate answers are dropped; strings are trimmed and NFC-normalised;
  * items whose note asks for a case-sensitive comparison get `cs: true`;
  * exercise notes that described the old '; '-joined gap answers lose that sentence (the parts are lists now);
  * the lessons are flattened: every exercise carries `lesson`; lesson titles go to `lessons`.
`transcript` stays a separate field (shown only after answering)."""
import json, re, sys, os, unicodedata, datetime

GAP = '___'
GAP_RE = re.compile(r'_{2,}')
LETTER = r'[^\W\d_]'


def nfc(o):
    if isinstance(o, str):
        return unicodedata.normalize('NFC', o).strip()
    if isinstance(o, list):
        return [nfc(x) for x in o]
    if isinstance(o, dict):
        return {k: nfc(v) for k, v in o.items()}
    return o


PUNCT = '.,!?;:…()[]"„”«»–-—'


def window(prompt):
    """the stretch of the prompt from the start of the word holding the first gap to the end of the word holding the
    last one, without punctuation at its ends"""
    i, j = prompt.find(GAP), prompt.rfind(GAP) + len(GAP)
    while i > 0 and not prompt[i - 1].isspace():
        i -= 1
    while j < len(prompt) and not prompt[j].isspace():
        j += 1
    w = prompt[i:j]
    while w and w[0] in PUNCT:
        w = w[1:]
    while w and w[-1] in PUNCT:
        w = w[:-1]
    return w


def split_whole(win, ans, nonempty=True):
    """line a whole answer up with a window that has gaps: the gap contents, or None"""
    a = ans.strip()
    while a and a[-1] in PUNCT:
        a = a[:-1]
    while a and a[0] in PUNCT:
        a = a[1:]
    pieces = win.split(GAP)
    for grp in (['(.+?)', '(.*?)'] if nonempty else ['(.*?)']):
        rx = '^' + grp.join(re.escape(p) for p in pieces) + '$'
        m = re.match(rx, a, re.I | re.S)
        if m:
            return list(m.groups())
    return None


def gap_token(prompt, k):
    """the word around gap k, if that word holds no other gap and the gap touches a letter (a gap inside a word)"""
    starts = [m.start() for m in re.finditer(re.escape(GAP), prompt)]
    s = starts[k]
    e = s + len(GAP)
    i, j = s, e
    while i > 0 and not prompt[i - 1].isspace():
        i -= 1
    while j < len(prompt) and not prompt[j].isspace():
        j += 1
    tok = prompt[i:j]
    if tok.count(GAP) != 1:
        return None
    before = prompt[s - 1] if s > 0 else ' '
    after = prompt[e] if e < len(prompt) else ' '
    if not (re.match(LETTER, before) or re.match(LETTER, after)):
        return None
    while tok and tok[0] in PUNCT:
        tok = tok[1:]
    while tok and tok[-1] in PUNCT:
        tok = tok[:-1]
    return tok


SEP_NOTES = [
    r"\s*several gaps in one word: letters separated by '; '\.?",
    r"\s*Two gaps in one item: answers separated by '; '( in order)?\.?",
    r"\s*Two gaps: answers separated by '; '( \([^)]*\))?\.?",
    r"\s*(Two|Several) gaps: '; '( in order)?\.?",
    r"\s*Several gaps: answers separated by '; '( in order)?\.?",
]


def clean_note(n):
    for rx in SEP_NOTES:
        n = re.sub(rx, '', n)
    n = re.sub(r';\s*\.', '.', n).strip()
    n = re.sub(r'^[;,.\s]+', '', n)
    return n


def clean(src):
    lessons, out, log = [], [], []
    for L in src:
        lessons.append({'lesson': L['lesson'], 'title': L['title']})
        for e in L['exercises']:
            e = nfc(e)
            x = {'id': e['id'], 'lesson': L['lesson']}
            for k in ['book', 'page', 'number', 'instruction_pl', 'instruction_en', 'type', 'doable', 'checkable',
                      'why_not', 'context', 'note', 'uncertain', 'transcript']:
                if k in e and e[k] not in (None, ''):
                    x[k] = e[k]
            if 'note' in x:
                n = clean_note(x['note'])
                if n != x['note']:
                    log.append(f"{x['id']}: note: dropped the '; ' separator sentence")
                if n:
                    x['note'] = n
                else:
                    del x['note']
            items = []
            for k, it in enumerate(e['items']):
                p = GAP_RE.sub(GAP, it['prompt'])
                g = p.count(GAP)
                y = {'prompt': p, 'gaps': g, 'answer': []}
                need = max(1, g)
                for a in it['answer']:
                    a = [s for s in a]
                    orig = list(a)
                    if g > 1 and len(a) == 1:
                        parts = split_whole(window(p), a[0])
                        if parts is None:
                            raise SystemExit(f"{x['id']} #{k}: cannot line up {a[0]!r} with {window(p)!r}")
                        a = parts
                    if g >= 1 and len(a) == g:
                        for gi in range(g):
                            tok = gap_token(p, gi)
                            if tok is None or tok == GAP:
                                continue
                            parts = split_whole(tok, a[gi], nonempty=False)
                            if parts is not None:
                                a[gi] = parts[0]
                    if g == 0 and len(a) > 1:
                        raise SystemExit(f"{x['id']} #{k}: {len(a)} parts but no gap")
                    if len(a) != need:
                        raise SystemExit(f"{x['id']} #{k}: {len(a)} parts for {g} gaps: {a}")
                    if a != orig:
                        log.append(f"{x['id']} #{k}: {p!r}: {orig} -> {a}")
                    if a not in y['answer']:
                        y['answer'].append(a)
                    else:
                        log.append(f"{x['id']} #{k}: {p!r}: dropped duplicate {orig}")
                if it.get('answerSource'):
                    y['answerSource'] = it['answerSource']
                if it.get('note'):
                    y['note'] = it['note']
                    if re.search(r'case-?sensitiv', it['note'], re.I):
                        y['cs'] = True
                items.append(y)
            x['items'] = items
            out.append(x)
    return {'v': 1, 'made': datetime.date.today().isoformat(), 'source': 'Hurra!!! Po polsku 1 (podręcznik, zeszyt ćwiczeń)',
            'lessons': lessons, 'exercises': out}, log


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    here = os.path.dirname(os.path.abspath(__file__))
    dst = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, '..', 'data', 'exercises.json')
    data, log = clean(json.load(open(sys.argv[1], encoding='utf-8')))
    for line in log:
        print(line)
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    ex = data['exercises']
    print(f"{len(ex)} exercises ({sum(1 for e in ex if e['doable'])} doable), "
          f"{sum(len(e['items']) for e in ex)} items, {len(log)} changes -> {os.path.relpath(dst)}")
