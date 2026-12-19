{% if kind == 'eval' %}
## objective

The flight is the test.

The change is flown and judged on the behavior it adds: run it on the case, check what it does. The case is the use case the change adds or the edge case the change fixes. One flight on the case, not coverage.
{% elif kind == 'deterministic' %}
## objective

The commands run green, and a test exists that fails when the new logic breaks.

Load the step's commands — the cmds power-up. Run every command; each must pass. No commands returned: the assert-based self-check runs alone. The test's case is the use case the change adds or the edge case the change fixes: its input and expected result come from that case. One good test, not coverage.
{% else %}
## objective

A test exists that fails when the new logic breaks.

The test's case is the use case the change adds or the edge case the change fixes: its input and expected result come from that case. Logic with a branch, a loop, a parser, money, or security leaves one small test or an assert-based self-check. One good test, not coverage.
{% endif %}
