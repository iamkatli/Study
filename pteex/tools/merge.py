"""Merge an extracted source file into the question bank (creates the bank if missing).

usage: python3 -I merge.py <bank.json> <sources/SOURCE.json> --period YYYY-MM
Re-running the same source is safe (idempotent).
"""
import sys, json, os, re, argparse, datetime

SCHEMA_VERSION = 1
TASK_TYPES = [
    # code, section, English name, 中文, answer mode used by the app
    ('RA', 'speaking', 'Read Aloud', '朗讀', 'speak'),
    ('RS', 'speaking', 'Repeat Sentence', '複述句子', 'speak'),
    ('DI', 'speaking', 'Describe Image', '描述圖片', 'speak'),
    ('RL', 'speaking', 'Retell Lecture', '複述講座', 'speak'),
    ('ASQ', 'speaking', 'Answer Short Question', '簡短回答', 'short_text'),
    ('RTS', 'speaking', 'Respond to a Situation', '情境回應', 'speak'),
    ('SGD', 'speaking', 'Summarize Group Discussion', '總結小組討論', 'speak'),
    ('SWT', 'writing', 'Summarize Written Text', '書面總結', 'write'),
    ('WE', 'writing', 'Write Essay', '寫作文', 'write'),
    ('FIBRW', 'reading', 'Fill in the Blanks (Reading & Writing)', '閱讀寫作填空', 'blanks_select'),
    ('RMCM', 'reading', 'Multiple Choice (Multiple)', '閱讀多選', 'choice_multi'),
    ('RO', 'reading', 'Re-order Paragraphs', '段落排序', 'order'),
    ('FIBR', 'reading', 'Fill in the Blanks (Reading)', '閱讀填空', 'blanks_bank'),
    ('RMCS', 'reading', 'Multiple Choice (Single)', '閱讀單選', 'choice_single'),
    ('SST', 'listening', 'Summarize Spoken Text', '聽力總結', 'write'),
    ('LMCM', 'listening', 'Multiple Choice (Multiple)', '聽力多選', 'choice_multi'),
    ('FIBL', 'listening', 'Fill in the Blanks', '聽力填空', 'blanks_type'),
    ('HCS', 'listening', 'Highlight Correct Summary', '選擇正確摘要', 'choice_single'),
    ('LMCS', 'listening', 'Multiple Choice (Single)', '聽力單選', 'choice_single'),
    ('SMW', 'listening', 'Select Missing Word', '選出缺失詞', 'choice_single'),
    ('HIW', 'listening', 'Highlight Incorrect Words', '找出錯詞', 'highlight'),
    ('WFD', 'listening', 'Write From Dictation', '聽寫句子', 'dictation'),
]
PER_SOURCE_FLAGS = {'predicted', 'new_prediction', 'new_question'}   # meaning changes every month


def main_text(q):
    for v in q['content'].values():
        if isinstance(v, str) and v: return v
        if isinstance(v, list) and v and isinstance(v[0], str): return ' '.join(v)
    return q.get('title') or q.get('notes') or ''


def fingerprint(q):
    words = re.findall(r'[a-z0-9]+', main_text(q).lower())
    return q['task'] + ':' + ' '.join(words[:14]) if len(words) >= 6 else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('bank'); ap.add_argument('source'); ap.add_argument('--period', required=True)
    a = ap.parse_args()
    S = json.load(open(a.source))
    src = S['source']; src['period'] = a.period
    if os.path.exists(a.bank):
        B = json.load(open(a.bank))
    else:
        B = {'schema_version': SCHEMA_VERSION, 'sources': [], 'task_types': [], 'questions': []}
    # task registry (known + anything new found in this source)
    known = {t['code'] for t in B['task_types']}
    for code, sec, en, zh, mode in TASK_TYPES:
        if code not in known:
            B['task_types'].append({'code': code, 'section': sec, 'name': en, 'name_zh': zh, 'answer_mode': mode}); known.add(code)
    for s in src['sections']:
        if s['code'] not in known:
            B['task_types'].append({'code': s['code'], 'section': s['part'], 'name': s['header'], 'name_zh': s['header'],
                                    'answer_mode': 'generic'}); known.add(s['code'])
    B['sources'] = [x for x in B['sources'] if x['id'] != src['id']] + [src]
    B['sources'].sort(key=lambda x: x['period'])
    latest = B['sources'][-1]['id']
    period_of = {x['id']: x['period'] for x in B['sources']}

    by_uid = {q['uid']: q for q in B['questions']}
    by_hash = {(q['task'], q['content_hash']): q for q in B['questions']}
    by_fp = {fingerprint(q): q for q in B['questions'] if fingerprint(q)}
    stats = {'new': 0, 'same': 0, 'updated': 0, 'kept_old_complete': 0, 'matched_by_text': 0}

    for nq in S['questions']:
        old = by_uid.get(nq['uid']) or by_hash.get((nq['task'], nq['content_hash']))
        if not old and fingerprint(nq) in by_fp:
            old = by_fp[fingerprint(nq)]; stats['matched_by_text'] += 1
        entry = {'source': src['id'], 'number': nq['src']['number'], 'page': nq['src']['page'],
                 'flags': [f for f in nq['flags'] if f in PER_SOURCE_FLAGS or f == 'incomplete']}
        if not old:
            q = {k: v for k, v in nq.items() if k != 'src'}
            q.update(seen_in=[entry], first_seen=src['id'], last_seen=src['id'], history=[])
            B['questions'].append(q); by_uid[q['uid']] = q; stats['new'] += 1
            continue
        old['seen_in'] = [e for e in old['seen_in'] if e['source'] != src['id']] + [entry]
        old['seen_in'].sort(key=lambda e: period_of.get(e['source'], ''))
        old['first_seen'], old['last_seen'] = old['seen_in'][0]['source'], old['seen_in'][-1]['source']
        old_inc, new_inc = 'incomplete' in old['flags'], 'incomplete' in nq['flags']
        if old['content_hash'] == nq['content_hash']:
            stats['same'] += 1
        elif new_inc and not old_inc:
            stats['kept_old_complete'] += 1        # never downgrade a full question to a hint
        else:
            old['history'].append({'source': old['last_seen'], 'content_hash': old['content_hash'],
                                   'content': old['content'], 'answer': old['answer']})
            for k in ('title', 'content', 'answer', 'content_hash'):
                old[k] = nq[k]
            stats['updated'] += 1
        for k in ('notes', 'explanation'):
            old[k] = nq[k] or old.get(k)
        if nq['bank_id'] and not old.get('bank_id'): old['bank_id'] = nq['bank_id']
        old['aliases'] = sorted(set(old['aliases']) | set(nq['aliases']))
        if src['id'] == old['last_seen']:     # month-specific flags follow the newest source
            keep = {f for f in old['flags'] if f not in PER_SOURCE_FLAGS and f != 'incomplete'}
            new = set(nq['flags'])
            if new_inc and not old_inc: new.discard('incomplete')
            old['flags'] = sorted(keep | new)
    for q in B['questions']:
        q['in_latest'] = q['last_seen'] == latest
    B['schema_version'] = SCHEMA_VERSION
    B['latest_source'] = latest
    B['updated_at'] = datetime.datetime.now().isoformat(timespec='seconds')
    B['questions'].sort(key=lambda q: ([t['code'] for t in B['task_types']].index(q['task']), q['bank_id'] or 0, q['uid']))
    json.dump(B, open(a.bank, 'w'), ensure_ascii=False, indent=1)
    print(f"bank: {len(B['questions'])} questions, sources: {[s['id'] for s in B['sources']]}")
    print('this merge:', stats, '| not in latest source:', sum(not q['in_latest'] for q in B['questions']))


if __name__ == '__main__':
    main()
