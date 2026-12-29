/*
 * The rules a PR must meet before it can be auto-merged, apart from the
 * package age check in lockfile-age.js. Pure functions over the GitHub API
 * responses, so they can be tested without a network.
 */
const BOT_AUTHORS = ['renovate[bot]', 'dependabot[bot]'];
const OPT_OUT_LABEL = 'do-not-automerge';
// The PR commits endpoint returns at most this many commits, so a larger PR
// cannot have all of its commits checked.
const MAX_COMMITS = 250;

// Returns the reasons the PR cannot be auto-merged, or an empty list.
// pr is a pull request, files its changed files and commits its commits, as
// the GitHub REST API returns them.
function findRuleProblems({ pr, files, commits }) {
  const problems = [];
  const author = pr.user.login;

  if (pr.labels.some(label => label.name === OPT_OUT_LABEL)) {
    problems.push(`Has the ${OPT_OUT_LABEL} label`);
  }

  if (pr.commits > MAX_COMMITS) {
    problems.push(`Has more than ${MAX_COMMITS} commits`);
  }

  if (!BOT_AUTHORS.includes(author)) {
    problems.push(`Opened by ${author}, not a dependency bot`);
  }

  // Include the old name of a renamed file, so renaming another file to
  // yarn.lock is caught.
  const names = files.flatMap(file =>
    file.previous_filename
      ? [file.filename, file.previous_filename]
      : [file.filename],
  );
  if (names.length !== 1 || names[0] !== 'yarn.lock') {
    problems.push(`Changes files other than yarn.lock: ${names.join(', ')}`);
  }

  // Every commit must be authored by the bot that opened the PR and made
  // and signed by GitHub, so nobody else has pushed to it.
  const others = commits.filter(
    commit =>
      commit.author?.login !== author ||
      commit.committer?.login !== 'web-flow' ||
      commit.commit?.verification?.verified !== true,
  );
  if (others.length) {
    problems.push(
      `Has commits not made by ${author}: ${others.map(c => c.sha).join(', ')}`,
    );
  }

  return problems;
}

module.exports = { findRuleProblems };
