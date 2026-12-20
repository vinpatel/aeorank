#!/usr/bin/env python3
"""Mechanical lint for knowledge store pages (.okfs/**). Standard library only.

It checks the rules that need no judgment, so a lint session is left with what
does: sibling and concept leakage, journey narrative, figurative wording.

    python 3 <path>/mechanical.py                  # every store page
    python 3 <path>/mechanical.py --changed        # pages changed vs HEAD
    python 3 <path>/mechanical.py .okfs/domains/email.md
    python 3 <path>/mechanical.py --json --only S.LEN,EVO.CAP
    python 3 <path>/mechanical.py --list           # the checks

Exit status is 1 when any page has a failure. Warnings never fail a page
unless --strict is given.
"""
import argparse
import json
import os
import re
import subprocess
import sys

# Sections where sentences are not prose: link lists and catalog rows.
LINK_SECTIONS = {'related', 'implementation references', 'used in'}
SHORT_PARA_SECTIONS = {'architecture', 'pattern description'}
PATH_SECTIONS = {'problem', 'architecture', 'pattern description'}
SCOPE_SECTIONS = {'problem', 'architecture', 'pattern description'}
TENSE_SECTIONS = {'problem', 'architecture', 'pattern description', 'research'}
ABBREV = ('e.g.', 'i.e.', 'etc.', 'vs.', 'cf.', 'fig.', 'no.', 'approx.')
CODE_EXT = (r'ts|js|mjs|cjs|svelte|tf|tfvars|hcl|ya?ml|json|md|mdx|njk|prisma|sql'
            r'|py|sh|spec|env|toml|html|css|svg|png|lock')
# `lib/stores/paywall.svelte.ts`, `store.svelte.ts`, `questions.md.njk`
FILE_RE = re.compile(r'(?<![\w/.\-])((?:[A-Za-z0-9_.\-@]+/)*[A-Za-z0-9_\-][A-Za-z0-9_.\-]*'
                     r'\.(?:' + CODE_EXT + r'))(?![\w/])')
# `modules/auth/invites/list/`, `cortex/fns/calc` -- source-tree paths with no extension
TREE_RE = re.compile(r'(?<![\w/.-])(?:apps|libs|lib|modules|src|cortex|shared|tools|infra'
                     r'|prompts|templates)/[A-Za-z0-9_.\-/@]+')
LINK_RE = re.compile(r'\[([^\]]*)\]\(([^)]*)\)')
CODESPAN_RE = re.compile(r'`[^`\n]*`')
ADR_RE = re.compile(r'\bADR-\d{5}\b')
ADR_LINK_RE = re.compile(r'(?:src|docs)/[^/]+/index\.md$')
EVO_HEAD = ['date', 'adr', 'key decision', 'change']
JOURNEY_RE = re.compile(
    r'\b(no longer|used to|previously|originally|formerly|was replaced|were replaced'
    r'|is superseded|are superseded|was dropped|were dropped|was removed|were removed'
    r'|was introduced|were introduced|was added|were added|has landed|have landed)\b', re.I)
FUTURE_RE = re.compile(r'\b(will|going to|shall)\b', re.I)
SCOPE_RE = re.compile(
    r'\b(belongs? to|is owned by|are owned by|is documented under|are documented under'
    r'|is documented on|are documented on|lives on|live on)\b', re.I)
BOLD_LABEL_RE = re.compile(r'^\s*(?:[-*]\s+)?\*\*[^*]+\*\*\s*(—|:|$)')
NONE_LINES = {'none detected.', 'none documented.'}
TYPES = {'domain', 'subdomain', 'subsystem', 'concept', 'spec'}

CHECKS = [
    ('FM.FIELDS', 'F', 'frontmatter has type, title, description, donts, timestamp'),
    ('FM.TYPE', 'W', 'frontmatter type is one of the known page types'),
    ('FM.PARENT', 'F', 'a non-hub page carries a non-empty parent'),
    ('FM.DESC', 'F', 'the H1 blockquote equals the frontmatter description'),
    ('FM.DESC.FMT', 'W', 'blockquote and description differ only in backticks or spacing'),
    ('FM.DESC.LEN', 'W', 'description is a terse signal (word ceiling)'),
    ('FM.DESC.CODE', 'W', 'description names code identifiers or packages, which an agent reading the code already knows'),
    ('CODE.ID', 'W', 'a section names many code identifiers: types, calls, members, fields, consts, packages'),
    ('PROBLEM.COUNT', 'F', 'Problem holds 3 to 5 sentences'),
    ('S.LEN', 'F', 'no prose sentence exceeds the word limit (a code span is one word)'),
    ('P.LEN', 'F', 'no Architecture / Pattern Description paragraph exceeds the sentence limit'),
    ('EVO.HEAD', 'F', 'Evolution header is exactly Date | ADR | Key Decision | Change'),
    ('EVO.CAP', 'F', 'each Evolution Change cell holds at most N sentences'),
    ('EVO.LINK', 'F', 'each Evolution ADR cell links to an ADR index page'),
    ('TABLE.CELLS', 'W', 'every table row has as many cells as its header'),
    ('ADR.BARE', 'F', 'every ADR-NNNNN is a link to an ADR index page'),
    ('PATH.ARCH', 'F', 'Problem / Architecture / Pattern Description hold no raw source path'),
    ('DASH', 'F', 'no spaced em dash joins clauses in prose or table cells'),
    ('EG', 'F', 'no "e.g." in prose'),
    ('BOLD.LABEL', 'F', 'bold is not a run-in label'),
    ('NONE', 'F', 'Contradictions holds only "None detected." / "None documented."'),
    ('CODEBLOCK', 'F', 'a Concept page\'s code blocks hold 3 to 8 lines'),
    ('SCOPE', 'W', 'no ownership pointer in Problem / Architecture / Pattern Description'),
    ('JOURNEY', 'W', 'no literal journey-narrative phrase in prose sections'),
    ('FUTURE', 'W', 'no literal future-tense phrase in Problem / Architecture / Pattern Description'),
]


# ---------------------------------------------------------------- text helpers

def parse_frontmatter(lines):
    """Return (dict, index of first body line)."""
    if not lines or lines[0].strip() != '---':
        return {}, 0
    fm = {}
    for i in range(1, len(lines)):
        if lines[i].strip() == '---':
            return fm, i + 1
        m = re.match(r'^([A-Za-z_]+):\s?(.*)$', lines[i])
        if m:
            v = m.group(2).strip()
            if len(v) >= 2 and v[0] == v[-1] and v[0] in '"\'':
                v = v[1:-1]
            fm[m.group(1)] = v
    return fm, len(lines)


def section_name(title):
    t = re.sub(r'[^\w\s-]', '', title.strip().lower())
    return re.sub(r'\s+', ' ', t).strip()


def protect(text):
    """Replace code spans with one-word placeholders. Return (text, restore fn)."""
    spans = []

    def rep(m):
        spans.append(m.group(0))
        return '\x00%d\x00' % (len(spans) - 1)

    return CODESPAN_RE.sub(rep, text), lambda s: re.sub(r'\x00(\d+)\x00', lambda m: spans[int(m.group(1))], s)


def drop_urls(text):
    """Keep link text, drop link targets."""
    return LINK_RE.sub(lambda m: m.group(1), text)


def split_sentences(text):
    """Split protected prose on . ! ? — never inside e.g. / i.e. / decimals."""
    out, start, i, n = [], 0, 0, len(text)
    while i < n:
        ch = text[i]
        if ch in '.!?':
            j = i + 1
            while j < n and text[j] in '"\')]}*_':
                j += 1
            if j >= n or text[j].isspace():
                if ch == '.':
                    if text[max(start, i - 5):i + 1].lower().endswith(ABBREV) or \
                            re.search(r'(e\.g|i\.e)$', text[max(start, i - 4):i + 1], re.I):
                        i = j
                        continue
                k = j
                while k < n and text[k].isspace():
                    k += 1
                out.append(text[start:j])
                start = k
                i = k
                continue
        i += 1
    if text[start:].strip():
        out.append(text[start:])
    return [s.strip() for s in out if s.strip()]


def count_words(sent):
    return sum(1 for w in sent.split() if re.search(r'[\w\x00]', w))


def split_row(line):
    s = line.strip()
    if s.startswith('|'):
        s = s[1:]
    if s.endswith('|') and not s.endswith('\\|'):
        s = s[:-1]
    return [c.strip() for c in re.split(r'(?<!\\)\|', s)]


def is_separator(cells):
    return bool(cells) and all(re.match(r'^:?-{3,}:?$', c) for c in cells)


def preview(sent, restore, width=48):
    s = re.sub(r'\s+', ' ', restore(sent)).strip()
    return s if len(s) <= width else s[:width].rstrip() + '…'


def classify_code(tok):
    """Kind of code identifier an inline code span names, or None for prose and domain words.

    An agent that reads the code already knows these; a planner does not need them.
    Routes, status values in plain caps, and ordinary words return None.
    """
    tok = tok.strip()
    if not tok or re.search(r'\s', tok) or '*' in tok or tok in ('e.g', 'i.e'):
        return None
    if tok.startswith('/') or '{' in tok:
        return None  # route template: API knowledge, not code
    if re.match(r'^@[\w.-]+/[\w./-]+$', tok) or re.match(r'^[\w.-]+@[\w.-]+$', tok):
        return 'package'
    if '/' in tok or FILE_RE.fullmatch(tok) or TREE_RE.fullmatch(tok):
        return 'path'
    if re.match(r'^[\w.]+\(.*\)$', tok):
        return 'call'
    if re.fullmatch(r'[A-Z][a-z0-9]+(?:[A-Z][a-za-z0-9]*)+', tok):
        return 'type'
    if re.fullmatch(r'[a-z][a-z0-9]*(?:[A-Z][A-Za-z0-9]*)+', tok) or \
            re.fullmatch(r'[a-z][\w]*(?:\.[a-z][\w]*)+', tok):
        return 'member'
    if re.fullmatch(r'[a-z][a-z0-9]*(?:_[a-z0-9]+)+', tok):
        return 'field'
    if re.fullmatch(r'[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+', tok):
        return 'const'
    return None


# ------------------------------------------------------------------- page lint

def lint_page(rel, root, o):
    with open(os.path.join(root, rel), encoding='utf-8') as fh:
        lines = fh.read().split('\n')
    found = []

    def add(sev, cid, line, msg):
        if not o['want'](cid):
            return
        found.append({'page': rel, 'line': line, 'id': cid, 'severity': sev, 'msg': msg})

    fm, off = parse_frontmatter(lines)
    is_hub = rel.endswith('/index.md')
    code_ids, code_line = {}, {}

    for key in ('type', 'title', 'description', 'donts', 'timestamp'):
        if not fm.get(key):
            add('F', 'FM.FIELDS', 2, 'frontmatter is missing `%s`' % key)
    if fm.get('type') and fm['type'].lower() not in TYPES:
        add('W', 'FM.TYPE', 2, 'unknown page type %r' % fm['type'])
    is_flat = fm.get('type', '').lower() in ('concept', 'spec') or \
        rel.startswith(o['wiki'] + '/concepts/') or rel.startswith(o['wiki'] + '/specs/')
    if not is_hub and not is_flat and not fm.get('parent'):
        add('F', 'FM.PARENT', 2, 'no `parent` on a non-hub domain page')
    if fm.get('description') and count_words(fm['description']) > o['max_desc']:
        add('W', 'FM.DESC.LEN', 4, 'description has %d words (ceiling %d)'
            % (count_words(fm['description']), o['max_desc']))
    if fm.get('description'):
        # An agent reading the code already knows the packages; a description that lists them is not load-bearing.
        n_code = len(CODESPAN_RE.findall(fm['description'])) + len(re.findall(r'@[\w.-]+/[\w-]+', fm['description']))
        if n_code >= 2:
            add('W', 'FM.DESC.CODE', 4, 'description names %d code identifiers or packages' % n_code)

    body = lines[off:]
    h1 = next((i for i, l in enumerate(body) if l.strip().startswith('# ')), None)
    if h1 is not None:
        for j in range(h1 + 1, min(h1 + 4, len(body))):
            s = body[j].strip()
            if s.startswith('>'):
                bq, de = s[1:].strip(), fm.get('description', '')

                def norm(t):
                    return re.sub(r'\s+', ' ', t.replace('`', '')).strip().rstrip('.')

                if de and bq != de:
                    if norm(bq) == norm(de):
                        add('W', 'FM.DESC.FMT', off + j + 1, 'blockquote and description differ only in formatting')
                    else:
                        add('F', 'FM.DESC', off + j + 1, 'blockquote differs from frontmatter description')
                break
            if s:
                break

    state = {'section': '', 'in_code': False, 'code_start': 0, 'problem': 0}

    def close_problem():
        n = state['problem']
        if state['section'] == 'problem' and n and not o['min_problem'] <= n <= o['max_problem']:
            add('F', 'PROBLEM.COUNT', 0, 'Problem has %d sentences' % n)

    def sentences_of(text):
        pt, restore = protect(drop_urls(text))
        return [(count_words(s), s, restore) for s in split_sentences(pt)]

    def check_prose(text, line, name):
        """Sentence length everywhere, paragraph length in the short sections."""
        if not name or name in LINK_SECTIONS or name in ('contradictions', 'subsystems'):
            return 0
        sents = sentences_of(text)
        if name == 'problem':
            state['problem'] += len(sents)
        for n, s, restore in sents:
            if n > o['max_words']:
                add('F', 'S.LEN', line, '%d words: %s' % (n, preview(s, restore)))
        if name in SHORT_PARA_SECTIONS and len(sents) > o['max_sents']:
            add('F', 'P.LEN', line, 'paragraph holds %d sentences' % len(sents))
        return len(sents)

    def lexical(text, line, name):
        """Line-shaped rules. `text` is one prose line or one table cell."""
        if not name or name in LINK_SECTIONS or name == 'subsystems':
            return
        if o['max_code'] >= 0:
            bucket = code_ids.setdefault(name, {})
            for m in CODESPAN_RE.finditer(text):
                kind = classify_code(m.group(0)[1:-1])
                if kind:
                    bucket.setdefault(kind, set()).add(m.group(0)[1:-1].strip())
                    code_line.setdefault(name, line)
        plain = drop_urls(text)
        links = [(m.start(1), m.end(1), m.group(2)) for m in LINK_RE.finditer(text)]
        for m in ADR_RE.finditer(text):
            ok = any(a <= m.start() < b and ADR_LINK_RE.search(u) for a, b, u in links)
            if not ok:
                add('F', 'ADR.BARE', line, '%s is not a link to an ADR index page' % m.group(0))
        if name == 'contradictions':
            return
        if ' — ' in plain:
            add('F', 'DASH', line, 'spaced em dash joins clauses')
        if re.search(r'\be\.g\.', plain):
            add('F', 'EG', line, '"e.g." in prose')
        m = BOLD_LABEL_RE.match(text)
        if m:
            # The skeleton mandates `- **Name**:` anti-pattern rows; only a bare or dash-led label is a failure.
            add('W' if m.group(1) == ':' else 'F', 'BOLD.LABEL', line, 'bold run-in label')
        if name in PATH_SECTIONS:
            for m in FILE_RE.finditer(plain):
                tok = m.group(1)
                if tok.startswith(('../', './', '/')) or tok.startswith('http'):
                    continue
                add('F', 'PATH.ARCH', line, 'raw source path %s' % tok)
            for m in TREE_RE.finditer(plain):
                if not m.group(0).startswith(o['wiki']):
                    add('F', 'PATH.ARCH', line, 'raw source path %s' % m.group(0))
        nocode = CODESPAN_RE.sub(' ', plain)
        if name in SCOPE_SECTIONS and SCOPE_RE.search(nocode):
            add('W', 'SCOPE', line, 'ownership pointer: %s' % SCOPE_RE.search(nocode).group(0)) # type: ignore
        if name in TENSE_SECTIONS:
            m = JOURNEY_RE.search(nocode)
            if m:
                add('W', 'JOURNEY', line, 'journey phrase: %s' % m.group(0))
            if name != 'research':
                m = FUTURE_RE.search(nocode)
                if m:
                    add('W', 'FUTURE', line, 'future phrase: %s' % m.group(0))

    def table(rows):
        if len(rows) < 2:
            return
        name = state['section']
        head = [c.lower() for c in split_row(rows[0][1])]
        if not is_separator(split_row(rows[1][1])):
            return
        evo = name == 'evolution'
        if evo and head != EVO_HEAD:
            add('F', 'EVO.HEAD', rows[0][0], 'header is "%s"' % ' | '.join(split_row(rows[0][1])))
        adr_col = head.index('adr') if 'adr' in head else -1
        for line, raw in rows[2:]:
            cells = split_row(raw)
            if len(cells) != len(head):
                add('W', 'TABLE.CELLS', line, 'row has %d cells, header has %d' % (len(cells), len(head)))
            if evo and adr_col >= 0 and adr_col < len(cells):
                urls = [u for _t, u in LINK_RE.findall(cells[adr_col])]
                if not any(ADR_LINK_RE.search(u) for u in urls):
                    add('F', 'EVO.LINK', line, 'ADR cell is not a link to an ADR index page')
            for ci, cell in enumerate(cells):
                if not cell or not name or name in LINK_SECTIONS:
                    continue
                for n, s, restore in sentences_of(cell):
                    if n > o['max_words']:
                        add('F', 'S.LEN', line, '%d words in a table cell: %s' % (n, preview(s, restore)))
                if evo and ci < len(head) and head[ci] == 'change':
                    k = len(split_sentences(protect(drop_urls(cell))[0]))
                    if k > o['max_change']:
                        add('F', 'EVO.CAP', line, 'Change cell holds %d sentences' % k)
                lexical(cell, line, name)

    para, para_line = [], 0

    def flush():
        nonlocal para, para_line
        if para:
            check_prose(' '.join(l.strip() for l in para), para_line, state['section'])
        para, para_line = [], 0

    i = 0
    while i < len(body):
        raw, s, ln = body[i], body[i].strip(), off + i + 1
        if s.startswith('```') or s.startswith('~~~'):
            flush()
            if state['in_code']:
                n = ln - state['code_start'] - 1
                if fm.get('type', '').lower() == 'concept' and not 3 <= n <= 8:
                    add('F', 'CODEBLOCK', state['code_start'], 'code block holds %d lines' % n)
            else:
                state['code_start'] = ln
            state['in_code'] = not state['in_code']
            i += 1
            continue
        if state['in_code']:
            i += 1
            continue
        m = re.match(r'^(#{1,6})\s+(.*)$', s)
        if m:
            flush()
            if len(m.group(1)) == 2:
                close_problem()
                state['section'] = section_name(m.group(2))
                state['problem'] = 0
            i += 1
            continue
        if s.startswith('|'):
            flush()
            rows = []
            while i < len(body) and body[i].strip().startswith('|'):
                rows.append((off + i + 1, body[i]))
                i += 1
            table(rows)
            continue
        if not s or s.startswith('>'):
            flush()
            i += 1
            continue
        if re.match(r'^(-|\*|\d+\.)\s', s):
            flush()
            para, para_line = [raw], ln
            if state['section'] == 'contradictions':
                if re.sub(r'^(-|\*|\d+\.)\s+', '', s).strip().lower() not in NONE_LINES:
                    add('F', 'NONE', ln, 'Contradictions holds %r' % s)
            else:
                lexical(raw, ln, state['section'])
            i += 1
            continue
        if state['section'] == 'contradictions':
            if s.lower() not in NONE_LINES:
                add('F', 'NONE', ln, 'Contradictions holds %r' % s)
            i += 1
            continue
        if not para:
            para_line = ln
            lexical(raw, ln, state['section'])
        para.append(raw)
        i += 1
    for name, bucket in code_ids.items():
        total = sum(len(v) for v in bucket.values())
        if total >= max(1, o['max_code']):
            kinds = ', '.join('%d %s' % (len(bucket[k]), k)
                              for k in ('package', 'path', 'call', 'type', 'member', 'field', 'const') if k in bucket)
            sample = ', '.join(sorted(x for v in bucket.values() for x in v)[:12])
            add('W', 'CODE.ID', code_line.get(name, 0),
                '%s names %d code identifiers (%s): %s' % (name or 'intro', total, kinds, sample))
    close_problem()
    return found


# ----------------------------------------------------------------------- entry

def default_root():
    """The repo root — placement-independent, anchored like --changed's git calls."""
    out = subprocess.run(['git', 'rev-parse', '--show-toplevel'], capture_output=True, text=True)
    return out.stdout.strip() or os.getcwd()


def iter_pages(root, args):
    if args.pages:
        return [p if p.startswith(args.wiki) else os.path.join(args.wiki, p) for p in args.pages]
    if args.changed:
        out = subprocess.run(['git', 'status', '--porcelain', '--', args.wiki + '/'],
                             cwd=root, capture_output=True, text=True).stdout
        pages = [row[3:].strip() for row in out.splitlines()]
        return sorted({p for p in pages if p.endswith('.md') and not p.endswith('log.md')
                       and os.path.isfile(os.path.join(root, p))})
    pages = []
    for dp, _dn, fn in os.walk(os.path.join(root, args.wiki)):
        pages += [os.path.relpath(os.path.join(dp, f), root) for f in fn
                  if f.endswith('.md') and f != 'log.md']
    return sorted(pages)


def main(argv=None):
    ap = argparse.ArgumentParser(description='Mechanical lint for knowledge store pages.')
    ap.add_argument('pages', nargs='*', help='page paths; default is every store page')
    ap.add_argument('--changed', action='store_true', help='only pages changed vs HEAD')
    ap.add_argument('--wiki', default='.okfs', help='store dir under root (default .okfs)')
    ap.add_argument('--root', default=default_root(), help='repo root (default: git toplevel)')
    ap.add_argument('--max-words', type=int, default=25, help='words per sentence (default 25)')
    ap.add_argument('--max-sents', type=int, default=6, help='sentences per paragraph (default 6)')
    ap.add_argument('--max-change', type=int, default=2, help='sentences per Evolution Change cell (default 2)')
    ap.add_argument('--max-desc', type=int, default=40, help='description words before a warning (default 40)')
    ap.add_argument('--problem', default='3-5', help='Problem sentence range (default 3-5)')
    ap.add_argument('--max-code', type=int, default=5,
                    help='code identifiers a section may name before a warning; 0 lists every one, -1 disables (default 5)')
    ap.add_argument('--only', default='', help='comma-separated check ids or prefixes')
    ap.add_argument('--skip', default='', help='comma-separated check ids or prefixes')
    ap.add_argument('--strict', action='store_true', help='warnings fail the run')
    ap.add_argument('--json', action='store_true', help='machine-readable output')
    ap.add_argument('--quiet', action='store_true', help='summary only')
    ap.add_argument('--list', action='store_true', help='print the checks and exit')
    args = ap.parse_args(argv)
    if args.list:
        for cid, sev, desc in CHECKS:
            print('%-14s %s  %s' % (cid, sev, desc))
        return 0
    lo, hi = (int(x) for x in args.problem.split('-'))
    only = [x.strip().upper() for x in args.only.split(',') if x.strip()]
    skip = [x.strip().upper() for x in args.skip.split(',') if x.strip()]

    def want(cid):
        return (not only or any(cid.upper().startswith(p) for p in only)) and \
               not any(cid.upper().startswith(p) for p in skip)

    o = {'max_words': args.max_words, 'max_sents': args.max_sents, 'max_change': args.max_change,
         'max_desc': args.max_desc, 'max_code': args.max_code, 'min_problem': lo, 'max_problem': hi,
         'wiki': args.wiki, 'want': want}
    pages = iter_pages(args.root, args)
    findings = []
    for rel in pages:
        try:
            findings += lint_page(rel, args.root, o)
        except (OSError, UnicodeDecodeError) as e:
            findings.append({'page': rel, 'line': 0, 'id': 'IO', 'severity': 'F', 'msg': str(e)})
    fails = [f for f in findings if f['severity'] == 'F']
    warns = [f for f in findings if f['severity'] == 'W']
    bad = {f['page'] for f in fails}
    if args.json:
        print(json.dumps({'pages': len(pages), 'failing_pages': sorted(bad), 'findings': findings}, indent=1))
    else:
        if not args.quiet:
            for f in findings:
                print('%s %s:%d %s %s' % (f['severity'], f['page'], f['line'], f['id'], f['msg']))
        print('%d pages · %d clean · %d failing · %d failures · %d warnings'
              % (len(pages), len(pages) - len(bad), len(bad), len(fails), len(warns)))
    return 1 if fails or (args.strict and warns) else 0


if __name__ == '__main__':
    sys.exit(main())
