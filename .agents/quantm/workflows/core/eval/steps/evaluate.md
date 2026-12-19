<frame>
  The run has completed, and the report is ready for your review. Your job is to help us improve the next run. Time and token consumption — and the metrics around them — are always a concern so data around them is a good start. 
</frame>

<objective>
Every item on the checklist measured.
Meaningful analysis from first principles are done.
</objective>

<commands>
`leap({ cmds: { name: 'core', routine: 'eval', step: 'evaluate' } })` - the step's commands.
</commands>

<checklist>
- [ ] Workflow
  - [ ] the user request, as written
  - [ ] the initial prompt the flight started with
  - [ ] provider, model, effort
  - [ ] time taken to finish the workflow
  - [ ] total token consumption, with breakdown
- [ ] Workflow steps
  - [ ] time taken
  - [ ] prompt breakdown
  - [ ] tool calls (breakdown)
- [ ] anything else that helps evaluate and improve the instructions
</checklist>

Read what the harness kept for the flight. Go through the checklist one item at a time; every item lands measured. The checklist is the minimum: point out anything else the session shows that helps the user evaluate and improve the instructions.
