## objective

The smallest complete change exists, and everything it breaks is fixed.

- Write the minimum that works.
- Fix only what sanity flagged.
- Fix every caller, test, and fixture the change breaks.
- Bug fix: grep every caller before you edit; fix the root cause once in shared code, never in one caller.
- Code you move or merge keeps its error handling and validation.
- Keep values in the form the platform already gives you.
- Mark known limits with a comment: `shortcut: <limit>, <when to upgrade>`.
- Comment only the why the code cannot show, one line.
