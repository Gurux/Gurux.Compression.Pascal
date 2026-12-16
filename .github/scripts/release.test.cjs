const test = require('node:test');
const assert = require('node:assert/strict');
const { latest, next } = require('./release.cjs');

test('only stable v tags in numeric order', () => {
  assert.equal(latest('v1.9.9\nv1.10.0\nv2.0.0-beta\nv3.01.0\nother'), '1.10.0');
});
test('automatic version selection across a push', () => {
  assert.equal(next(undefined, ['first']), '1.0.0');
  assert.equal(next('1.2.3', ['docs: example', 'docs(api): typo']), '');
  assert.equal(next('1.2.3', ['fix: bug']), '1.2.4');
  assert.equal(next('1.2.3', ['ordinary']), '1.2.4');
  assert.equal(next('1.2.3', ['feat(net): add', 'fix: bug']), '1.3.0');
  assert.equal(next('1.2.3', ['feat!: change']), '2.0.0');
  assert.equal(next('1.2.3', ['fix: bug\n\nBREAKING CHANGE: new API']), '2.0.0');
  assert.equal(next('1.2.3', []), '');
});
test('manual releases must advance', () => {
  assert.equal(next('1.2.3', [], '1.5.0'), '1.5.0');
  for (const v of ['1.2.3','1.2.2','2.0.x','2.0.0\n','v2.0.0'])
    assert.throws(() => next('1.2.3', [], v));
});
