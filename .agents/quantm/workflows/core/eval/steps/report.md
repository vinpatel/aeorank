<objective>
A full breakdown that will help us evaluate the current flow + instructions.
</objective>

Load the `krisp` skill and report as per its instructions

**Per-step metrics, reported in loop step order:**

- Time
- Tokens
- Agonizing
- Per-step cost
- Path flown
- Observed Failures

**Structure:**

- The first line identifies the loop the flight actually entered.
- Flags are listed beside the steps they apply to.

**Baseline:** If no earlier record exists for this loop + harness + model combination, close the report with "baseline recorded."

**Observations:** The report must include feedback on what you observed over the run + how can the quality of workflow be improved (actionable, not opinion).
