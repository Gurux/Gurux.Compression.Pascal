const { execFileSync } = require('node:child_process');
const { appendFileSync } = require('node:fs');
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32e6 }).trim();
function compare(a, b) {
  const x = a.split('.'), y = b.split('.');
  for (let i = 0; i < 3; i++) {
    const diff = BigInt(x[i]) - BigInt(y[i]);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}
function latest(tags) {
  return tags.split(/\r?\n/).filter(t => t.startsWith('v'))
    .map(t => t.slice(1)).filter(v => stable.test(v)).sort(compare).at(-1);
}
function next(previous, messages, manual) {
  if (manual) {
    if (!stable.test(manual) || compare(manual, previous || '0.0.0') <= 0)
      throw Error('Enter a stable version higher than the last release');
    return manual;
  }
  let level = -1;
  for (const msg of messages.map(m => m.trim()).filter(Boolean)) {
    if (/^BREAKING[ -]CHANGE:/mi.test(msg) || /^\w+(?:\([^)]+\))?!:/.test(msg)) level = 2;
    else if (/^feat(?:\([^)]+\))?:/i.test(msg)) level = Math.max(level, 1);
    else if (!/^docs(?:\([^)]+\))?:/i.test(msg)) level = Math.max(level, 0);
  }
  if (level < 0) return '';
  if (!previous) return '1.0.0';
  const parts = previous.split('.').map(BigInt);
  parts[2 - level]++;
  return parts.fill(0n, 3 - level).join('.');
}

function plan(env) {
  const previous = latest(git('tag', '--list', 'v*'));
  const range = previous ? 'v' + previous + '..HEAD' : 'HEAD';
  const messages = git('log', '--no-merges', '-z', '--format=%B', range).split('\0');
  const version = next(previous, messages, env.MANUAL_VERSION);
  if (!version) return console.log('No new release required');
  console.log('Release', version);
  appendFileSync(env.GITHUB_OUTPUT, 'version=' + version + '\n');
}
module.exports = { latest, next };
if (require.main === module) plan(process.env);
