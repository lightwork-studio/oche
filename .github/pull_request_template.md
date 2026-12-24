## Change

For a roadmap task, start the PR title with its ID (for example `M1.T2: …`) and tick its line in
`docs/roadmap.md`. Otherwise describe the problem, the expected outcome and the scope.

## Validation

List the commands you ran and their results, and the regression case you checked. For visible
changes, link screenshots from the `pr-screenshots` branch. For save data, assets or credentials, include the evidence that
`docs/review-and-merge.md` asks for.

## Risk and recovery

Classify this as one of: routine; additional review (name the area from
`docs/review-and-merge.md`); additive gate change; or gate change that needs approval. Explain how
to revert or recover.

## Review

Record the reviewer, the reviewed commit, the findings and what happened to each, plus each
review or CI round. Note any changes after review.

Before merging to `main`, verify every item under "Merging" in `docs/review-and-merge.md`: a passing
`check` on the exact head, resolved feedback, a current base, a green `main`, the task ticked with
this PR number, and approval when the change needs it. Before merging to a feature branch, verify what
"Feature branches" there asks for.
