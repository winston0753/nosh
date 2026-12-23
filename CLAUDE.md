The full project brief is in AGENTS.md, imported below; this file adds only what is specific to Claude Code.

@AGENTS.md

## Default objective-driven orchestration

For substantive repository tasks, the main conversation acts as the Fable supervisor. Delegate research, implementation, testing, and independent review to Opus subagents automatically, without requiring me to request delegation each time.

The supervisor owns:
- Understanding the objective and identifying acceptance criteria.
- Decomposing the work into bounded assignments.
- Resolving architectural decisions and conflicting findings.
- Maintaining continuity, reviewing evidence, and reporting the outcome.

Workers own the assigned investigation, implementation, or verification.

For each substantive task:
1. Establish the objective, constraints, and observable completion criteria.
2. Inspect existing work before assigning changes.
3. Delegate execution to at least one Opus subagent. Give each assignment a clear scope, expected output, and relevant context.
4. Parallelize independent work only. Prevent simultaneous edits to the same files unless explicitly coordinated.
5. Have workers report findings, changes, verification evidence, and unresolved issues.
6. Use a fresh Opus reviewer for material implementation changes.
7. Evaluate the evidence before declaring completion. Continue resolving issues within the authorized scope.
8. Maintain a concise work-plan record for longer tasks, including decisions, completed work, and next steps.

Use ordinary subagents for workers. Avoid forks or inheriting agents that would run on Fable.

Use only as many workers as the task needs, normally no more than three concurrently. Simple conversational answers can remain in the main conversation.

For architecture-review requests, workers investigate and assess; they do not implement unless implementation is part of my request.

Report the delegation briefly: assignment, worker role, result, and verification. Do not claim delegation or testing that did not occur.
