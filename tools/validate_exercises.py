#!/usr/bin/env python3
"""Check the cleaned exercise data (data/exercises.json, or the file given) and exit 1 on any error.

    python3 tools/validate_exercises.py [data/exercises.json]
    python3 tools/validate_exercises.py --enc data/exercises.enc   (decrypts first; passphrase from $EXK or a prompt)

Errors: missing / wrongly typed fields, duplicate ids, a gap count that does not match the answer parts
(every accepted answer has exactly max(1, gaps) parts), a gap marker other than `___`, a doable checked exercise
with an item that has no answer, an empty part outside a gap inside a word ("no ending"), duplicate answers,
non-NFC text, untrimmed strings. Warnings: a gap inside a word whose answer repeats the letters around the gap
(Polak___ with "Polakiem"), which would show as "PolakPolakiem"."""
import json, re, sys, os, unicodedata

TYPES = {'fill-gap', 'speaking', 'free-writing', 'choose', 'answer', 'listening-only', 'match', 'transform', 'other',
         'dialogue-complete', 'order-words', 'translate', 'write-number'}
CHECK = {'exact', 'accept-list', 'self-check'}
GAP = '___'
LETTER = re.compile(r'[^\W\d_]')


def strings(o):
    if isinstance(o, str):
        yield o
    elif isinstance(o, list):
        for x in o:
            yield from strings(x)
    elif isinstance(o, dict):
        for x in o.values():
            yield from strings(x)


def gap_sides(prompt, k):
    s = [m.start() for m in re.finditer(re.escape(GAP), prompt)][k]
    e = s + len(GAP)
    i, j = s, e
    while i > 0 and LETTER.match(prompt[i - 1]):
        i -= 1
    while j < len(prompt) and LETTER.match(prompt[j]):
        j += 1
    return prompt[i:s], prompt[e:j]


def validate(d):
    err, warn = [], []
    E = lambda m: err.append(m)
    if not isinstance(d, dict) or not isinstance(d.get('exercises'), list):
        return ['not an exercise file: no "exercises" list'], []
    for s in strings(d):
        if unicodedata.normalize('NFC', s) != s:
            E(f'non-NFC text: {s[:40]!r}')
    les = {L['lesson'] for L in d.get('lessons', [])}
    seen = set()
    for e in d['exercises']:
        x = e.get('id', '?')
        if not re.match(r'^[pz]\d{1,2}-[A-Za-z0-9-]+$', str(x)):
            E(f'{x}: bad id')
        if x in seen:
            E(f'{x}: duplicate id')
        seen.add(x)
        if not isinstance(e.get('lesson'), int) or not 0 <= e['lesson'] <= 20:
            E(f'{x}: lesson {e.get("lesson")!r}')
        elif les and e['lesson'] not in les:
            E(f'{x}: lesson {e["lesson"]} not in lessons')
        if e.get('book') not in ('podrecznik', 'zeszyt') or x[0] != e.get('book', ' ')[0]:
            E(f'{x}: book {e.get("book")!r}')
        if not isinstance(e.get('page'), int):
            E(f'{x}: page {e.get("page")!r}')
        for k in ('number', 'instruction_pl', 'instruction_en'):
            if not isinstance(e.get(k), str) or not e[k]:
                E(f'{x}: {k} missing')
        for k in ('context', 'note', 'uncertain', 'why_not', 'transcript'):
            if k in e and (not isinstance(e[k], str) or not e[k]):
                E(f'{x}: {k} is not a text')
        if e.get('type') not in TYPES:
            E(f'{x}: type {e.get("type")!r}')
        if e.get('checkable') not in CHECK:
            E(f'{x}: checkable {e.get("checkable")!r}')
        if not isinstance(e.get('doable'), bool):
            E(f'{x}: doable {e.get("doable")!r}')
        if not isinstance(e.get('items'), list):
            E(f'{x}: no items')
            continue
        if e.get('doable') and not e['items']:
            E(f'{x}: doable but no items')
        for k, it in enumerate(e['items']):
            w = f'{x} #{k}'
            p = it.get('prompt')
            if not isinstance(p, str) or not p:
                E(f'{w}: no prompt')
                continue
            if re.search(r'_{2}', p.replace(GAP, '')) or '____' in p:
                E(f'{w}: gap marker other than ___: {p[:60]!r}')
            g = p.count(GAP)
            if it.get('gaps') != g:
                E(f'{w}: gaps={it.get("gaps")!r} but the prompt has {g}')
            A = it.get('answer')
            if not isinstance(A, list):
                E(f'{w}: answer is not a list')
                continue
            if e.get('doable') and e.get('checkable') != 'self-check' and not A:
                E(f'{w}: checked item without an answer')
            keys = set()
            for a in A:
                if not isinstance(a, list) or not all(isinstance(s, str) for s in a):
                    E(f'{w}: answer {a!r} is not a list of texts')
                    continue
                if len(a) != max(1, g):
                    E(f'{w}: {len(a)} parts for {g} gaps: {a}')
                    continue
                t = json.dumps(a, ensure_ascii=False)
                if t in keys:
                    E(f'{w}: duplicate answer {a}')
                keys.add(t)
                for i, s in enumerate(a):
                    if s != s.strip():
                        E(f'{w}: untrimmed part {s!r}')
                    if s == '':
                        if g == 0 or not any(gap_sides(p, i)):
                            E(f'{w}: empty part {i} outside a gap inside a word')
                    elif g:
                        pre, post = gap_sides(p, i)
                        if len(pre) >= 2 and s.lower().startswith(pre.lower()) and (not post or s.lower().endswith(post.lower())):
                            warn.append(f'{w}: part {s!r} repeats {pre!r} around the gap: {p[:50]!r}')
            if 'cs' in it and it['cs'] is not True:
                E(f'{w}: cs must be true or absent')
            if 'answerSource' in it and it['answerSource'] not in ('key', 'derived'):
                E(f'{w}: answerSource {it["answerSource"]!r}')
    return err, warn


def load_enc(path):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from encrypt_exercises import decrypt
    pw = os.environ.get('EXK')
    if not pw:
        import getpass
        pw = getpass.getpass('passphrase: ')
    return json.loads(decrypt(open(path, 'rb').read(), pw))


if __name__ == '__main__':
    args = sys.argv[1:]
    here = os.path.dirname(os.path.abspath(__file__))
    if args[:1] == ['--enc']:
        d = load_enc(args[1] if len(args) > 1 else os.path.join(here, '..', 'data', 'exercises.enc'))
    else:
        d = json.load(open(args[0] if args else os.path.join(here, '..', 'data', 'exercises.json'), encoding='utf-8'))
    err, warn = validate(d)
    for m in warn:
        print('warning:', m)
    for m in err:
        print('ERROR:', m)
    ex = d.get('exercises', [])
    print(f"{len(ex)} exercises, {sum(1 for e in ex if e.get('doable'))} doable, "
          f"{sum(len(e.get('items', [])) for e in ex)} items: {len(err)} errors, {len(warn)} warnings")
    sys.exit(1 if err else 0)
