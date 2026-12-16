const test = require('node:test');
const assert = require('node:assert/strict');
const publish = require('./pubpascal.cjs');
const { name } = require('../../pubpascal.json');
const env = {
  GITHUB_REPOSITORY: 'Gurux/' + name, REGISTER: 'true',
  SUPABASE_URL: 'https://example.supabase.co', SUPABASE_KEY: 'sb_publishable_test',
  EMAIL: 'test@example.invalid', PASSWORD: 'dummy'
};
const row = { slug: name.toLowerCase().replaceAll('.', '-'), publisher_id: 'owner',
  repository_url: 'https://github.com/Gurux/' + name, status: 'pending' };
const session = { user: { id: 'owner' }, access_token: 'test-token' };

function mock(...results) {
  const calls = [];
  const request = async (url, opts) => {
    calls.push({url, ...opts});
    const result = results.shift();
    return result instanceof Response ? result : Response.json(result);
  };
  return { calls, request };
}

test('submit one pending package as its owner', async () => {
  const { calls, request } = mock(session, [], [row]);
  assert.match(await publish(env, request), /pending/);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, env.SUPABASE_URL + '/auth/v1/token?grant_type=password');
  assert.equal(calls[1].headers.Authorization, 'Bearer test-token');
  assert.equal(calls[2].method, 'POST');
  const body = JSON.parse(calls[2].body);
  assert.deepEqual({ ...body, ...row }, body);
  assert.deepEqual(body.platforms, ['Windows', 'Linux']);
  assert.deepEqual(body.categories, ['Utilities']);
});

for (const status of ['active', 'pending']) test('skip ' + status, async () => {
  const { calls, request } = mock(session, [{ ...row, status }]);
  assert.match(await publish(env, request), new RegExp(status));
  assert.equal(calls.length, 2);
});

test('reject ownership conflict', async () => {
  const { calls, request } = mock(session, [{ ...row, publisher_id: 'other' }]);
  await assert.rejects(publish(env, request), /conflict/);
  assert.equal(calls.length, 2);
});

test('fail on denied insert without logging response', async () => {
  const { request } = mock(session, [], new Response('sensitive', { status: 403 }));
  await assert.rejects(publish(env, request), { message: 'Package submission failed HTTP 403' });
});

test('catalog only without credentials', async () => {
  const { calls, request } = mock({ packages: [row] });
  assert.match(await publish({ GITHUB_REPOSITORY: env.GITHUB_REPOSITORY }, request), /active/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers, undefined);
});

const release = { ...env, VERSION: '1.2.3' };
const listing = { ...row, id: 'package' };
const download_url = row.repository_url + '/archive/refs/tags/v1.2.3.zip';
for (const fresh of [true, false]) test('publish version, new listing ' + fresh, async () => {
  const { calls, request } = mock(session, ...(fresh ? [[], [listing]] : [[listing]]),
    [], [{ version: release.VERSION }]);
  await publish(release, request);
  const post = calls.at(-1);
  assert.equal(post.url, env.SUPABASE_URL + '/rest/v1/package_versions?select=version');
  assert.equal(post.method, 'POST');
  assert.equal(JSON.parse(post.body).download_url, download_url);
  assert.equal(JSON.parse(post.body).package_id, listing.id);
});
test('retries never overwrite an existing version', async () => {
  const { calls, request } = mock(session, [listing], [{ download_url }]);
  await publish(release, request);
  assert.equal(calls.length, 3);
  assert.equal(calls.at(-1).method, undefined);
  await assert.rejects(publish(release, mock(session, [listing], [{ download_url: 'other' }]).request), /different/);
});
