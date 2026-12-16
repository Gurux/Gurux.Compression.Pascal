const pkg = require('../../pubpascal.json');

async function publish(env = process.env, request = fetch) {
  const { name, description } = pkg;
  if (name !== 'Gurux.Compression.Pascal' ||
      env.GITHUB_REPOSITORY !== 'Gurux/' + name ||
      typeof description !== 'string' || description.length < 20 || description.length > 2000)
    throw Error('Invalid package metadata or repository');

  const repository_url = 'https://github.com/Gurux/' + name;
  const slug = name.toLowerCase().replaceAll('.', '-');
  async function json(stage, url, options = {}) {
    try {
      const response = await request(url, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(20000)
      });
      if (!response.ok) throw Error(String(response.status));
      return await response.json();
    } catch (error) {
      // Never print credentials, authorization headers or server response bodies.
      const status = /^\d{3}$/.test(error.message) ? ' HTTP ' + error.message : '';
      throw Error(stage + ' failed' + status);
    }
  }

  if (!env.VERSION && env.REGISTER !== 'true') {
    const catalog = await json('Catalog lookup',
      'https://www.pubpascal.dev/api/packages/catalog?q=' + encodeURIComponent(name));
    if (catalog.packages.some(p => p.repository_url?.toLowerCase() === repository_url.toLowerCase()))
      return 'PubPascal listing active';
    return '::warning::No active listing. Check pending submissions or enable registration.';
  }

  if (env.VERSION && !/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(env.VERSION))
    throw Error('Invalid release version');
  const { SUPABASE_URL: base, SUPABASE_KEY: apikey, EMAIL: email, PASSWORD: password } = env;
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base) || !apikey || !email || !password)
    throw Error('Check the four pubpascal environment secrets');
  let publicKey = apikey.startsWith('sb_publishable_');
  if (!publicKey) {
    try {
      publicKey = JSON.parse(Buffer.from(apikey.split('.')[1], 'base64url')).role === 'anon';
    } catch { /* Invalid legacy key. */ }
  }
  if (!publicKey) throw Error('Use a publishable or legacy anon key');

  const session = await json('Publisher login', base + '/auth/v1/token?grant_type=password', {
    method: 'POST', headers: { apikey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const publisher_id = session.user?.id;
  if (!publisher_id || !session.access_token) throw Error('Invalid publisher session');
  const headers = { apikey, Authorization: 'Bearer ' + session.access_token };
  const endpoint = base + '/rest/v1/packages';
  const query = new URLSearchParams({
    select: 'id,slug,repository_url,publisher_id,status',
    or: '(slug.eq.' + slug + ',repository_url.eq."' + repository_url + '")'
  });
  async function record(row, message) {
    if (!env.VERSION) return message;
    if (!row.id) throw Error('Missing package ID');
    const version = env.VERSION;
    const download_url = repository_url + '/archive/refs/tags/v' + version + '.zip';
    const versions = base + '/rest/v1/package_versions';
    const filter = new URLSearchParams({
      select: 'download_url', package_id: 'eq.' + row.id, version: 'eq.' + version
    });
    const existing = await json('Version lookup', versions + '?' + filter, { headers });
    if (!Array.isArray(existing)) throw Error('Invalid version lookup');
    if (existing.length) {
      if (existing.length !== 1 || existing[0].download_url !== download_url)
        throw Error('Existing version has a different download URL');
      return message + ', version already registered';
    }
    const result = await json('Version submission', versions + '?select=version', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ package_id: row.id, version, download_url,
        release_notes: repository_url + '/releases/tag/v' + version })
    });
    if (result?.length !== 1 || result[0].version !== version)
      throw Error('Unexpected version response');
    return message + ', registered version ' + version;
  }

  const rows = await json('Package lookup', endpoint + '?' + query, { headers });
  if (!Array.isArray(rows)) throw Error('Invalid package response');
  if (rows.length) {
    const row = rows[0];
    if (rows.length !== 1 || row.publisher_id !== publisher_id || row.slug !== slug ||
        row.repository_url !== repository_url) throw Error('Package ownership or repository conflict');
    if (!['active', 'pending'].includes(row.status)) throw Error('Review package status in PubPascal');
    return record(row, 'PubPascal listing already ' + row.status);
  }

  if (env.REGISTER !== 'true') throw Error('Enable initial registration for this package');
  const inserted = await json('Package submission', endpoint + '?select=id,slug,status', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({
      publisher_id, name, slug, description, repository_url, status: 'pending',
      license_type: 'open_source', license_name: 'GPL-2.0-only OR LicenseRef-Gurux-Commercial',
      platforms: ['Windows', 'Linux'],
      languages: ['Delphi', 'Lazarus'], categories: ['Utilities']
    })
  });
  if (inserted?.length !== 1 || inserted[0].slug !== slug || inserted[0].status !== 'pending')
    throw Error('Unexpected submission response. Check the PubPascal dashboard');
  return record(inserted[0], 'PubPascal submission pending review');
}

module.exports = publish;
if (require.main === module) publish().then(console.log).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
