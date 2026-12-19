## objective

Sanity returns all green: every item marked.

<checklist>
- [ ] validation at trust boundaries — every boundary the change crosses is named; every input across one is checked: type, range, shape
- [ ] error handling that prevents data loss — every write, delete, and migration the change touches fails safe; no path destroys or corrupts data
- [ ] security — auth checks hold, queries are injection-safe, secrets stay out of code
- [ ] accessibility — labels, keyboard paths, and semantics hold on every surface the change touches
- [ ] the calibration real hardware needs — what real hardware demands stays in the change
- [ ] anything the user asked for — every requirement named in scope exists in the change
</checklist>
