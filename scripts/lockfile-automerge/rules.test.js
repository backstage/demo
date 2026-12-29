const test = require('node:test');
const assert = require('node:assert/strict');
const { findRuleProblems } = require('./rules');

function commit(overrides = {}) {
  return {
    sha: 'abc123',
    author: { login: 'renovate[bot]' },
    committer: { login: 'web-flow' },
    commit: { verification: { verified: true } },
    ...overrides,
  };
}

function eligible() {
  return {
    pr: { user: { login: 'renovate[bot]' }, labels: [], commits: 1 },
    files: [{ filename: 'yarn.lock' }],
    commits: [commit()],
  };
}

test('allows a lock file only PR from a bot', () => {
  assert.deepEqual(findRuleProblems(eligible()), []);
});

test('allows Dependabot PRs', () => {
  const input = eligible();
  input.pr.user.login = 'dependabot[bot]';
  input.commits = [commit({ author: { login: 'dependabot[bot]' } })];
  assert.deepEqual(findRuleProblems(input), []);
});

test('blocks the opt-out label', () => {
  const input = eligible();
  input.pr.labels = [{ name: 'dependencies' }, { name: 'do-not-automerge' }];
  assert.match(findRuleProblems(input).join(), /do-not-automerge/);
});

test('blocks PRs with more commits than the API can list', () => {
  const input = eligible();
  input.pr.commits = 251;
  assert.match(findRuleProblems(input).join(), /more than 250 commits/);
});

test('blocks PRs not opened by a dependency bot', () => {
  const input = eligible();
  input.pr.user.login = 'someone';
  input.commits = [commit({ author: { login: 'someone' } })];
  assert.match(findRuleProblems(input).join(), /not a dependency bot/);
});

test('blocks changes to other files', () => {
  const input = eligible();
  input.files.push({ filename: 'package.json' });
  assert.match(findRuleProblems(input).join(), /other than yarn\.lock/);
});

test('blocks a PR with no changed files', () => {
  const input = eligible();
  input.files = [];
  assert.match(findRuleProblems(input).join(), /other than yarn\.lock/);
});

test('blocks renaming another file to yarn.lock', () => {
  const input = eligible();
  input.files = [{ filename: 'yarn.lock', previous_filename: 'package.json' }];
  assert.match(findRuleProblems(input).join(), /package\.json/);
});

test('blocks commits by someone else', () => {
  const input = eligible();
  input.commits.push(commit({ sha: 'def456', author: { login: 'someone' } }));
  assert.match(findRuleProblems(input).join(), /not made by.*def456/);
});

test('blocks commits by the other bot', () => {
  const input = eligible();
  input.commits = [commit({ author: { login: 'dependabot[bot]' } })];
  assert.match(findRuleProblems(input).join(), /not made by/);
});

test('blocks commits not committed by GitHub', () => {
  const input = eligible();
  input.commits = [commit({ committer: { login: 'renovate[bot]' } })];
  assert.match(findRuleProblems(input).join(), /not made by/);
});

test('blocks unverified commits', () => {
  const input = eligible();
  input.commits = [commit({ commit: { verification: { verified: false } } })];
  assert.match(findRuleProblems(input).join(), /not made by/);
});

test('blocks commits with no linked GitHub account', () => {
  const input = eligible();
  input.commits = [commit({ author: null })];
  assert.match(findRuleProblems(input).join(), /not made by/);
});
