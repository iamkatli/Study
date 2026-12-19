"""Extract one APEUni/猩际 monthly-prediction PDF into a source file (questions in the bank schema).

usage: python3 -I extract.py <pdf> <source_id> <out_dir>
  writes <out_dir>/sources/<source_id>.json  and images to <out_dir>/images/
"""
import sys, re, json, hashlib, unicodedata, datetime, os
import pymupdf

TEAL, RED = '12d3bf', 'ff6666'
NOISE = re.compile(r'^(PTE .*全球月预测|更多机经请访问官网.*|Page \d+ of \d+)$')
IDLINE = re.compile(r'\(猩际官网\s*/\s*App\s+([A-Z]+)\s*#\s*(\d+)\)')
AUDIO_NOTE = re.compile(r'该题有完整音频[^\n]*?收听音频')
LABEL = re.compile(r'^(原文|答案|要点|问题|选项|解析|正确顺序|题目|情景|Situation|Prompt)\s*[:：]\s*(.*)$')
TAG = re.compile(r'\(([^()]{1,12})\)')
KNOWN_TAGS = {'新题': 'new_question', '新预测': 'new_prediction', '预测': 'predicted', '不完整': 'incomplete',
              '解析': 'has_explanation', '完整音频': 'has_audio_online', '同步跟读': 'shadowing'}

# header in PDF -> (code, section). Listening variants are disambiguated by section.
TASKS = {
    ('speaking', 'Read Aloud'): 'RA', ('speaking', 'Repeat Sentence'): 'RS', ('speaking', 'Describe Image'): 'DI',
    ('speaking', 'Retell Lecture'): 'RL', ('speaking', 'Answer Short Question'): 'ASQ',
    ('speaking', 'Respond to a Situation'): 'RTS', ('speaking', 'Summarize Group Discussion'): 'SGD',
    ('writing', 'Summarize Written Text'): 'SWT', ('writing', 'Write Essay'): 'WE',
    ('reading', 'Fill in the Blanks (Reading & Writing)'): 'FIBRW', ('reading', 'Multiple Choice (Multiple)'): 'RMCM',
    ('reading', 'Re-order Paragraphs'): 'RO', ('reading', 'Fill in the Blanks (Reading)'): 'FIBR',
    ('reading', 'Multiple Choice (Single)'): 'RMCS',
    ('listening', 'Summarize Spoken Text'): 'SST', ('listening', 'Multiple Choice (Multiple)'): 'LMCM',
    ('listening', 'Fill in the Blanks'): 'FIBL', ('listening', 'Highlight Correct Summary'): 'HCS',
    ('listening', 'Multiple Choice (Single)'): 'LMCS', ('listening', 'Select Missing Word'): 'SMW',
    ('listening', 'Highlight Incorrect Words'): 'HIW', ('listening', 'Write From Dictation'): 'WFD',
}
PARTS = {'口语': 'speaking', '写作': 'writing', '阅读': 'reading', '听力': 'listening'}
LIST_TASKS = {'RS', 'ASQ', 'WFD'}   # one-line items numbered in plain text


def norm(s):
    return unicodedata.normalize('NFKC', s)


def slug(s):
    return re.sub(r'[^A-Z]', '', ''.join(w[:1] for w in s.upper().split())) or 'X'


# ---------------------------------------------------------------- 1. PDF -> line stream
def dump(pdf, img_dir, prefix):
    doc = pymupdf.open(pdf)
    W, H = doc[0].rect.width, doc[0].rect.height
    out = []
    for pno in range(len(doc)):
        items = []
        for b in doc[pno].get_text('dict')['blocks']:
            x0, y0, x1, y1 = b['bbox']
            if b['type'] == 1:
                full = (x1 - x0) > W * 0.8 and (y1 - y0) > H * 0.8      # watermark
                if full or (y1 - y0) < 25 or (x1 - x0) < 25:
                    continue
                name = f'{prefix}_p{pno + 1}_{round(y0)}.{b["ext"]}'
                with open(os.path.join(img_dir, name), 'wb') as f:
                    f.write(b['image'])
                items.append((y0, x0, {'t': 'img', 'page': pno + 1, 'file': name}))
                continue
            for ln in b['lines']:
                sp = [s for s in ln['spans'] if s['text'].strip()]
                if not sp:
                    continue
                plain = norm(''.join(s['text'] for s in ln['spans'])).strip()
                if NOISE.match(plain):
                    continue
                marked = ''
                for s in ln['spans']:
                    t, c = norm(s['text']), '%06x' % s['color']
                    if c == TEAL and t.strip() and not s['flags'] & 16:
                        marked += t.replace(t.strip(), '⟦' + t.strip() + '⟧', 1)
                    elif c == RED and t.strip() and not s['flags'] & 16 and s['size'] < 12:
                        marked += t.replace(t.strip(), '⟪' + t.strip() + '⟫', 1)
                    else:
                        marked += t
                items.append((ln['bbox'][1], ln['bbox'][0], {
                    't': 'txt', 'page': pno + 1, 'text': plain, 'marked': marked.strip(),
                    'size': round(sp[0]['size'], 1), 'color': '%06x' % sp[0]['color'],
                    'bold': bool(sp[0]['flags'] & 16), 'x': round(ln['bbox'][0])}))
        items.sort(key=lambda t: (round(t[0]), t[1]))
        out += [it for _, _, it in items]
    return out, len(doc)


# ---------------------------------------------------------------- 2. stream -> sections/items
def split(L):
    secs, part, items, code = [], None, None, None
    sizes = sorted({d['size'] for d in L if d['t'] == 'txt'}, reverse=True)
    for d in L:
        if d['t'] == 'txt' and d['size'] >= 20 and d['color'] == '3ed6bd':
            part = next((v for k, v in PARTS.items() if k in d['text']), part)
            continue
        if d['t'] == 'txt' and 15 <= d['size'] < 20 and d['color'] == '3ed6bd' and part:
            header = d['text'].strip()
            key = next((k for k in TASKS if k[0] == part and k[1].lower() == header.lower()), None)
            code = TASKS[key] if key else None
            items = []
            secs.append({'part': part, 'header': header, 'code': code, 'items': items})
            continue
        if items is None:
            continue
        if d['t'] == 'txt' and d['text'].startswith('完整音频:'):
            continue
        m = re.match(r'^(\d+)\.\s*(.*)', d['text']) if d['t'] == 'txt' else None
        head = m and (d['size'] == 12.3 or (code in LIST_TASKS and d['x'] < 60 and d['color'] == '000000' and not d['bold']))
        if head and (not items or int(m.group(1)) == items[-1]['num'] + 1):
            items.append({'num': int(m.group(1)), 'head': m.group(2), 'page': d['page'], 'lines': []})
        elif items:
            items[-1]['lines'].append(d)
    return secs


# ---------------------------------------------------------------- 3. item -> fields
def join(lines):
    s = ''
    for t in lines:
        t = t.strip()
        if not t:
            continue
        if not s:
            s = t
        elif s.endswith('-') and not s.endswith(' -'):
            s += t
        else:
            s += ' ' + t
    s = re.sub(r'\s+([,.;:?!)])', r'\1', s)
    return re.sub(r'\s{2,}', ' ', s).strip()


def parse_item(it, code):
    head = it['head']
    flags, aliases = set(), []
    bank = None
    mm = re.search(r'#(\d+)', head)
    if mm:
        bank = int(mm.group(1)); head = head.replace(mm.group(0), '')
    lines = it['lines']
    if code in LIST_TASKS:
        while lines and lines[0]['t'] == 'txt' and not LABEL.match(lines[0]['text']) and not IDLINE.search(lines[0]['text']):
            head += ' ' + lines[0]['text']; lines = lines[1:]
        mm = re.search(r'#(\d+)', head)
        if mm:
            bank = int(mm.group(1)); head = head.replace(mm.group(0), '')
    fields, cur, images, src_code = {'body': []}, 'body', [], None
    for d in lines:
        if d['t'] == 'img':
            images.append(d['file']); continue
        txt, mk = d['text'], d['marked']
        # tag-only continuation lines like "(新预测)"
        if re.fullmatch(r'(\s*\([^()]{1,12}\)\s*)+', txt):
            head += ' ' + txt; continue
        m = IDLINE.search(txt)
        if m:
            src_code, bank = m.group(1), int(m.group(2))
            rest_tags = txt[m.end():]
            head += ' ' + rest_tags
            txt = txt[:m.start()].strip(); mk = IDLINE.sub('', mk).strip()
            if mk.endswith(rest_tags.strip()):
                mk = mk[: len(mk) - len(rest_tags.strip())].strip()
            if not txt:
                continue
        if AUDIO_NOTE.search(txt):
            continue
        lm = LABEL.match(txt)
        if lm and (d['bold'] or code == 'ASQ' or cur == 'body'):
            cur = lm.group(1)
            fields.setdefault(cur, [])
            v = LABEL.match(mk)
            if v and v.group(2):
                fields[cur].append(v.group(2))
            continue
        fields.setdefault(cur, []).append(mk)
    for t in TAG.findall(head):
        t = t.strip()
        if t in KNOWN_TAGS: flags.add(KNOWN_TAGS[t])
        elif t != 'B': aliases.append(t)
    title = TAG.sub('', head).strip()
    raw = {k: v for k, v in fields.items() if v}
    return title, bank, flags, aliases, raw, images, src_code


def strip_marks(s):
    return s.replace('⟦', '').replace('⟧', '').replace('⟪', '').replace('⟫', '')


def options_numbered(lines, pat=r'(?:^|\s)(\d+)\)\s'):
    s = join(lines)
    parts = re.split(pat, ' ' + s)
    return [(parts[i], strip_marks(parts[i + 1]).strip()) for i in range(1, len(parts) - 1, 2)]


def blanks_from(text, valid=None):
    """⟦answer⟧ -> {{n}} placeholders. Adjacent marked spans are merged into one answer only when
    the merged phrase is a valid option for that blank (valid(k, phrase) -> bool)."""
    ms = list(re.finditer(r'⟦([^⟧]*)⟧', text))
    out, answers, pos, i = '', [], 0, 0
    while i < len(ms):
        j, phrase = i, ms[i].group(1).strip()
        k = len(answers)
        if valid and not valid(k, phrase):
            while j + 1 < len(ms) and not text[ms[j].end():ms[j + 1].start()].strip():
                cand = phrase + ' ' + ms[j + 1].group(1).strip()
                j += 1; phrase = cand
                if valid(k, phrase): break
            else:
                if not valid(k, phrase): j, phrase = i, ms[i].group(1).strip()
        answers.append(phrase)
        out += text[pos:ms[i].start()] + '{{%d}}' % len(answers)
        pos = ms[j].end(); i = j + 1
    return out + text[pos:], answers


def build(code, title, raw, images):
    J = lambda k: join(raw.get(k, []))
    S = lambda k: strip_marks(J(k))
    c, a = {}, {}
    body = J('body')
    notes = S('要点') or None
    expl = '\n'.join(strip_marks(x) for x in raw.get('解析', [])) or None
    complete = True
    if code in ('RA',):
        c['text'] = strip_marks(body); complete = bool(c['text'])
    elif code in ('RS', 'WFD'):
        lm = LABEL.match(title)
        if lm:   # "要点: ..." = only a memory hint, no real sentence
            notes = lm.group(2).strip() or notes; c['text'] = None; complete = False
        else:
            c['text'] = title.strip()
        a['text'] = c['text']
    elif code == 'ASQ':
        c['question'] = None if LABEL.match(title) or not title else title
        ans = re.sub(r'\(.*$', '', S('答案')).strip()
        a['text'] = ans; a['accepted'] = [x.strip() for x in re.split(r'\s*/\s*', ans) if x.strip()]
        complete = bool(ans) and bool(c['question'])
    elif code == 'DI':
        c['images'] = images; a['sample'] = S('答案') or None; complete = bool(images)
    elif code in ('RL', 'SST', 'SGD'):
        c['transcript'] = S('原文') or None; a['sample'] = S('答案') or None; complete = bool(c['transcript'])
    elif code == 'SWT':
        c['passage'] = S('原文') or None; a['sample'] = S('答案') or None; complete = bool(c['passage'])
    elif code == 'WE':
        c['prompt'] = S('问题') or strip_marks(body) or None; complete = bool(c['prompt'])
    elif code == 'FIBRW':
        opts = [[w.strip() for w in o.split(',')] for _, o in options_numbered(raw.get('选项', []))]
        p, ans = blanks_from(body, lambda k, w: k < len(opts) and w in opts[k])
        c['passage'] = p
        c['blanks'] = [{'id': i + 1, 'options': opts[i] if i < len(opts) else [], 'answer': x} for i, x in enumerate(ans)]
        complete = bool(ans) and len(opts) == len(ans)
    elif code == 'FIBR':
        bank_words = [w.strip() for w in S('选项').split(',') if w.strip()]
        p, ans = blanks_from(body, (lambda k, w: w in bank_words) if bank_words else None)
        c['passage'] = p; c['word_bank'] = bank_words
        c['blanks'] = [{'id': i + 1, 'answer': x} for i, x in enumerate(ans)]
        complete = bool(ans) and bool(c['word_bank'])
    elif code == 'FIBL':
        p, ans = blanks_from(J('原文') or body)
        c['transcript'] = p; c['blanks'] = [{'id': i + 1, 'answer': x} for i, x in enumerate(ans)]
        complete = bool(ans)
    elif code == 'HIW':
        t = J('原文') or body
        wrong = []
        def rep(m):
            wrong.append({'id': len(wrong) + 1, 'shown': m.group(1), 'correct': m.group(2).strip()})
            return '[[%d]]' % len(wrong)
        t = re.sub(r'⟪([^⟫]*)⟫\s*⟦\s*\(\s*答\s*案\s*:\s*([^)]*?)\)\s*⟧', rep, t)
        t = re.sub(r'⟦\s*\(\s*答\s*案\s*:\s*([^)]*?)\)\s*⟧', '', t)  # stray split markers
        c['transcript'] = strip_marks(t); c['wrong_words'] = wrong; complete = bool(wrong)
    elif code == 'RO':
        paras = [t for _, t in options_numbered(raw.get('正确顺序', []))]
        c['paragraphs'] = paras; a['order'] = list(range(len(paras))); complete = len(paras) >= 2
    elif code in ('RMCM', 'RMCS', 'LMCM', 'LMCS', 'HCS', 'SMW'):
        c['passage' if code[0] == 'R' else 'transcript'] = S('原文') or None
        c['question'] = S('问题') or None
        c['options'] = [{'key': k, 'text': t} for k, t in options_numbered(raw.get('选项', []), r'(?:^|\s)([A-H])\)\s')]
        a['keys'] = re.findall(r'\b[A-H]\b', S('答案')) if c['options'] else []
        if not c['options'] and raw.get('答案'): a['text'] = S('答案')
        complete = bool(c['options']) and bool(a.get('keys'))
    else:   # unknown / new task type: keep everything generically
        c = {k: strip_marks(join(v)) for k, v in raw.items() if k not in ('解析', '要点')}
        if images: c['images'] = images
        complete = any(c.values())
    return c, a, notes, expl, complete


def chash(code, content):
    core = json.dumps(content, ensure_ascii=False, sort_keys=True)
    core = re.sub(r'[^a-z0-9]', '', core.lower())
    return hashlib.sha1((code + core).encode()).hexdigest()[:12]


def main(pdf, source_id, out_dir):
    img_dir = os.path.join(out_dir, 'images'); os.makedirs(img_dir, exist_ok=True)
    os.makedirs(os.path.join(out_dir, 'sources'), exist_ok=True)
    L, npages = dump(pdf, img_dir, source_id)
    secs = split(L)
    questions, unknown = [], []
    mismatches = []
    for sec in secs:
        parsed = [parse_item(it, sec['code'] or 'X') for it in sec['items']]
        pdf_codes = {p[6] for p in parsed if p[6]}
        code = sec['code']
        if not code:                      # unknown header: trust the PDF's own code if it is consistent
            code = pdf_codes.pop() if len(pdf_codes) == 1 else 'X_' + slug(sec['header'])
            unknown.append(f"{sec['header']} -> {code}")
            parsed = [parse_item(it, code) for it in sec['items']]
        sec['code'] = code
        for it, (title, bank, flags, aliases, raw, images, src_code) in zip(sec['items'], parsed):
            if src_code and src_code != code:
                mismatches.append(f"{sec['part']}/{sec['header']} #{it['num']}: PDF says {src_code}, section gives {code}")
            content, answer, notes, expl, complete = build(code, title, raw, images)
            if not complete: flags.add('incomplete')
            elif 'incomplete' in flags and code not in ('RS', 'WFD'): pass   # trust source tag
            h = chash(code, content)
            uid = f'{code}-{bank}' if bank else f'{code}-h{h[:8]}'
            questions.append({
                'uid': uid, 'task': code, 'bank_id': bank, 'title': title if code not in ('RS', 'WFD', 'ASQ') else None,
                'aliases': aliases, 'flags': sorted(flags), 'content': content, 'answer': answer,
                'notes': notes, 'explanation': expl, 'content_hash': h,
                'src': {'number': it['num'], 'page': it['page']}})
    meta = {'id': source_id, 'file': os.path.basename(pdf), 'pages': npages,
            'extracted_at': datetime.datetime.now().isoformat(timespec='seconds'),
            'sections': [{'part': s['part'], 'header': s['header'], 'code': s['code'],
                          'count': len(s['items'])} for s in secs],
            'unknown_sections': unknown}
    path = os.path.join(out_dir, 'sources', source_id + '.json')
    json.dump({'source': meta, 'questions': questions}, open(path, 'w'), ensure_ascii=False, indent=1)
    print(f'{len(questions)} questions -> {path}')
    for s in meta['sections']: print(f"  {s['part']:9} {s['code']:6} {s['count']:4}  {s['header']}")
    if unknown: print('UNKNOWN SECTIONS:', unknown)
    if mismatches:
        print(f'WARNING {len(mismatches)} items whose PDF code differs from their section:'); print('  ' + '\n  '.join(mismatches[:20]))
    else:
        print('check: every question code matches the PDF\'s own code')


if __name__ == '__main__':
    main(*sys.argv[1:4])
