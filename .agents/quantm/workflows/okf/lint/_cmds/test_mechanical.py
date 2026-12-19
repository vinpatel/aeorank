#!/usr/bin/env python3
"""Self-check for mechanical.py: --wiki threading, docs/ ADR links, scoped-package rule.

Lives beside the installed script; it is not part of the seed, so installs never ship or conflict on it.
shortcut: gates this installed copy only — if the seed copy in apps/loop/src/prompts gains the same
logic, this file does not follow it; revisit when the seed and install converge.
"""
import json
import os
import shutil
import subprocess
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mechanical.py')

PAGE = '''---
type: domain
title: Fixture
description: Uses @scope/pkg and `some_file.ts` for the work.
donts: none
timestamp: 2026-12-16
parent: root
---
# Fixture

> Uses @scope/pkg and some_file.ts for the work.

## Problem

ADR-00001 is bare. [ADR-00002](docs/20261215-02-cmds-tools-dir/index.md) is linked. One more sentence to hold the count steady here.

## Evolution

| Date | ADR | Key Decision | Change |
| --- | --- | --- | --- |
| 2026-12-16 | [ADR-00002](docs/20261215-02-cmds-tools-dir/index.md) | chose the docs layout | one sentence |
'''


def repo():
    root = tempfile.mkdtemp()
    os.makedirs(os.path.join(root, 'wk'))
    os.makedirs(os.path.join(root, 'docs', '20261215-02-cmds-tools-dir'))
    with open(os.path.join(root, 'wk', 'domain.md'), 'w') as fh:
        fh.write(PAGE)
    with open(os.path.join(root, 'docs', '20261215-02-cmds-tools-dir', 'index.md'), 'w') as fh:
        fh.write('x\n')
    subprocess.run(['git', '-C', root, 'init', '-q'], check=True)
    subprocess.run(['git', '-C', root, 'add', '-A'], check=True)
    subprocess.run(['git', '-C', root, '-c', 'user.email=f@x', '-c', 'user.name=f', 'commit', '-qm', 'init'],
                   check=True)
    return root


def run(root, *flags):
    out = subprocess.run(['python3', SCRIPT, '--root', root, *flags], capture_output=True, text=True)
    return json.loads(out.stdout)


class MechanicalWiki(unittest.TestCase):
    def setUp(self):
        self.root = repo()
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)

    def test_docs_links_pass_and_bare_fails(self):
        r = run(self.root, '--wiki', 'wk', '--only', 'ADR.BARE,EVO.LINK', '--json')
        self.assertEqual([f['id'] for f in r['findings']], ['ADR.BARE'])
        self.assertEqual(r['findings'][0]['msg'], 'ADR-00001 is not a link to an ADR index page')

    def test_scoped_package_counts_as_code(self):
        r = run(self.root, '--wiki', 'wk', '--only', 'FM.DESC.CODE', '--json')
        self.assertEqual([f['id'] for f in r['findings']], ['FM.DESC.CODE'])

    def test_changed_honors_wiki(self):
        with open(os.path.join(self.root, 'wk', 'domain.md'), 'a') as fh:
            fh.write('\n')
        r = run(self.root, '--wiki', 'wk', '--changed', '--json')
        self.assertEqual(r['pages'], 1)

    def test_root_defaults_to_git_toplevel(self):
        out = subprocess.run(['python3', SCRIPT, '--wiki', 'wk', '--json'],
                             cwd=self.root, capture_output=True, text=True)
        self.assertEqual(json.loads(out.stdout)['pages'], 1)


if __name__ == '__main__':
    unittest.main()
