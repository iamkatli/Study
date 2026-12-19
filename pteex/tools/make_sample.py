"""Build pteex/sample/bank.json: ORIGINAL sample questions (written for this project, not from any
prediction PDF), covering every task type and the tricky cases the app must handle.

usage (from repo root):  python3 -I pteex/tools/make_sample.py
"""
import json, os, sys, subprocess, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from extract import chash  # same fingerprint as real extraction

Q = []
def add(task, bank_id, title, content, answer=None, flags=(), notes=None, explanation=None, aliases=()):
    Q.append({'uid': f'{task}-{bank_id}', 'task': task, 'bank_id': bank_id, 'title': title,
              'aliases': list(aliases), 'flags': sorted(set(flags) | {'predicted'}), 'content': content,
              'answer': answer or {}, 'notes': notes, 'explanation': explanation,
              'content_hash': chash(task, content), 'src': {'number': len(Q) + 1, 'page': 0}})

# ---------------- speaking
add('RA', 90001, 'Urban Gardens', {'text': 'Community gardens are appearing on rooftops and empty lots in many cities. Besides providing fresh vegetables, they give neighbours a reason to meet, share skills and take care of a space together.'})
add('RS', 90001, None, {'text': 'The library will be closed for repairs until next Monday.'}, {'text': 'The library will be closed for repairs until next Monday.'}, flags=['new_question'])
add('RS', 90002, None, {'text': None}, {'text': None}, flags=['incomplete'], notes='只記得句子講到 enrolment deadline')
add('DI', 90001, 'Bike Use by Season', {'images': ['sample_DI-90001.png']},
    {'sample': 'The bar chart compares the number of bike trips in four seasons. Summer has the highest figure, at about ninety thousand trips, while winter has the lowest, at roughly thirty thousand. Overall, bike use rises with warmer weather.'})
add('RL', 90001, 'Why Leaves Change Colour', {'transcript': 'In autumn, trees stop producing chlorophyll, the green pigment that captures sunlight. As the green fades, yellow and orange pigments that were there all along become visible. Some trees also produce red pigments in response to bright days and cool nights.'},
    {'sample': 'The lecture explained that leaves change colour in autumn because trees stop making chlorophyll, revealing yellow and orange pigments, while some trees also make red pigments.'})
add('ASQ', 90001, None, {'question': 'What do we call a person who designs buildings?'}, {'text': 'An architect', 'accepted': ['An architect', 'architect']})
add('RTS', 90001, 'Missed Group Meeting', {'situation': 'You missed a group meeting for a class project because your train was delayed. Your teammate asks what happened. Respond to your teammate.'},
    flags=['new_question'])
add('SGD', 90001, 'Campus Parking', {'transcript': 'Speaker A: I think we need more parking on campus. Speaker B: More parking would just encourage driving; better buses would help more students. Speaker C: Maybe both, with cheaper bus passes as a first step.'},
    flags=['new_question'])
# ---------------- writing
add('SWT', 90001, 'Four-Day Week', {'passage': 'Several companies have trialled a four-day working week without reducing pay. Early results suggest that productivity stays the same or even improves, because staff are better rested and meetings become shorter. However, critics point out that the model may not suit every industry, particularly those that must offer services seven days a week.'},
    {'sample': 'Trials of a four-day week without pay cuts show stable or higher productivity due to better-rested staff and shorter meetings, although critics argue it may not suit industries that operate every day.'})
add('WE', 90001, 'Online Learning', {'prompt': 'Some people believe online courses will replace traditional classrooms. To what extent do you agree or disagree? Support your opinion with reasons and examples.'},
    explanation='思路：先表明立場，再用兩個理由支持（例如彈性和成本），最後承認面授的社交價值。')
# ---------------- reading
add('FIBRW', 90001, 'City Bees', {
    'passage': 'Cities are becoming unexpected {{1}} for wild bees. Parks and gardens offer a wide {{2}} of flowers, and many rooftops are free {{3}} pesticides. Researchers {{4}} that some species now do better in town than in the countryside.',
    'blanks': [{'id': 1, 'options': ['havens', 'prisons', 'threats', 'markets'], 'answer': 'havens'},
               {'id': 2, 'options': ['variety', 'shortage', 'lack', 'amount'], 'answer': 'variety'},
               {'id': 3, 'options': ['from', 'of', 'with', 'by'], 'answer': 'from'},
               {'id': 4, 'options': ['argue', 'deny', 'doubt', 'refuse'], 'answer': 'argue'}]},
    explanation='1. havens：避難所，符合「意想不到的好地方」。\n3. free from：固定搭配，表示「沒有」。')
add('FIBRW', 90002, 'Budget Meeting', {   # multi-word answer + adjacent blanks
    'passage': 'The committee will meet next week {{1}} discuss the budget. {{2}} {{3}} the delays, the project is still expected to finish on time.',
    'blanks': [{'id': 1, 'options': ['in order to', 'so as', 'because of', 'as well'], 'answer': 'in order to'},
               {'id': 2, 'options': ['In', 'Despite', 'Although', 'Because'], 'answer': 'In'},
               {'id': 3, 'options': ['spite of', 'case of', 'front of', 'place of'], 'answer': 'spite of'}]},
    flags=['new_prediction'], explanation='多字答案和相鄰空格的測試題。')
add('FIBR', 90001, 'Sleep and Memory', {
    'passage': 'During sleep, the brain {{1}} the events of the day and decides which memories to keep. People who are {{2}} of sleep often find it harder to {{3}} new information.',
    'word_bank': ['replays', 'deprived', 'absorb', 'ignores', 'rich', 'delay'],
    'blanks': [{'id': 1, 'answer': 'replays'}, {'id': 2, 'answer': 'deprived'}, {'id': 3, 'answer': 'absorb'}]})
add('FIBR', 90002, 'History of Coffee', {'passage': '', 'word_bank': [], 'blanks': []}, flags=['incomplete'], notes='只記得文章講咖啡如何傳入歐洲，答案有 spread、trade')
add('RO', 90001, 'The Town Library', {'paragraphs': [
    'The town library first opened in 1902 with just two hundred books.',
    'Over the next fifty years, its collection grew to more than ten thousand volumes.',
    'This growth eventually forced the council to plan a larger building.',
    'The new library, completed in 1968, is still in use today.']}, {'order': [0, 1, 2, 3]}, aliases=['圖書館'])
add('RMCM', 90001, 'Working from Home', {
    'passage': 'Working from home removes the daily commute and can give employees more control over their schedules. On the other hand, some workers report feeling isolated, and managers sometimes find it harder to notice when a team member is struggling.',
    'question': 'According to the passage, which of the following are effects of working from home?',
    'options': [{'key': 'A', 'text': 'Employees save time travelling to work.'}, {'key': 'B', 'text': 'Salaries usually increase.'},
                {'key': 'C', 'text': 'Some workers feel lonely.'}, {'key': 'D', 'text': 'Managers always communicate better.'}]},
    {'keys': ['A', 'C']})
add('RMCS', 90001, 'Night Sky', {
    'passage': 'Artificial light at night makes it difficult to see stars from most cities. Some towns now use shielded street lamps that point light downwards, which reduces glare while keeping roads safe.',
    'question': 'What is the main purpose of shielded street lamps?',
    'options': [{'key': 'A', 'text': 'To make streets brighter'}, {'key': 'B', 'text': 'To reduce light going into the sky'},
                {'key': 'C', 'text': 'To save money on electricity'}, {'key': 'D', 'text': 'To attract tourists'}]},
    {'keys': ['B']})
# ---------------- listening
add('SST', 90001, 'Plastic Recycling', {'transcript': 'Only a small share of plastic is actually recycled. Many items are made from mixed materials that are hard to separate, and recycled plastic is often more expensive than new plastic. Experts suggest designing products that use a single type of plastic.'},
    {'sample': 'The speaker explains that little plastic is recycled because mixed materials are hard to separate and recycled plastic costs more, and suggests designing single-material products.'})
add('LMCM', 90001, 'Study Habits', {'transcript': 'Students who space out their revision over several weeks tend to remember more than those who study everything the night before. Testing yourself, rather than simply re-reading notes, also improves long-term memory.',
    'question': 'Which study methods does the speaker recommend?',
    'options': [{'key': 'A', 'text': 'Spreading revision over time'}, {'key': 'B', 'text': 'Studying the night before'},
                {'key': 'C', 'text': 'Testing yourself'}, {'key': 'D', 'text': 'Re-reading notes many times'}]}, {'keys': ['A', 'C']})
add('FIBL', 90001, 'Coastal Change', {'transcript': 'Good morning everyone. Today we will look at how {{1}} change affects coastal {{2}}. Rising sea levels mean that many low-lying areas face more frequent {{3}}.',
    'blanks': [{'id': 1, 'answer': 'climate'}, {'id': 2, 'answer': 'communities'}, {'id': 3, 'answer': 'flooding'}]})
add('HCS', 90001, 'Bird Migration', {'transcript': 'Many birds travel thousands of kilometres each year. Scientists believe they use the position of the sun, the stars and even the Earth\'s magnetic field to find their way.',
    'question': 'Which summary best matches the recording?',
    'options': [{'key': 'A', 'text': 'Birds navigate long distances using several natural signals, including the sun, stars and magnetic field.'},
                {'key': 'B', 'text': 'Birds only migrate short distances to find food.'},
                {'key': 'C', 'text': 'Scientists have proved that birds rely only on the stars.'}]}, {'keys': ['A']})
add('LMCS', 90001, 'Museum Tour', {'transcript': 'Please remember that photography is allowed in the main hall, but not in the special exhibition upstairs, where some of the paintings are on loan from other museums.',
    'question': 'Why is photography not allowed upstairs?',
    'options': [{'key': 'A', 'text': 'The lighting is too dark.'}, {'key': 'B', 'text': 'Some paintings belong to other museums.'},
                {'key': 'C', 'text': 'The hall is being repaired.'}]}, {'keys': ['B']})
add('SMW', 90001, 'Failed Experiment', {'transcript': 'The samples were stored at the wrong temperature for two days, and that is why the experiment had to be',
    'question': None,
    'options': [{'key': 'A', 'text': 'repeated'}, {'key': 'B', 'text': 'published'}, {'key': 'C', 'text': 'celebrated'}]}, {'keys': ['A']})
add('HIW', 90001, 'Local Museum', {'transcript': 'The museum receives over a million [[1]] every year. Most of them come to see the ancient [[2]] collection, which was donated by a local family.',
    'wrong_words': [{'id': 1, 'shown': 'customers', 'correct': 'visitors'}, {'id': 2, 'shown': 'coin', 'correct': 'pottery'}]})
add('WFD', 90001, None, {'text': 'Students must submit their assignments before the end of the week.'}, {'text': 'Students must submit their assignments before the end of the week.'}, flags=['new_question'])
add('WFD', 90002, None, {'text': "The lecture has been moved to the main hall because of the students' feedback."}, {'text': "The lecture has been moved to the main hall because of the students' feedback."})

if __name__ == '__main__':
    root = os.path.dirname(HERE)
    out = os.path.join(root, 'sample')
    os.makedirs(os.path.join(out, 'images'), exist_ok=True)
    # a simple self-drawn chart for the DI sample
    from PIL import Image, ImageDraw
    im = Image.new('RGB', (480, 300), 'white'); d = ImageDraw.Draw(im)
    for i, (name, v) in enumerate([('Spring', 60), ('Summer', 90), ('Autumn', 55), ('Winter', 30)]):
        x = 60 + i * 105; d.rectangle([x, 260 - v * 2.4, x + 60, 260], fill=(200, 55, 30)); d.text((x + 8, 268), name, fill='black'); d.text((x + 18, 244 - v * 2.4), f'{v}k', fill='black')
    d.line([40, 260, 460, 260], fill='black'); d.text((150, 12), 'Bike trips by season (sample)', fill='black')
    im.save(os.path.join(out, 'images', 'sample_DI-90001.png'))
    meta = {'id': 'sample', 'file': 'make_sample.py', 'pages': 0, 'extracted_at': None,
            'sections': [{'part': None, 'header': t, 'code': t, 'count': sum(q['task'] == t for q in Q)} for t in dict.fromkeys(q['task'] for q in Q)],
            'unknown_sections': []}
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, 'sample.json'); json.dump({'source': meta, 'questions': Q}, open(src, 'w'), ensure_ascii=False)
        bank = os.path.join(out, 'bank.json')
        if os.path.exists(bank): os.remove(bank)
        subprocess.run([sys.executable, '-I', os.path.join(HERE, 'merge.py'), bank, src, '--period', '2000-01'], check=True)
