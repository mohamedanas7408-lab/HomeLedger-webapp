'use strict';

const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID, scryptSync } = require('node:crypto');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');

const server = join(__dirname, '..', 'server.cjs');
const customer = { email: 'customer@example.test', password: 'customer-test-password' };
const admin = { email: 'admin@example.test', password: 'admin-test-password' };

test('Super Admin routes, suspension, atomic audit, reactivation and privacy', { timeout: 30000 }, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'homeledger-super-admin-'));
  const database = join(folder, 'test.sqlite');
  const env = { ...process.env, HOMELEDGER_DB: database, HOMELEDGER_HOST: '127.0.0.1', HOMELEDGER_SECURE_COOKIE: '0', PORT: '0' };
  let child;
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit');
      child.kill();
      await stopped;
    }
    await rm(folder, { recursive: true, force: true });
  });

  // A customer created before the admin migration can still sign in.
  const old = new DatabaseSync(database);
  old.exec('CREATE TABLE workspaces (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_salt TEXT NOT NULL, password_hash TEXT NOT NULL) STRICT');
  const oldId = randomUUID();
  const salt = 'existing-test-salt';
  old.prepare('INSERT INTO workspaces VALUES (?, ?, ?, ?)').run(
    oldId, customer.email, salt, scryptSync(customer.password, salt, 64).toString('hex')
  );
  old.close();

  const setup = (email = admin.email) => spawnSync(process.execPath, [server, 'setup-super-admin'], {
    env: { ...env, HOMELEDGER_ADMIN_EMAIL: email, HOMELEDGER_ADMIN_PASSWORD: admin.password }, encoding: 'utf8',
  });
  assert.match(setup(customer.email).stderr, /not registered as a customer/);
  assert.equal(setup().status, 0);
  assert.match(setup('second-admin@example.test').stderr, /already exists/);

  child = spawn(process.execPath, [server], { env, stdio: ['ignore', 'pipe', 'ignore'] });
  const output = await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(([code]) => {
    throw new Error('Server exited with code ' + code);
  })]);
  const origin = String(output[0]).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const send = async (path, status, cookie, data) => {
    const response = await fetch(origin + path, {
      method: data === undefined ? 'GET' : 'POST',
      redirect: 'manual',
      headers: { ...(cookie ? { cookie } : {}), ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const text = await response.text();
    assert.equal(response.status, status, path + ': ' + text);
    return { body: response.headers.get('content-type')?.startsWith('application/json') ? JSON.parse(text) : text,
      cookie: response.headers.get('set-cookie')?.split(';')[0], location: response.headers.get('location') };
  };

  const legacy = await send('/api/signin', 200, null, customer);
  assert.equal(legacy.body.workspaceId, oldId);
  assert.match((await send('/super-admin', 403, legacy.cookie)).body, /Super Admin sign in/);
  assert.equal((await send('/switch-to-admin', 303, legacy.cookie, {})).location, '/?super-admin=1');
  await send('/api/session', 200, legacy.cookie);
  await send('/?super-admin=1', 200, legacy.cookie);
  const target = await send('/api/signup', 201, null, {
    email: 'active@example.test', password: customer.password, name: 'Érika Customer', workspace: 'Oak House', role: 'super_admin',
  });
  const targetCredentials = { email: 'active@example.test', password: customer.password };
  const secondSession = await send('/api/signin', 200, null, targetCredentials);
  assert.equal(target.body.destination, '/app');
  const wrongSignIn = await send('/api/signin', 403, null, admin);
  assert.equal(wrongSignIn.body.error, 'Customer account required.');
  assert.equal(wrongSignIn.cookie, undefined);
  const adminCredentials = { ...admin, mode: 'super-admin' };
  const supervisor = await send('/api/signin', 200, null, adminCredentials);
  assert.equal(supervisor.body.destination, '/super-admin');
  assert.match(supervisor.cookie, /^homeledger_admin_auth=/);
  assert.match(target.cookie, /^homeledger_auth=/);
  const both = target.cookie + '; ' + supervisor.cookie;
  assert.equal((await send('/', 302, both)).location, '/app');
  assert.equal((await send('/?super-admin=1', 302, both)).location, '/super-admin');
  assert.equal((await send('/api/session', 200, both)).body.workspaceId, target.body.workspaceId);
  assert.equal((await send('/api/super-admin/access', 200, both)).body.email, admin.email);
  await send('/api/customer-profile', 403, supervisor.cookie);
  assert.deepEqual((await send('/api/customer-profile', 200, legacy.cookie)).body, { name: null, workspace: null });
  await send('/api/customer-profile', 200, legacy.cookie, { name: 'Legacy Customer', workspace: 'Home Office' });
  const profiles = (await send('/api/super-admin/customers?q=legacy%20customer', 200, supervisor.cookie)).body;
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].workspace, 'Home Office');
  assert.equal((await send('/super-admin', 302)).location, '/?super-admin=1');
  assert.match((await send('/?super-admin=1', 200)).body, /id="auth-form"/);
  assert.equal((await send('/api/signin', 403, null, { ...targetCredentials, mode: 'super-admin' })).cookie, undefined);
  for (const path of ['/super-admin', '/super-admin/customers', '/super-admin/admin-access', '/super-admin/activity-log',
    '/super-admin/ui.js', '/api/super-admin/customers', '/api/super-admin/access', '/api/super-admin/activity']) {
    await send(path, 403, target.cookie);
  }
  for (const path of ['/app', '/api/properties', '/api/receipts/test', '/api/reports']) await send(path, 403, supervisor.cookie);
  await send('/api/property-import', 403, supervisor.cookie, {});
  await send('/api/super-admin/receipts/test', 404, supervisor.cookie);
  await send('/super-admin/activity-log', 200, supervisor.cookie);
  const filtered = (await send('/api/super-admin/customers?q=%C3%89RIKA&status=active', 200, supervisor.cookie)).body;
  assert.equal(filtered.length, 1);
  assert.deepEqual(Object.keys(filtered[0]), ['id', 'name', 'email', 'workspace', 'joinedAt', 'lastSignInAt', 'status']);
  assert.equal(filtered[0].workspace, 'Oak House');
  assert.ok(Date.parse(filtered[0].joinedAt));
  assert.ok(Date.parse(filtered[0].lastSignInAt));
  const property = await send('/api/properties', 200, target.cookie, {
    action: 'property', requestId: randomUUID(), values: { name: 'Private property', type: 'standalone' },
  });
  const unit = await send('/api/properties', 200, target.cookie, {
    action: 'unit', requestId: randomUUID(),
    values: { property: property.body.id, block: 'Main', floor: 'Ground', code: '1' },
  });
  const lease = await send('/api/properties', 200, target.cookie, {
    action: 'lease', requestId: randomUUID(),
    values: { unit: unit.body.id, tenant: 'Test tenant', start: '2026-01-01', end: '2026-12-31', rent: '1000', deposit: '0', due: '1' },
  });
  const avatarPath = '/api/customer-profile/avatar';
  const agreementPath = '/api/properties/leases/' + lease.body.id + '/agreement';
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC14AAAAASUVORK5CYII=';
  const image = 'data:image/png;base64,' + png;
  const profile = { name: 'Érika Customer', workspace: 'Oak House' };
  await send('/api/customer-profile', 400, target.cookie, { ...profile, name: 'Rejected', avatar: 'data:image/png;base64,YWJj' });
  assert.deepEqual((await send('/api/customer-profile', 200, target.cookie)).body, profile);
  await send('/api/customer-profile', 200, target.cookie, { ...profile, avatar: image });
  await send('/api/customer-profile', 200, target.cookie, profile);
  await send(agreementPath, 404, legacy.cookie, { image });
  await send(agreementPath, 200, target.cookie, { image });
  await send(agreementPath, 400, target.cookie, { image: 'data:image/svg+xml;base64,YWJj' });
  for (const path of [avatarPath, agreementPath]) {
    const media = await fetch(origin + path, { headers: { cookie: target.cookie } });
    assert.equal(media.status, 200);
    assert.equal(media.headers.get('content-type'), 'image/png');
    assert.match(media.headers.get('cache-control'), /no-store/);
    assert.deepEqual(Buffer.from(await media.arrayBuffer()), Buffer.from(png, 'base64'));
    await send(path, 401);
    await send(path, 404, legacy.cookie);
    await send(path, 403, supervisor.cookie);
  }
  const action = '/api/super-admin/customers/' + target.body.workspaceId + '/status';
  const suspend = { status: 'suspended', expectedStatus: 'active' };
  const reactivate = { status: 'active', expectedStatus: 'suspended' };
  await send(action, 403, target.cookie, suspend);

  const probe = new DatabaseSync(database);
  probe.exec("CREATE TRIGGER reject_test_audit BEFORE INSERT ON platform_activity BEGIN SELECT RAISE(ABORT, 'test audit failure'); END");
  try {
    await send(action, 500, supervisor.cookie, suspend);
    await send('/app', 200, target.cookie);
    assert.deepEqual((await send('/api/super-admin/activity', 200, supervisor.cookie)).body, []);
  } finally {
    probe.exec('DROP TRIGGER reject_test_audit');
    probe.close();
  }

  await send(action, 200, supervisor.cookie, suspend);
  await send(action, 409, supervisor.cookie, suspend);
  for (const cookie of [target.cookie, secondSession.cookie]) {
    await send('/app', 401, cookie);
    await send('/api/session', 401, cookie);
    await send('/api/properties', 401, cookie);
    await send('/api/properties', 401, cookie, { action: 'property', requestId: randomUUID(), values: {} });
  }
  await send('/api/signin', 403, null, targetCredentials);
  assert.equal((await send('/api/super-admin/customers?status=suspended', 200, supervisor.cookie)).body.length, 1);
  await send(action, 200, supervisor.cookie, reactivate);
  await send('/api/properties', 401, target.cookie);
  const restored = await send('/api/signin', 200, null, targetCredentials);
  await send('/app', 200, restored.cookie);
  const records = (await send('/api/properties', 200, restored.cookie)).body;
  assert.deepEqual(records.properties, [property.body]);
  assert.deepEqual(records.agreementLeaseIds, [lease.body.id]);
  const audit = (await send('/api/super-admin/activity', 200, supervisor.cookie)).body;
  assert.deepEqual(audit.map(event => [event.admin, event.customer, event.previousStatus, event.newStatus]), [
    [admin.email, targetCredentials.email, 'suspended', 'active'],
    [admin.email, targetCredentials.email, 'active', 'suspended'],
  ]);
  assert.ok(audit.every(event => Number.isFinite(Date.parse(event.timestamp))));
  const detailsPath = '/api/super-admin/customers/' + target.body.workspaceId;
  await send(detailsPath, 403, restored.cookie);
  await send('/api/super-admin/customers/' + supervisor.body.workspaceId, 404, supervisor.cookie);
  const details = (await send(detailsPath, 200, supervisor.cookie)).body;
  assert.deepEqual(Object.keys(details), ['id', 'name', 'email', 'workspace', 'joinedAt', 'lastSignInAt', 'status', 'activity', 'hasAvatar']);
  assert.equal(details.hasAvatar, true);
  const adminAvatarPath = detailsPath + '/avatar';
  await send(adminAvatarPath, 401);
  await send(adminAvatarPath, 403, restored.cookie);
  const adminAvatar = await fetch(origin + adminAvatarPath, { headers: { cookie: supervisor.cookie } });
  assert.equal(adminAvatar.status, 200);
  assert.equal(adminAvatar.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await adminAvatar.arrayBuffer()), Buffer.from(png, 'base64'));
  await send('/api/customer-profile', 200, restored.cookie, { name: 'Updated customer', workspace: 'Updated workspace' });
  const updatedProfile = (await send(detailsPath, 200, supervisor.cookie)).body;
  assert.equal(updatedProfile.name, 'Updated customer');
  assert.equal(updatedProfile.workspace, 'Updated workspace');
  assert.equal(updatedProfile.hasAvatar, true);
  assert.equal(details.email, targetCredentials.email);
  assert.deepEqual(details.activity.map(event => event.newStatus), ['active', 'suspended']);
  const renewed = await send('/api/signin', 200, restored.cookie, adminCredentials);
  const bothRenewed = restored.cookie + '; ' + renewed.cookie;
  await send('/api/super-admin/signout', 200, bothRenewed, {});
  await send('/api/super-admin/access', 403, bothRenewed);
  await send('/api/session', 200, bothRenewed);
});
