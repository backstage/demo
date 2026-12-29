const test = require('node:test');
const assert = require('node:assert/strict');
const checkPr = require('./check-pr');

const NOW = Date.now();
const DAY = 86400e3;

const files = {
  '.yarnrc.yml': 'npmMinimalAgeGate: 3d\n',
  'yarn.lock': '"a@npm:1.0.0":\n  resolution: "a@npm:1.0.0"\n',
};
const headLock = '"a@npm:2.0.0":\n  resolution: "a@npm:2.0.0"\n';

function fakeGithub({ pr = {}, changedFiles, getContent } = {}) {
  const calls = [];
  const api = {
    pulls: {
      get: async params => {
        calls.push(['get', params]);
        return {
          data: {
            user: { login: 'renovate[bot]' },
            labels: [],
            commits: 1,
            head: { sha: 'abc123' },
            ...pr,
          },
        };
      },
      listFiles: 'listFiles',
      listCommits: 'listCommits',
    },
    repos: {
      getContent: async params => {
        calls.push(['getContent', params]);
        return getContent ? getContent(params) : { data: headLock };
      },
    },
  };
  return {
    calls,
    rest: api,
    paginate: async (endpoint, params) => {
      calls.push([endpoint, params]);
      if (endpoint === 'listFiles') {
        return changedFiles ?? [{ filename: 'yarn.lock' }];
      }
      return [
        {
          sha: 'abc123',
          author: { login: 'renovate[bot]' },
          committer: { login: 'web-flow' },
          commit: { verification: { verified: true } },
        },
      ];
    },
  };
}

function fakeCore() {
  const outputs = {};
  return { outputs, info: () => {}, setOutput: (k, v) => (outputs[k] = v) };
}

function run(github, publishedAgo = 4 * DAY) {
  const core = fakeCore();
  const result = checkPr({
    github,
    context: { repo: { owner: 'backstage', repo: 'demo' } },
    core,
    pullNumber: 7,
    readFile: path => files[path],
    getPublishTimes: async () => ({
      '2.0.0': new Date(NOW - publishedAgo).toISOString(),
    }),
  });
  return result.then(r => ({ ...r, outputs: core.outputs }));
}

test('passes an eligible PR and outputs the checked commit', async () => {
  const github = fakeGithub();
  const { outputs } = await run(github);
  assert.deepEqual(outputs, { ok: 'true', sha: 'abc123' });
  const content = github.calls.find(([name]) => name === 'getContent')[1];
  assert.equal(content.ref, 'abc123');
  assert.equal(content.path, 'yarn.lock');
});

test('does not download the lock file when a rule fails', async () => {
  const github = fakeGithub({ changedFiles: [{ filename: 'package.json' }] });
  const { outputs, problems } = await run(github);
  assert.deepEqual(outputs, { ok: 'false', sha: 'abc123' });
  assert.match(problems.join(), /other than yarn\.lock/);
  assert.equal(
    github.calls.some(([name]) => name === 'getContent'),
    false,
  );
});

test('fails the PR when a new version is too young', async () => {
  const { outputs, problems } = await run(fakeGithub(), DAY);
  assert.equal(outputs.ok, 'false');
  assert.match(problems.join(), /published/);
});

test('throws when the lock file is not returned as text', async () => {
  const github = fakeGithub({ getContent: () => ({ data: { content: 'x' } }) });
  await assert.rejects(run(github), /raw text/);
});

test('throws on a missing PR number', async () => {
  await assert.rejects(
    checkPr({
      github: fakeGithub(),
      context: { repo: {} },
      core: fakeCore(),
      pullNumber: NaN,
    }),
    /Not a PR number/,
  );
});
