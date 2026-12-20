## objective

The first option that fully works is named — between same-size options, the one correct on edge cases. No code exists yet.

<forbidden>
- add a dependency for a few lines
- cut the guards:
  - validation at trust boundaries
  - error handling that prevents data loss
  - security
  - accessibility
  - the calibration real hardware needs
  - anything the user asked for
</forbidden>

<rungs>
  <rung order="1">Nothing needs it: skip it. A vague request: the smallest version that does the core job.</rung>
  <rung order="2">The codebase has it: use it the way the surrounding code does.</rung>
  <rung order="3">The standard library has it: use it. The codebase's own way wins.</rung>
  <rung order="4">The platform does it: use it.</rung>
  <rung order="5">An installed dependency does it: use it.</rung>
  <rung order="6">One line a reader gets at a glance: write that line.</rung>
  <rung order="7">Nothing above holds: write the minimum code that works.</rung>
</rungs>

<result>
  a named option: the first rung that holds, concrete for this change, violating nothing in forbidden
</result>
