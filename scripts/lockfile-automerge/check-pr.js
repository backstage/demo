/*
 * Checks whether one PR can be auto-merged. Run from the workflow with
 * actions/github-script:
 *
 *   await require('./scripts/lockfile-automerge/check-pr.js')({ github, context, core })
 *
 * The PR number comes from the PR environment variable. Sets the outputs ok
 * ("true" or "false") and sha, the head commit that was checked, so approval
 * and auto-merge apply to that commit and not to anything pushed since.
 *
 * Runs from the base branch checkout: .yarnrc.yml and the base yarn.lock are
 * read from disk, and the PR's yarn.lock is downloaded and read as data. Any
 * error fails the step, and the workflow then turns auto-merge off.
 */
const fs = require('fs');
const { findRuleProblems } = require('./rules');
const { findAgeProblems } = require('./lockfile-age');

module.exports = async ({
  github,
  context,
  core,
  pullNumber = Number(process.env.PR),
  readFile = path => fs.readFileSync(path, 'utf8'),
  getPublishTimes,
}) => {
  if (!Number.isInteger(pullNumber) || pullNumber <= 0) {
    throw new Error(`Not a PR number: ${process.env.PR}`);
  }
  const { owner, repo } = context.repo;
  const params = { owner, repo, pull_number: pullNumber, per_page: 100 };

  const { data: pr } = await github.rest.pulls.get(params);
  const files = await github.paginate(github.rest.pulls.listFiles, params);
  const commits = await github.paginate(github.rest.pulls.listCommits, params);
  const sha = pr.head.sha;
  core.info(`PR #${pullNumber} at ${sha}`);

  let problems = findRuleProblems({ pr, files, commits });

  // The base lock file is master as it is now, not the PR's merge-base. When
  // the PR is behind master, entries master has changed since also count as
  // added and get age-checked. That only makes the check stricter.
  if (!problems.length) {
    const { data: headLock } = await github.rest.repos.getContent({
      owner,
      repo,
      path: 'yarn.lock',
      ref: sha,
      mediaType: { format: 'raw' },
    });
    if (typeof headLock !== 'string') {
      throw new Error('Expected the raw text of yarn.lock');
    }
    problems = await findAgeProblems({
      yarnrc: readFile('.yarnrc.yml'),
      baseLock: readFile('yarn.lock'),
      headLock,
      log: core.info,
      ...(getPublishTimes && { getPublishTimes }),
    });
  }

  for (const problem of problems) {
    core.info(`Not eligible: ${problem}`);
  }
  const ok = problems.length === 0;
  core.info(ok ? 'Eligible for auto-merge' : 'Not eligible for auto-merge');
  core.setOutput('ok', String(ok));
  core.setOutput('sha', sha);
  return { ok, sha, problems };
};
