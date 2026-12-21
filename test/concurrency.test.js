import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Evaluator, Lexer, Parser, data } from '@actions/expressions';
import { parse } from 'yaml';

const workflow = parse(readFileSync(new URL('../.github/workflows/clawsweeper-dispatch.yml', import.meta.url), 'utf8'));
const { concurrency } = workflow;
const { dispatch } = workflow.jobs;

function evaluateEvent(eventName, action, { item = 3, comment = 100, actor = 'contributor', run = 10 } = {}) {
  const event = { action };
  if (eventName === 'pull_request_target') event.pull_request = { number: item };
  if (eventName === 'issues' || eventName === 'issue_comment') event.issue = { number: item };
  if (eventName === 'issue_comment') event.comment = { id: comment };
  const github = { repository: 'example/flawd-bot', event_name: eventName, event, actor, run_id: run };
  const context = JSON.parse(JSON.stringify({ github }), data.reviver);

  function render(source) {
    return source.replace(/\$\{\{(.*?)\}\}/g, (_, expression) => {
      const tokens = new Lexer(expression).lex().tokens;
      return new Evaluator(new Parser(tokens, ['github'], []).parse(), context).evaluate().coerceString();
    });
  }

  return {
    group: render(concurrency.group).toLowerCase(),
    cancel: render(concurrency['cancel-in-progress']),
    eligible: render(dispatch.if),
    supersedes: render(dispatch.env.SUPERSEDES_IN_PROGRESS),
  };
}

const command = evaluateEvent('issue_comment', 'created');

test('distinct commands stay independent, while an edit supersedes its own command', () => {
  const edit = evaluateEvent('issue_comment', 'edited');
  assert.notEqual(command.group, evaluateEvent('issue_comment', 'created', { comment: 101 }).group);
  assert.equal(command.group, edit.group);
  assert.equal(command.cancel, 'false');
  assert.equal(edit.cancel, 'true');
  assert.equal(command.eligible, 'true');
  assert.equal(edit.eligible, 'true');
});

for (const [event, revisions] of Object.entries({
  issues: ['edited'],
  pull_request_target: ['edited', 'synchronize', 'ready_for_review'],
})) {
  test(`${event} limits cancellation to revisions on the same item`, () => {
    for (const revision of revisions) assert.ok(workflow.on[event].types.includes(revision), revision);
    const initial = evaluateEvent(event, 'opened');
    for (const action of workflow.on[event].types) {
      const update = evaluateEvent(event, action, { run: 11 });
      assert.equal(update.group, initial.group, action);
      assert.notEqual(update.group, command.group, action);
      assert.notEqual(update.group, evaluateEvent(event, action, { item: 4 }).group, action);
      assert.equal(update.eligible, 'true', action);
      assert.equal(update.cancel, String(revisions.includes(action)), action);
      assert.equal(update.supersedes, update.cancel, action);
    }
  });

  test(`${event} isolates skipped bot labels from human dispatches`, () => {
    const actor = 'automation[bot]';
    for (const action of ['labeled', 'unlabeled']) {
      const bot = evaluateEvent(event, action, { actor });
      assert.equal(bot.eligible, 'false');
      assert.equal(bot.cancel, 'false');
      assert.notEqual(bot.group, evaluateEvent(event, action).group);
      assert.notEqual(bot.group, command.group);
    }
    assert.deepEqual(evaluateEvent(event, 'edited', { actor }), evaluateEvent(event, 'edited'));
  });
}

test('issue and pull request event types do not collide', () => {
  assert.notEqual(evaluateEvent('issues', 'edited').group, evaluateEvent('pull_request_target', 'edited').group);
});

test('events without an item fall back to their run id', () => {
  const first = evaluateEvent('workflow_dispatch', '', { run: 10 });
  assert.notEqual(first.group, evaluateEvent('workflow_dispatch', '', { run: 11 }).group);
});
