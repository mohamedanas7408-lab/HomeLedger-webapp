'use strict';

const { createServer } = require('node:http');
const { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } = require('node:crypto');
const { createReadStream, mkdirSync } = require('node:fs');
const { readFile, stat } = require('node:fs/promises');
const { resolve, join, extname, sep } = require('node:path');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const model = require('./dist/property-data.js');
const rebuildPropertyData = require('./property-import.cjs');
const createAdminStore = require('./super-admin-store.cjs');

const hashPassword = promisify(scrypt);
const root = join(__dirname, 'dist');
const databasePath = resolve(process.env.HOMELEDGER_DB || join(__dirname, 'data', 'homeledger.sqlite'));
mkdirSync(resolve(databasePath, '..'), { recursive: true });
const db = new DatabaseSync(databasePath);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_salt TEXT NOT NULL, password_hash TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), expires INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS property_requests (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    request_id TEXT NOT NULL, checksum TEXT NOT NULL, response TEXT NOT NULL,
    PRIMARY KEY (workspace_id, request_id)
  ) STRICT;
`);
const adminStore = createAdminStore(db);
const findWorkspace = db.prepare('SELECT * FROM workspaces WHERE email = ?');
const insertWorkspace = db.prepare(`INSERT INTO workspaces
  (id, email, password_salt, password_hash, display_name, workspace_name, joined_at, role)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
const findSession = db.prepare(`SELECT workspace_id, email, role, status FROM sessions
  JOIN workspaces ON workspaces.id = sessions.workspace_id WHERE token_hash = ? AND expires > ?`);
const insertSession = db.prepare(`INSERT INTO sessions SELECT ?, id, ? FROM workspaces WHERE id = ? AND status = 'active'`);
const recordSignIn = db.prepare('UPDATE workspaces SET last_sign_in_at = ? WHERE id = ?');
const readCustomerProfile = db.prepare("SELECT display_name AS name, workspace_name AS workspace FROM workspaces WHERE id = ? AND role = 'customer' AND status = 'active'");
const saveCustomerProfile = db.prepare("UPDATE workspaces SET display_name = ?, workspace_name = ? WHERE id = ? AND role = 'customer' AND status = 'active'");
const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
const deleteExpired = db.prepare('DELETE FROM sessions WHERE expires <= ?');
const findRequest = db.prepare('SELECT checksum, response FROM property_requests WHERE workspace_id = ? AND request_id = ?');
const saveRequest = db.prepare('INSERT INTO property_requests VALUES (?, ?, ?, ?)');
const recordTables = {
  properties: {},
  blocks: { links: { property_id: 'properties' } },
  floors: { links: { block_id: 'blocks' } },
  units: { links: { floor_id: 'floors' } },
  parties: {},
  leases: { links: { unit_id: 'units', tenant_id: 'parties' }, amounts: ['rent_paise', 'deposit_paise'] },
  bills: {
    links: { lease_id: 'leases', unit_id: 'units', payer_id: 'parties' },
    keys: ['period'], unique: ['lease_id', 'period'], amounts: ['total_paise'],
  },
  payments: { links: { payer_id: 'parties' }, keys: ['reference'], unique: ['payer_id', 'reference'], amounts: ['amount_paise'] },
  payment_allocations: { links: { payment_id: 'payments', bill_id: 'bills' }, amounts: ['amount_paise'] },
  deposits: { links: { lease_id: 'leases' }, amounts: ['amount_paise'] },
  audit_events: {},
};
const stores = Object.entries(recordTables).map(([table, { links = {}, amounts = [], keys = [], unique }]) => {
  // Table and field names come from the static schema above.
  const strings = [...Object.keys(links), ...keys].map(field => `${field} TEXT GENERATED ALWAYS AS (json_extract(record, '$.${field}')) NOT NULL`);
  const money = amounts.map(field => `${field} INTEGER GENERATED ALWAYS AS (json_extract(record, '$.${field}')) NOT NULL CHECK (${field} >= 0)`);
  const constraints = Object.entries(links).map(([field, target]) =>
    `FOREIGN KEY (workspace_id, ${field}) REFERENCES ${target}(workspace_id, id)`);
  if (unique) constraints.push(`UNIQUE (workspace_id, ${unique.join(', ')})`);
  db.exec(`CREATE TABLE IF NOT EXISTS ${table} (${[
    'workspace_id TEXT NOT NULL REFERENCES workspaces(id)',
    'id TEXT NOT NULL',
    "record TEXT NOT NULL CHECK (json_valid(record) AND json_extract(record, '$.id') = id AND json_extract(record, '$.workspace_id') = workspace_id)",
    ...strings, ...money, 'PRIMARY KEY (workspace_id, id)', ...constraints,
  ].join(', ')}) STRICT;`);
  return {
    table,
    read: db.prepare(`SELECT record FROM ${table} WHERE workspace_id = ? ORDER BY rowid`),
    save: db.prepare(`INSERT INTO ${table} (workspace_id, id, record) VALUES (?, ?, ?)
      ON CONFLICT(workspace_id, id) DO UPDATE SET record = excluded.record`),
  };
});
const digest = value => createHash('sha256').update(value).digest('hex');
db.exec(`
  CREATE TABLE IF NOT EXISTS customer_avatars (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id),
    mime TEXT NOT NULL, image BLOB NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS lease_agreements (
    workspace_id TEXT NOT NULL, lease_id TEXT NOT NULL, mime TEXT NOT NULL, image BLOB NOT NULL,
    PRIMARY KEY (workspace_id, lease_id),
    FOREIGN KEY (workspace_id, lease_id) REFERENCES leases(workspace_id, id)
  ) STRICT;
`);
const readAvatar = db.prepare('SELECT mime, image FROM customer_avatars WHERE workspace_id = ?');
const hasAvatar = db.prepare('SELECT 1 FROM customer_avatars WHERE workspace_id = ?');
const saveAvatar = db.prepare(`INSERT INTO customer_avatars VALUES (?, ?, ?)
  ON CONFLICT(workspace_id) DO UPDATE SET mime = excluded.mime, image = excluded.image`);
const readAgreement = db.prepare('SELECT mime, image FROM lease_agreements WHERE workspace_id = ? AND lease_id = ?');
const listAgreementIds = db.prepare('SELECT lease_id FROM lease_agreements WHERE workspace_id = ?');
const findLease = db.prepare('SELECT id FROM leases WHERE workspace_id = ? AND id = ?');
const saveAgreement = db.prepare(`INSERT INTO lease_agreements VALUES (?, ?, ?, ?)
  ON CONFLICT(workspace_id, lease_id) DO UPDATE SET mime = excluded.mime, image = excluded.image`);
const maxImageBytes = 5 * 1024 * 1024;
const maxImageRequestBytes = 4 * Math.ceil(maxImageBytes / 3) + 4096;
const sessionDuration = 60 * 60 * 12;
const secureCookie = process.env.HOMELEDGER_SECURE_COOKIE === '1';
const customerCookie = 'homeledger_auth';
const adminCookie = 'homeledger_admin_auth';
const cookie = (name, token, age) => `${name}=${token}; Path=/; HttpOnly; SameSite=Lax${age === undefined ? '' : `; Max-Age=${age}`}${secureCookie ? '; Secure' : ''}`;
const authAttempts = new Map();

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

function json(response, status, data, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  response.end(JSON.stringify(data));
}

async function body(request, limit = 1024 * 1024) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw failure(415, 'Send a JSON request.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw failure(413, 'The request is too large.');
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw failure(400, 'Send a valid JSON object.');
  }
}

function uploadedImage(value) {
  if (typeof value !== 'string') throw failure(400, 'Choose a JPG, PNG or WebP image.');
  const comma = value.indexOf(',');
  const match = comma < 0 ? null : /^data:(image\/(?:jpeg|png|webp));base64$/.exec(value.slice(0, comma));
  if (!match) throw failure(400, 'Choose a JPG, PNG or WebP image.');
  const encoded = value.slice(comma + 1);
  const image = Buffer.from(encoded, 'base64');
  if (image.length > maxImageBytes) throw failure(413, 'Image must be 5 MB or smaller.');
  const mime = match[1];
  const valid = {
    'image/jpeg': image.subarray(0, 3).toString('hex') === 'ffd8ff',
    'image/png': image.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    'image/webp': image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP',
  };
  if (!valid[mime] || image.toString('base64') !== encoded) {
    throw failure(400, 'Choose a JPG, PNG or WebP image.');
  }
  return { mime, image };
}

function sendImage(response, record) {
  if (!record) throw failure(404, 'Image unavailable.');
  response.writeHead(200, {
    'Content-Type': record.mime,
    'Content-Length': record.image.length,
    'Cache-Control': 'private, no-store',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  response.end(record.image);
}

function authRateLimit(request) {
  const now = Date.now();
  for (const [key, value] of authAttempts) {
    if (value.expires <= now) authAttempts.delete(key);
  }
  const key = request.socket.remoteAddress;
  const attempts = authAttempts.get(key) ?? { count: 0, expires: now + 60_000 };
  if (attempts.count >= 12 || authAttempts.size >= 10_000) throw failure(429, 'Try again in one minute.');
  attempts.count++;
  authAttempts.set(key, attempts);
}

function sessionToken(request, name) {
  const value = request.headers.cookie?.split(';').map(pair => pair.trim())
    .find(pair => pair.startsWith(name + '='))?.slice(name.length + 1);
  return /^[a-f0-9]{64}$/.test(value ?? '') ? value : '';
}

function credentials(input) {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = input.password;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254
      || typeof password !== 'string' || password.length < 8 || password.length > 256) {
    throw failure(400, 'Enter a valid email and a password of 8 to 256 characters.');
  }
  return { email, password };
}

function profileName(value) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120) {
    throw failure(400, 'Enter a name of up to 120 characters.');
  }
  return value.trim();
}

async function authenticate(request, response, signUp) {
  authRateLimit(request);
  const input = await body(request);
  const { email, password } = credentials(input);
  let account = findWorkspace.get(email);
  const salt = signUp || !account ? randomBytes(16).toString('hex') : account.password_salt;
  const hash = await hashPassword(password, salt, 64);
  if (signUp) {
    if (findWorkspace.get(email)) throw failure(409, 'An account already exists for this email. Sign in to continue.');
    account = { id: randomUUID(), role: 'customer', status: 'active' };
    insertWorkspace.run(account.id, email, salt, hash.toString('hex'),
      profileName(input.name), profileName(input.workspace), new Date().toISOString(), account.role);
  } else if (!account || !timingSafeEqual(hash, Buffer.from(account.password_hash, 'hex'))) {
    throw failure(401, 'Email or password is incorrect.');
  } else {
    account = findWorkspace.get(email);
  }
  if (account.status !== 'active') throw failure(403, 'This account is suspended.');
  if (!signUp) {
    const expectedRole = input.mode === 'super-admin' ? 'super_admin' : 'customer';
    if (account.role !== expectedRole) {
      throw failure(403, expectedRole === 'super_admin' ? 'Super Admin access required.' : 'Customer account required.');
    }
  }
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  const name = account.role === 'super_admin' ? adminCookie : customerCookie;
  const oldSession = currentSession(request, account.role);
  const legacyAdmin = account.role === 'customer' ? currentSession(request, 'super_admin') : undefined;
  const cookies = [cookie(name, token, account.role === 'customer' ? sessionDuration : undefined)];
  if (legacyAdmin?.cookieName === customerCookie) {
    cookies.push(cookie(adminCookie, sessionToken(request, customerCookie)));
  } else if (oldSession?.cookieName === customerCookie && account.role === 'super_admin') {
    cookies.push(cookie(customerCookie, '', 0));
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    deleteExpired.run(now);
    if (oldSession) deleteSession.run(oldSession.tokenHash);
    if (!insertSession.run(digest(token), now + sessionDuration * 1000, account.id).changes) {
      throw failure(403, 'This account is suspended.');
    }
    if (account.role === 'customer') recordSignIn.run(new Date(now).toISOString(), account.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  json(response, signUp ? 201 : 200, {
    workspaceId: account.id, destination: account.role === 'super_admin' ? '/super-admin' : '/app',
  }, { 'Set-Cookie': cookies });
}

function currentSession(request, role) {
  const names = role === 'super_admin' ? [adminCookie, customerCookie] : [customerCookie];
  for (const cookieName of names) {
    const token = sessionToken(request, cookieName);
    if (!token) continue;
    const tokenHash = digest(token);
    const session = findSession.get(tokenHash, Date.now());
    if (session?.role === role && session.status === 'active') return { ...session, tokenHash, cookieName };
  }
}

function signOut(request, response, role) {
  const session = currentSession(request, role);
  if (session) deleteSession.run(session.tokenHash);
  const name = session?.cookieName ?? (role === 'super_admin' ? adminCookie : customerCookie);
  return json(response, 200, {}, { 'Set-Cookie': cookie(name, '', 0) });
}

function requireRole(request, role) {
  const session = currentSession(request, role);
  if (session) return session;
  if (currentSession(request, role === 'customer' ? 'super_admin' : 'customer')) {
    throw failure(403, role === 'super_admin' ? 'Super Admin access required.' : 'Customer access required.');
  }
  throw failure(401, 'Sign in to HomeLedger.');
}

function readWorkspace(workspaceId) {
  return Object.fromEntries(stores.map(({ table, read }) =>
    [table, read.all(workspaceId).map(row => JSON.parse(row.record))]));
}

function updateWorkspace(workspaceId, requestId, checksum, update) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const previous = findRequest.get(workspaceId, requestId);
    if (previous && previous.checksum !== checksum) throw failure(409, 'This request was already used.');
    if (previous) {
      const result = JSON.parse(previous.response);
      db.exec('COMMIT');
      return result;
    }
    const data = readWorkspace(workspaceId);
    const original = new Map(Object.values(data).flat().map(record => [record.id, JSON.stringify(record)]));
    const record = update(data);
    for (const { table, save } of stores) {
      for (const row of data[table]) {
        const payload = JSON.stringify(row);
        if (payload !== original.get(row.id)) save.run(workspaceId, row.id, payload);
      }
    }
    saveRequest.run(workspaceId, requestId, checksum, JSON.stringify(record));
    db.exec('COMMIT');
    return record;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function writeCommand(workspaceId, input) {
  const { action, values, requestId } = input;
  if (typeof action !== 'string' || !values || typeof values !== 'object' || Array.isArray(values)
      || Object.values(values).some(value => typeof value !== 'string' || value.length > 1024)
      || typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId)) {
    throw failure(400, 'Send a valid property action.');
  }
  return updateWorkspace(workspaceId, requestId, digest(JSON.stringify([action, values])), data => {
    try {
      return model.apply(data, action, values, workspaceId);
    } catch (error) {
      throw failure(422, error.message);
    }
  });
}

function importWorkspace(workspaceId, snapshot) {
  const checksum = digest(JSON.stringify(snapshot));
  return updateWorkspace(workspaceId, 'import:' + checksum, checksum, data => {
    if (data.properties.length) throw failure(409, 'Import requires an empty property workspace.');
    let rebuilt;
    try {
      rebuilt = rebuildPropertyData(snapshot, workspaceId);
    } catch (error) {
      throw failure(422, error.message);
    }
    Object.assign(data, rebuilt);
    return { properties: data.properties.length, bills: data.bills.length, payments: data.payments.length };
  });
}

function requireSameOrigin(request) {
    const origin = request.headers.origin;
    const protocol = secureCookie ? 'https:' : 'http:';
    if (['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])
        || (origin && origin !== protocol + '//' + request.headers.host)) {
      throw failure(403, 'Use the same website to access the API.');
    }
}

async function api(request, response, path) {
  if (request.method === 'POST') {
    requireSameOrigin(request);
    if (path === '/api/signup' || path === '/api/signin') return authenticate(request, response, path === '/api/signup');
    if (path === '/api/signout') return signOut(request, response, 'customer');
  }
  if (path === '/api/session' && request.method === 'GET') {
    const session = currentSession(request, 'customer');
    if (!session) throw failure(401, 'Sign in to HomeLedger.');
    return json(response, 200, { email: session.email, workspaceId: session.workspace_id, role: session.role });
  }
  if (path === '/api/super-admin' || path.startsWith('/api/super-admin/')) {
    return adminApi(request, response, path);
  }
  const session = requireRole(request, 'customer');
  if (request.headers['x-homeledger-account'] !== undefined
      && request.headers['x-homeledger-account'] !== encodeURIComponent(session.email)) {
    throw failure(401, 'Sign in to HomeLedger.');
  }
  if (path === '/api/customer-profile') {
    if (request.method === 'GET') return json(response, 200, readCustomerProfile.get(session.workspace_id));
    if (request.method === 'POST') {
      const input = await body(request, maxImageRequestBytes);
      const current = requireRole(request, 'customer');
      const name = profileName(input.name);
      const workspace = profileName(input.workspace);
      if (!name || !workspace) throw failure(400, 'Enter your name and workspace name.');
      const avatar = input.avatar === undefined ? undefined : uploadedImage(input.avatar);
      db.exec('BEGIN IMMEDIATE');
      try {
        if (!saveCustomerProfile.run(name, workspace, current.workspace_id).changes) {
          throw failure(401, 'Sign in to HomeLedger.');
        }
        if (avatar) saveAvatar.run(current.workspace_id, avatar.mime, avatar.image);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return json(response, 200, { name, workspace });
    }
  }
  if (path === '/api/customer-profile/avatar' && request.method === 'GET') {
    return sendImage(response, readAvatar.get(session.workspace_id));
  }
  const agreement = path.match(/^\/api\/properties\/leases\/([a-f0-9-]{36})\/agreement$/);
  if (agreement) {
    const leaseId = agreement[1];
    if (request.method === 'GET') return sendImage(response, readAgreement.get(session.workspace_id, leaseId));
    if (request.method === 'POST') {
      const { image } = await body(request, maxImageRequestBytes);
      const current = requireRole(request, 'customer');
      if (!findLease.get(current.workspace_id, leaseId)) throw failure(404, 'Lease unavailable.');
      const upload = uploadedImage(image);
      saveAgreement.run(current.workspace_id, leaseId, upload.mime, upload.image);
      return json(response, 200, {});
    }
  }
  if (path === '/api/property-import' && request.method === 'POST') {
    const snapshot = await body(request);
    return json(response, 200, importWorkspace(requireRole(request, 'customer').workspace_id, snapshot));
  }
  if (path === '/api/properties') {
    if (request.method === 'GET') {
      const data = readWorkspace(session.workspace_id);
      const agreementLeaseIds = listAgreementIds.all(session.workspace_id).map(row => row.lease_id);
      return json(response, 200, { ...data, agreementLeaseIds });
    }
    if (request.method === 'POST') {
      const input = await body(request);
      return json(response, 200, writeCommand(requireRole(request, 'customer').workspace_id, input));
    }
  }
  throw failure(404, 'This API route does not exist.');
}

async function adminApi(request, response, path) {
  const admin = requireRole(request, 'super_admin');
  if (path === '/api/super-admin/signout' && request.method === 'POST') {
    return signOut(request, response, 'super_admin');
  }
  if (path === '/api/super-admin/access' && request.method === 'GET') {
    return json(response, 200, { email: admin.email, role: 'Super Admin' });
  }
  if (path === '/api/super-admin/customers' && request.method === 'GET') {
    const query = new URL(request.url, 'http://localhost').searchParams;
    const status = query.get('status') || '';
    const search = (query.get('q') || '').trim().normalize().toLowerCase();
    if (!['', 'active', 'suspended'].includes(status) || search.length > 254) {
      throw failure(400, 'Invalid customer filter.');
    }
    return json(response, 200, adminStore.customers(status, search));
  }
  if (path === '/api/super-admin/activity' && request.method === 'GET') {
    return json(response, 200, adminStore.activity());
  }
  const customerPath = path.match(/^\/api\/super-admin\/customers\/([a-f0-9-]{36})(\/avatar)?$/);
  if (customerPath && request.method === 'GET') {
    const [, id, avatarPath] = customerPath;
    if (avatarPath) return sendImage(response, readAvatar.get(id));
    const customer = adminStore.customer(id);
    if (!customer) throw failure(404, 'Customer account not found.');
    return json(response, 200, { ...customer, hasAvatar: Boolean(hasAvatar.get(id)) });
  }
  const target = path.match(/^\/api\/super-admin\/customers\/([a-f0-9-]{36})\/status$/);
  if (target && request.method === 'POST') {
    const { status, expectedStatus } = await body(request);
    if (!['active', 'suspended'].includes(status) || !['active', 'suspended'].includes(expectedStatus)
        || status === expectedStatus) throw failure(400, 'Select a valid status change.');
    const fresh = requireRole(request, 'super_admin');
    return json(response, 200, adminStore.setStatus(fresh.workspace_id, target[1], status, expectedStatus));
  }
  throw failure(404, 'This API route does not exist.');
}

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
};

async function sendFile(request, response, filename) {
  const file = await stat(filename).catch(() => null);
  if (!file?.isFile()) throw failure(404, 'Page unavailable.');
  response.writeHead(200, { 'Content-Type': types[extname(filename)] ?? 'application/octet-stream', 'Content-Length': file.size });
  if (request.method === 'HEAD') return response.end();
  createReadStream(filename).on('error', error => response.destroy(error)).pipe(response);
}

function html(request, response, status, content) {
  response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(request.method === 'HEAD' ? undefined : content);
}

function redirect(response, location) {
  response.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  response.end();
}

function denied(request, response, signedIn, adminArea = false) {
  const title = signedIn ? 'Access denied' : 'Sign in required';
  const switchAccount = signedIn && adminArea
    ? '<p>Sign in with your separate Super Admin account.</p><p><a class="button primary" href="/?super-admin=1">Super Admin sign in</a></p>'
    : '';
  return html(request, response, signedIn ? 403 : 401,
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} | HomeLedger</title><link rel="stylesheet" href="/styles.css">
    <main class="auth-page"><section class="auth-card"><h1>${title}</h1>
    ${switchAccount}<p><a href="/">${signedIn ? 'Back to HomeLedger' : 'Sign in to HomeLedger'}</a></p></section></main></html>`);
}

const adminPages = new Set(['/super-admin', '/super-admin/customers', '/super-admin/admin-access', '/super-admin/activity-log']);

async function serve(request, response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  let path;
  try { path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
  catch { throw failure(400, 'Invalid path.'); }
  if (path.startsWith('/api/')) return api(request, response, path);
  if (path === '/switch-to-admin' && request.method === 'POST') {
    requireSameOrigin(request);
    response.writeHead(303, { Location: '/?super-admin=1', 'Cache-Control': 'no-store' });
    return response.end();
  }
  if (!['GET', 'HEAD'].includes(request.method)) throw failure(405, 'Method unavailable.');
  if (path === '/super-admin' || path.startsWith('/super-admin/')) {
    const session = currentSession(request, 'super_admin');
    const customer = !session && currentSession(request, 'customer');
    if (!session && !customer && (adminPages.has(path) || path === '/super-admin/')) {
      return redirect(response, '/?super-admin=1');
    }
    if (!session) return denied(request, response, Boolean(customer), adminPages.has(path));
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (path === '/super-admin/') return redirect(response, '/super-admin');
    if (adminPages.has(path)) return sendFile(request, response, join(__dirname, 'admin', 'index.html'));
    if (path === '/super-admin/ui.js') return sendFile(request, response, join(__dirname, 'admin', 'ui.js'));
    if (path === '/super-admin/ui.css') return sendFile(request, response, join(__dirname, 'admin', 'ui.css'));
    throw failure(404, 'Page unavailable.');
  }
  if (path === '/app' || path === '/' || path.toLowerCase() === '/index.html') {
    const source = await readFile(join(root, 'index.html'), 'utf8');
    const adminSignIn = path === '/' && new URL(request.url, 'http://localhost').searchParams.get('super-admin') === '1';
    const session = currentSession(request, adminSignIn ? 'super_admin' : 'customer');
    if (path !== '/' && path !== '/app') return redirect(response, '/');
    if (path === '/' && session) return redirect(response, adminSignIn ? '/super-admin' : '/app');
    if (path === '/app' && !session) return denied(request, response, Boolean(currentSession(request, 'super_admin')));
    const state = session ? { id: session.workspace_id, email: session.email } : null;
    const bootstrap = JSON.stringify(state).replace(/</g, '\\u003c');
    return html(request, response, 200, source.replace('<!-- auth-bootstrap -->',
      () => `<script id="server-account" type="application/json">${bootstrap}</script>`));
  }
  const filename = resolve(root, '.' + path);
  if (!filename.startsWith(root + sep) || filename.toLowerCase() === join(root, 'index.html').toLowerCase()) {
    throw failure(404, 'Page unavailable.');
  }
  return sendFile(request, response, filename);
}

async function setupSuperAdmin() {
  const { email, password } = credentials({
    email: process.env.HOMELEDGER_ADMIN_EMAIL, password: process.env.HOMELEDGER_ADMIN_PASSWORD,
  });
  const salt = randomBytes(16).toString('hex');
  const hash = (await hashPassword(password, salt, 64)).toString('hex');
  if (db.prepare("SELECT 1 FROM workspaces WHERE role = 'super_admin'").get()) {
    throw new Error('A Super Admin already exists.');
  }
  if (findWorkspace.get(email)) throw new Error('Use a dedicated email that is not registered as a customer.');
  insertWorkspace.run(randomUUID(), email, salt, hash, 'Super Admin', null, new Date().toISOString(), 'super_admin');
  console.log('Super Admin created. Sign in through the HomeLedger sign-in page.');
}

async function resetSuperAdminPassword() {
  const { email, password } = credentials({
    email: process.env.HOMELEDGER_ADMIN_EMAIL, password: process.env.HOMELEDGER_ADMIN_PASSWORD,
  });
  const salt = randomBytes(16).toString('hex');
  const hash = (await hashPassword(password, salt, 64)).toString('hex');
  db.exec('BEGIN IMMEDIATE');
  try {
    const admin = db.prepare("SELECT id FROM workspaces WHERE email = ? AND role = 'super_admin'").get(email);
    if (!admin) throw new Error('Super Admin account not found.');
    db.prepare('UPDATE workspaces SET password_salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, admin.id);
    db.prepare('DELETE FROM sessions WHERE workspace_id = ?').run(admin.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  console.log('Super Admin password updated.');
}

const host = process.env.HOMELEDGER_HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8000);
const setupCommand = process.argv[2];
if (setupCommand === 'setup-super-admin' || setupCommand === 'reset-super-admin-password') {
  (setupCommand === 'setup-super-admin' ? setupSuperAdmin() : resetSuperAdminPassword()).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  }).finally(() => db.close());
} else createServer((request, response) => {
  serve(request, response).catch(error => {
    if (!error.status) console.error(error);
    if (response.headersSent) return response.destroy();
    json(response, error.status || 500, { error: error.status ? error.message : 'The server could not complete the request.' });
  });
}).listen(port, host, function () {
  console.log(`HomeLedger listening at http://${host}:${this.address().port}/`);
});
