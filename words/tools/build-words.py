#!/usr/bin/env python3
"""Builds words/words.txt from SCOWL, as packaged in the npm package
wordlist-english (MIT; the word lists are SCOWL's, see COPYRIGHT-SCOWL.txt).

    npm pack wordlist-english && tar xzf wordlist-english-*.tgz
    python3 words/tools/build-words.py package/

Keeps English and British words (SCOWL sizes up to 70) of 2 to 13 lowercase
letters, minus abbreviations and offensive words, in three tiers by how
common they are. The computer's level decides which tiers it plays from.
"""
import codecs, json, re, sys
from pathlib import Path

src = Path(sys.argv[1] if len(sys.argv) > 1 else 'package')
out = Path(__file__).resolve().parent.parent / 'words.txt'

# Real two-letter words. SCOWL also has many abbreviations of two letters.
TWO = set('ad ah ai am an as at aw ax ay be bi by de do eh em en er ex fa go ha he hi ho id if in is it jo ka la lo '
          'ma me mi mu my ne no nu of oh oi om on or ow ox pa pi qi re sh si so ta ti to uh um up us we wo xi xu ya ye yo'.split())
# Words with no vowel that are real words, not abbreviations.
NO_VOWEL = set('brr cwm cwms crwth hmm nth psst sh shh'.split())
# Kept out of the game entirely. Written in rot13 so the list isn't plain text.
BLOCK = {codecs.decode(w, 'rot13') for w in '''
shpx shpxf shpxrq shpxre shpxref shpxvat zbgureshpxre fuvg fuvgf fuvggl fuvggrq ohyyfuvg pahg pahgf
gjng gjngf jnaxre jnaxref qvpxurnq pbpx pbpxf pbpxfhpxre chffl chffvrf ovgpu ovgpurf ovgpul onfgneq onfgneqf
fyhg fyhgf jubber jubberf avttre avttref avttn avttnf snt sntf snttbg snttbgf fcvp fcvpf punax punaxf tbbx tbbxf
xvxr xvxrf jrgonpx jrgonpxf erqfxva erqfxvaf fdhnj fdhnjf qlxr qlxrf ergneq ergneqf
nefrubyr nefrubyrf nffubyr nffubyrf ohttre ohttref ohttrel jnax jnaxf jnaxvat gvgf gvggvrf obbof
pyvg pyvgf pyvgbevf fpebghz qvyqb qvyqbf betnfz betnfzf cbea cbeab cbeabtencul uneybgf'''.split()}

TIERS = {1: [10, 20, 35], 2: [40, 50], 3: [55, 60, 70]}

def keep(w):
    if not re.fullmatch(r'[a-z]{2,13}', w) or w in BLOCK:
        return False
    if len(w) == 2:
        return w in TWO
    return bool(re.search('[aeiouy]', w)) or w in NO_VOWEL

seen, tiers = set(), {}
for t, sizes in TIERS.items():
    words = set()
    for size in sizes:
        for variant in ('english', 'british'):
            words |= {w for w in json.loads((src / f'{variant}-words-{size}.json').read_text()) if keep(w)}
    words -= seen
    seen |= words
    tiers[t] = sorted(words)

lines = [
    '# Word Tiles word list: words from SCOWL (http://wordlist.aspell.net/),',
    '# English and British, sizes up to 70. See COPYRIGHT-SCOWL.txt.',
    '# Built by tools/build-words.py. "#1" common words, "#2" less common,',
    "# \"#3\" rare. The computer's level decides which it may play.",
]
for t in (1, 2, 3):
    lines.append(f'#{t}')
    lines += tiers[t]
out.write_text('\n'.join(lines) + '\n')
print({t: len(v) for t, v in tiers.items()}, 'words in', out)
