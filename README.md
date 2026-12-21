# Flawd Bot

This repository forwards issue, pull request, and comment events to ClawSweeper through `.github/workflows/clawsweeper-dispatch.yml`.

Command comments have their own concurrency group per comment. Issue and pull request updates share a group per event type and item, so edits and new revisions supersede earlier updates without cancelling command dispatch. Bot label events use separate groups even when their dispatch job is skipped, preventing them from replacing pending human-triggered dispatches.

## Checks

Run the checks with Node.js 24 and npm.

```sh
npm ci --ignore-scripts
npm test
```

Tests use GitHub's expression evaluator on synthetic events to check concurrency groups, cancellation, job eligibility and the supersession flag sent to the queue. CI runs these checks on pull requests and pushes to `main` without dispatching events or using application credentials.

The [shared ClawSweeper dispatcher](https://github.com/openclaw/clawsweeper/blob/main/docs/target-dispatcher.md) owns the event payload and delivery protocol. Keep the canonical workflow filename for OIDC verification.
