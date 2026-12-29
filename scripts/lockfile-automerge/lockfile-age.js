#!/usr/bin/env node
/*
 * Checks that every package version a PR adds to yarn.lock is at least as old
 * as the npmMinimalAgeGate in .yarnrc.yml. Packages matching
 * npmPreapprovedPackages are exempt, as they are for Yarn.
 *
 * Usage: lockfile-age.js <.yarnrc.yml> <base yarn.lock> <head yarn.lock>
 *
 * Exits 0 if every added version is old enough, 1 if not, or if a version is
 * resolved from anywhere other than the npm registry.
 *
 * Also used as a module by check-pr.js and the tests. Uses only Node
 * built-ins so it can run without installing dependencies.
 */
const fs = require('fs');

const UNITS = { ms: 1, s: 1e3, m: 60e3, h: 3600e3, d: 86400e3, w: 604800e3 };

// npmMinimalAgeGate is a duration such as "3d", or a number of minutes.
function parseDuration(value) {
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w)?$/.exec(value.trim());
  if (!match) {
    throw new Error(`Cannot parse npmMinimalAgeGate: ${value}`);
  }
  return Number(match[1]) * UNITS[match[2] ?? 'm'];
}

function unquote(value) {
  return value.trim().replace(/^(['"])(.*)\1$/, '$2');
}

// Reads the two settings we need without a YAML dependency.
function parseYarnrc(text) {
  const lines = text.split('\n');
  let minAgeMs;
  const preapproved = [];
  for (let i = 0; i < lines.length; i++) {
    const gate = /^npmMinimalAgeGate:\s*(.+)$/.exec(lines[i]);
    if (gate) {
      minAgeMs = parseDuration(unquote(gate[1]));
    }
    if (/^npmPreapprovedPackages:\s*$/.test(lines[i])) {
      while (/^\s+-\s+/.test(lines[i + 1] ?? '')) {
        preapproved.push(unquote(lines[++i].replace(/^\s+-\s+/, '')));
      }
    }
  }
  // Without a gate there is nothing to check against: fail rather than
  // treat every version as old enough.
  if (minAgeMs === undefined) {
    throw new Error('No npmMinimalAgeGate in .yarnrc.yml');
  }
  return { minAgeMs, preapproved };
}

// Name patterns such as '@backstage/*'. Entries with a version range, like
// 'foo@^1.0.0', are not supported and so exempt nothing.
function isPreapproved(name, patterns) {
  return patterns.some(pattern => {
    if (pattern.lastIndexOf('@') > 0) {
      return false;
    }
    const regex = pattern
      .split('*')
      .map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*');
    return new RegExp(`^${regex}$`).test(name);
  });
}

// Reads every entry's resolution. Yarn writes yarn.lock in one fixed layout,
// but YAML allows others that Yarn would read the same way, such as a quoted
// "resolution" key. Anything outside the expected layout fails rather than
// being skipped, so no entry can avoid the age check: every entry needs
// exactly one resolution line, written exactly as Yarn writes it.
function parseResolutions(text) {
  const resolutions = new Set();
  let entry = null;
  let count = 0;
  const finishEntry = () => {
    if (entry && entry !== '__metadata' && count !== 1) {
      throw new Error(
        `Expected one resolution for ${entry} in yarn.lock, found ${count}`,
      );
    }
  };

  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.startsWith('#')) {
      continue;
    }
    if (!/^\s/.test(line)) {
      finishEntry();
      const header = /^(__metadata|"[^"]+"):$/.exec(line);
      if (!header) {
        throw new Error(`Unexpected top-level line in yarn.lock: ${line}`);
      }
      entry = header[1];
      count = 0;
      continue;
    }
    // The key is the text before the first colon, without quotes or spaces.
    const key = line.split(':')[0].replace(/["'\s]/g, '');
    if (key !== 'resolution') {
      continue;
    }
    const match = /^ {2}resolution: "([^"]+)"$/.exec(line);
    if (!match || entry === null || entry === '__metadata') {
      throw new Error(`Unexpected resolution line in yarn.lock: ${line}`);
    }
    resolutions.add(match[1]);
    count++;
  }
  finishEntry();
  return resolutions;
}

// Returns { name, version } for a registry package, null for a workspace,
// and { source } for anything else, such as a git or tarball URL.
function parseResolution(resolution) {
  if (/^(@?[^@]+)@workspace:/.test(resolution)) {
    return null;
  }
  const patch = /^(@?[^@]+)@patch:(.+?)#/.exec(resolution);
  if (patch) {
    return parseResolution(decodeURIComponent(patch[2]));
  }
  const npm = /^(@?[^@]+)@npm:(.+)$/.exec(resolution);
  // Yarn's ::__archiveUrl= parameter downloads the package from another URL.
  if (npm && !npm[2].includes('::')) {
    return { name: npm[1], version: npm[2] };
  }
  return { source: resolution };
}

async function fetchPublishTimes(name) {
  const url = `https://registry.npmjs.org/${name.replace('/', '%2f')}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} returned ${response.status}`);
  }
  return (await response.json()).time ?? {};
}

// Returns the reasons the head lock file is not old enough, or an empty list.
// The base and head lock files and .yarnrc.yml are passed as text. now and
// getPublishTimes can be replaced in tests.
async function findAgeProblems({
  yarnrc,
  baseLock,
  headLock,
  now = Date.now(),
  getPublishTimes = fetchPublishTimes,
  log = console.log,
}) {
  const { minAgeMs, preapproved } = parseYarnrc(yarnrc);
  const base = parseResolutions(baseLock);
  const added = [...parseResolutions(headLock)].filter(r => !base.has(r));
  log(`Minimum age ${minAgeMs / UNITS.h}h, ${added.length} new resolutions`);

  const problems = [];
  const toCheck = new Map();
  for (const resolution of added) {
    const parsed = parseResolution(resolution);
    if (!parsed) {
      continue;
    }
    if (parsed.source) {
      problems.push(`${parsed.source}: not from the npm registry`);
    } else if (!isPreapproved(parsed.name, preapproved)) {
      const versions = toCheck.get(parsed.name) ?? [];
      toCheck.set(parsed.name, [...versions, parsed.version]);
    }
  }

  for (const [name, versions] of toCheck) {
    const times = await getPublishTimes(name);
    for (const version of versions) {
      const published = Date.parse(times[version]);
      if (Number.isNaN(published)) {
        problems.push(`${name}@${version}: no publish time found`);
      } else if (now - published < minAgeMs) {
        const hours = ((now - published) / UNITS.h).toFixed(1);
        problems.push(`${name}@${version}: published ${hours}h ago`);
      } else {
        log(`ok ${name}@${version}`);
      }
    }
  }
  return problems;
}

async function main() {
  const [yarnrcPath, basePath, headPath] = process.argv.slice(2);
  if (!headPath) {
    throw new Error(
      'Usage: lockfile-age.js <.yarnrc.yml> <base yarn.lock> <head yarn.lock>',
    );
  }
  const problems = await findAgeProblems({
    yarnrc: fs.readFileSync(yarnrcPath, 'utf8'),
    baseLock: fs.readFileSync(basePath, 'utf8'),
    headLock: fs.readFileSync(headPath, 'utf8'),
  });
  if (problems.length) {
    console.log('\nNot old enough to auto-merge:');
    problems.forEach(p => console.log(`  ${p}`));
    process.exit(1);
  }
  console.log('\nAll new versions meet the minimum age');
}

module.exports = {
  parseDuration,
  parseYarnrc,
  isPreapproved,
  parseResolutions,
  parseResolution,
  findAgeProblems,
};

if (require.main === module) {
  main().catch(error => {
    console.error(error.stack);
    process.exit(1);
  });
}
