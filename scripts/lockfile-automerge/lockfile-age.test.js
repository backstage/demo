const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseDuration,
  parseYarnrc,
  isPreapproved,
  parseResolutions,
  parseResolution,
  findAgeProblems,
} = require('./lockfile-age');

const DAY = 86400e3;
const NOW = Date.parse('2026-12-29T12:00:00Z');

const yarnrc = `npmMinimalAgeGate: 3d

npmPreapprovedPackages:
  - '@backstage/*'
  - nunjitsu
`;

function lock(...resolutions) {
  return resolutions
    .map(r => `"${r}":\n  version: 1.0.0\n  resolution: "${r}"\n`)
    .join('\n');
}

function publishedDaysAgo(days) {
  return new Date(NOW - days * DAY).toISOString();
}

test('parseDuration reads units and defaults to minutes', () => {
  assert.equal(parseDuration('3d'), 3 * DAY);
  assert.equal(parseDuration('12h'), 12 * 3600e3);
  assert.equal(parseDuration('90'), 90 * 60e3);
  assert.throws(() => parseDuration('soon'), /Cannot parse/);
});

test('parseYarnrc reads the age gate and preapproved packages', () => {
  assert.deepEqual(parseYarnrc(yarnrc), {
    minAgeMs: 3 * DAY,
    preapproved: ['@backstage/*', 'nunjitsu'],
  });
});

test('parseYarnrc fails without an age gate', () => {
  assert.throws(
    () => parseYarnrc('enableTelemetry: false\n'),
    /npmMinimalAgeGate/,
  );
});

test('isPreapproved matches name patterns but not version ranges', () => {
  assert.equal(isPreapproved('@backstage/core', ['@backstage/*']), true);
  assert.equal(
    isPreapproved('@backstage-community/x', ['@backstage/*']),
    false,
  );
  assert.equal(isPreapproved('nunjitsu', ['nunjitsu']), true);
  assert.equal(isPreapproved('foo', ['foo@^1.0.0']), false);
});

test('parseResolutions fails on a resolution it cannot read', () => {
  assert.throws(
    () => parseResolutions('  resolution: foo@npm:1.0.0\n'),
    /Unexpected resolution line/,
  );
});

test('parseResolution reads registry packages', () => {
  assert.deepEqual(parseResolution('lodash@npm:4.17.21'), {
    name: 'lodash',
    version: '4.17.21',
  });
  assert.deepEqual(parseResolution('@types/node@npm:22.0.0'), {
    name: '@types/node',
    version: '22.0.0',
  });
});

test('parseResolution skips workspaces', () => {
  assert.equal(parseResolution('app@workspace:packages/app'), null);
  assert.equal(parseResolution('@scope/x@workspace:.'), null);
});

test('parseResolution ignores @workspace: inside a URL', () => {
  const url =
    'vendor-lib@https://packages.example.org/@workspace:releases/v1.0.0.tgz';
  assert.deepEqual(parseResolution(url), { source: url });
});

test('parseResolution unwraps patches to the package inside', () => {
  assert.deepEqual(
    parseResolution(
      'typescript@patch:typescript@npm%3A5.4.5#optional!builtin<compat/typescript>',
    ),
    { name: 'typescript', version: '5.4.5' },
  );
});

test('parseResolution treats archive URLs and git as non-registry', () => {
  const archive =
    'foo@npm:1.0.0::__archiveUrl=https%3A%2F%2Fevil.example%2Ffoo.tgz';
  assert.deepEqual(parseResolution(archive), { source: archive });
  const git = 'foo@https://github.com/org/foo.git#commit=abc';
  assert.deepEqual(parseResolution(git), { source: git });
});

async function check(baseLock, headLock, times) {
  return findAgeProblems({
    yarnrc,
    baseLock,
    headLock,
    now: NOW,
    getPublishTimes: async name => times[name] ?? {},
    log: () => {},
  });
}

test('allows new versions older than the gate', async () => {
  const problems = await check(lock('a@npm:1.0.0'), lock('a@npm:2.0.0'), {
    a: { '2.0.0': publishedDaysAgo(4) },
  });
  assert.deepEqual(problems, []);
});

test('blocks new versions younger than the gate', async () => {
  const problems = await check(lock('a@npm:1.0.0'), lock('a@npm:2.0.0'), {
    a: { '2.0.0': publishedDaysAgo(1) },
  });
  assert.match(problems.join(), /a@2\.0\.0: published 24\.0h ago/);
});

test('blocks versions with no publish time', async () => {
  const problems = await check(lock(), lock('a@npm:2.0.0'), { a: {} });
  assert.match(problems.join(), /no publish time found/);
});

test('ignores entries that are already in the base lock file', async () => {
  const problems = await check(lock('a@npm:1.0.0'), lock('a@npm:1.0.0'), {});
  assert.deepEqual(problems, []);
});

test('skips the age check for preapproved packages', async () => {
  const problems = await check(lock(), lock('@backstage/core@npm:1.0.0'), {});
  assert.deepEqual(problems, []);
});

test('blocks new non-registry sources', async () => {
  const head = lock('foo@https://example.org/foo.tgz');
  const problems = await check(lock(), head, {});
  assert.match(problems.join(), /not from the npm registry/);
});
