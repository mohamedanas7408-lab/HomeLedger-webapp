'use strict';

const { createServer } = require('node:http');
const { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } = require('node:crypto');
const { createReadStream } = require('node:fs');
const { readFile, stat } = require('node:fs/promises');
const { resolve, join, extname, sep } = require('node:path');
const { promisify } = require('node:util');
const openDatabase = require('./database.cjs');
const model = require('./dist/property-data.js');
const rebuildPropertyData = require('./property-import.cjs');
const createAdminStore = require('./super-admin-store.cjs');

const hashPassword = promisify(scrypt);
const root = join(__dirname, 'dist');
const db = openDatabase(process.env.DATABASE_URL, process.env.HOMELEDGER_DB || join(__dirname, 'data', 'homeledger.sqlite'));
const adminStore = createAdminStore(db);
const lockWorkspace = db.prepare('SELECT id FROM workspaces WHERE id = ?' + (db.postgres ? ' FOR UPDATE' : ''));
const findWorkspace = db.prepare('SELECT * FROM workspaces WHERE email = ?');
const insertWorkspace = db.prepare(`INSERT INTO workspaces
  (id, email, password_salt, password_hash, display_name, workspace_name, joined_at, role)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING`);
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
const stores = Object.keys(recordTables).map(table => ({
  table,
  read: db.prepare(`SELECT record FROM ${table} WHERE workspace_id = ? ORDER BY rowid`),
  save: db.prepare(`INSERT INTO ${table} (workspace_id, id, record) VALUES (?, ?, ?)
    ON CONFLICT(workspace_id, id) DO UPDATE SET record = excluded.record`),
}));
const digest = value => createHash('sha256').update(value).digest('hex');
async function initializeDatabase() {
  const strict = db.postgres ? '' : ' STRICT';
  const stored = db.postgres ? ' STORED' : '';
  const extract = field => db.postgres ? `(record::jsonb ->> '${field}')` : `json_extract(record, '$.${field}')`;
  return db.transaction(async () => {
    if (db.postgres) await db.exec('SELECT pg_advisory_xact_lock(185319219, 1)');
    await db.exec(`
      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_salt TEXT NOT NULL, password_hash TEXT NOT NULL
      )${strict};
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), expires ${db.postgres ? 'BIGINT' : 'INTEGER'} NOT NULL
      )${strict};
      CREATE TABLE IF NOT EXISTS property_requests (
        workspace_id TEXT NOT NULL REFERENCES workspaces(id),
        request_id TEXT NOT NULL, checksum TEXT NOT NULL, response TEXT NOT NULL,
        PRIMARY KEY (workspace_id, request_id)
      )${strict};
    `);
    await adminStore.initialize();
    for (const [table, { links = {}, amounts = [], keys = [], unique }] of Object.entries(recordTables)) {
      // Table and field names come from the static schema above.
      const strings = [...Object.keys(links), ...keys].map(field =>
        `${field} TEXT GENERATED ALWAYS AS (${extract(field)})${stored} NOT NULL`);
      const money = amounts.map(field => {
        const amount = db.postgres ? `${extract(field)}::bigint` : extract(field);
        return `${field} ${db.postgres ? 'BIGINT' : 'INTEGER'} GENERATED ALWAYS AS (${amount})${stored} NOT NULL CHECK (${field} >= 0)`;
      });
      const constraints = Object.entries(links).map(([field, target]) =>
        `FOREIGN KEY (workspace_id, ${field}) REFERENCES ${target}(workspace_id, id)`);
      if (unique) constraints.push(`UNIQUE (workspace_id, ${unique.join(', ')})`);
      await db.exec(`CREATE TABLE IF NOT EXISTS ${table} (${[
        'workspace_id TEXT NOT NULL REFERENCES workspaces(id)',
        'id TEXT NOT NULL',
        db.postgres ? 'rowid BIGINT GENERATED ALWAYS AS IDENTITY' : '',
        `record TEXT NOT NULL CHECK (${db.postgres ? '' : 'json_valid(record) AND '}
          (${extract('id')}) IS NOT NULL AND (${extract('id')}) = id AND
          (${extract('workspace_id')}) IS NOT NULL AND (${extract('workspace_id')}) = workspace_id)`,
        ...strings, ...money, 'PRIMARY KEY (workspace_id, id)', ...constraints,
      ].filter(Boolean).join(', ')})${strict};`);
    }
    await db.exec(`
      CREATE TABLE IF NOT EXISTS customer_avatars (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id),
        mime TEXT NOT NULL, image ${db.postgres ? 'BYTEA' : 'BLOB'} NOT NULL
      )${strict};
      CREATE TABLE IF NOT EXISTS lease_agreements (
        workspace_id TEXT NOT NULL, lease_id TEXT NOT NULL, mime TEXT NOT NULL, image ${db.postgres ? 'BYTEA' : 'BLOB'} NOT NULL,
        PRIMARY KEY (workspace_id, lease_id),
        FOREIGN KEY (workspace_id, lease_id) REFERENCES leases(workspace_id, id)
      )${strict};
    `);
    if (db.postgres) {
      for (const table of ['workspaces', 'sessions', 'platform_activity', 'property_requests',
        ...Object.keys(recordTables), 'customer_avatars', 'lease_agreements']) {
        await db.exec(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      }
    }
  });
}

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
const secureCookie = process.env.VERCEL === '1' || process.env.HOMELEDGER_SECURE_COOKIE === '1';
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
  let account = await findWorkspace.get(email);
  const salt = signUp || !account ? randomBytes(16).toString('hex') : account.password_salt;
  const hash = await hashPassword(password, salt, 64);
  if (signUp) {
    account = { id: randomUUID(), role: 'customer', status: 'active' };
  } else if (!account || !timingSafeEqual(hash, Buffer.from(account.password_hash, 'hex'))) {
    throw failure(401, 'Email or password is incorrect.');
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
  const oldSession = await currentSession(request, account.role);
  const legacyAdmin = account.role === 'customer' ? await currentSession(request, 'super_admin') : undefined;
  const cookies = [cookie(name, token, account.role === 'customer' ? sessionDuration : undefined)];
  if (legacyAdmin?.cookieName === customerCookie) {
    cookies.push(cookie(adminCookie, sessionToken(request, customerCookie)));
  } else if (oldSession?.cookieName === customerCookie && account.role === 'super_admin') {
    cookies.push(cookie(customerCookie, '', 0));
  }
  await deleteExpired.run(now);
  await db.transaction(async () => {
    if (signUp) {
      const inserted = await insertWorkspace.run(account.id, email, salt, hash.toString('hex'),
        profileName(input.name), profileName(input.workspace), new Date(now).toISOString(), account.role);
      if (!inserted.changes) throw failure(409, 'An account already exists for this email. Sign in to continue.');
    } else {
      await lockWorkspace.get(account.id);
      const fresh = await findWorkspace.get(email);
      if (!fresh || fresh.password_hash !== hash.toString('hex')) throw failure(401, 'Email or password is incorrect.');
    }
    if (oldSession) await deleteSession.run(oldSession.tokenHash);
    if (!(await insertSession.run(digest(token), now + sessionDuration * 1000, account.id)).changes) {
      throw failure(403, 'This account is suspended.');
    }
    if (account.role === 'customer') await recordSignIn.run(new Date(now).toISOString(), account.id);
  });
  json(response, signUp ? 201 : 200, {
    workspaceId: account.id, destination: account.role === 'super_admin' ? '/super-admin' : '/app',
  }, { 'Set-Cookie': cookies });
}

async function currentSession(request, role) {
  const names = role === 'super_admin' ? [adminCookie, customerCookie] : [customerCookie];
  for (const cookieName of names) {
    const token = sessionToken(request, cookieName);
    if (!token) continue;
    const tokenHash = digest(token);
    const session = await findSession.get(tokenHash, Date.now());
    if (session?.role === role && session.status === 'active') return { ...session, tokenHash, cookieName };
  }
}

async function signOut(request, response, role) {
  const session = await currentSession(request, role);
  if (session) await deleteSession.run(session.tokenHash);
  const name = session?.cookieName ?? (role === 'super_admin' ? adminCookie : customerCookie);
  return json(response, 200, {}, { 'Set-Cookie': cookie(name, '', 0) });
}

async function requireRole(request, role) {
  const session = await currentSession(request, role);
  if (session) return session;
  if (await currentSession(request, role === 'customer' ? 'super_admin' : 'customer')) {
    throw failure(403, role === 'super_admin' ? 'Super Admin access required.' : 'Customer access required.');
  }
  throw failure(401, 'Sign in to HomeLedger.');
}

async function readWorkspace(workspaceId) {
  const data = {};
  for (const { table, read } of stores) {
    data[table] = (await read.all(workspaceId)).map(row => JSON.parse(row.record));
  }
  return data;
}

async function lockCustomerWorkspace(session) {
  await lockWorkspace.get(session.workspace_id);
  const current = await findSession.get(session.tokenHash, Date.now());
  if (current?.workspace_id !== session.workspace_id || current.role !== 'customer' || current.status !== 'active') {
    throw failure(401, 'Sign in to HomeLedger.');
  }
}

function updateWorkspace(session, requestId, checksum, update) {
  const workspaceId = session.workspace_id;
  return db.transaction(async () => {
    await lockCustomerWorkspace(session);
    const previous = await findRequest.get(workspaceId, requestId);
    if (previous && previous.checksum !== checksum) throw failure(409, 'This request was already used.');
    if (previous) return JSON.parse(previous.response);
    const data = await readWorkspace(workspaceId);
    const original = new Map(Object.values(data).flat().map(record => [record.id, JSON.stringify(record)]));
    const record = update(data);
    for (const { table, save } of stores) {
      for (const row of data[table]) {
        const payload = JSON.stringify(row);
        if (payload !== original.get(row.id)) await save.run(workspaceId, row.id, payload);
      }
    }
    await saveRequest.run(workspaceId, requestId, checksum, JSON.stringify(record));
    return record;
  });
}

function writeCommand(session, input) {
  const { action, values, requestId } = input;
  if (typeof action !== 'string' || !values || typeof values !== 'object' || Array.isArray(values)
      || Object.values(values).some(value => typeof value !== 'string' || value.length > 1024)
      || typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId)) {
    throw failure(400, 'Send a valid property action.');
  }
  return updateWorkspace(session, requestId, digest(JSON.stringify([action, values])), data => {
    try {
      return model.apply(data, action, values, session.workspace_id);
    } catch (error) {
      throw failure(422, error.message);
    }
  });
}

function importWorkspace(session, snapshot) {
  const checksum = digest(JSON.stringify(snapshot));
  return updateWorkspace(session, 'import:' + checksum, checksum, data => {
    if (data.properties.length) throw failure(409, 'Import requires an empty property workspace.');
    let rebuilt;
    try {
      rebuilt = rebuildPropertyData(snapshot, session.workspace_id);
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
    const session = await currentSession(request, 'customer');
    if (!session) throw failure(401, 'Sign in to HomeLedger.');
    return json(response, 200, { email: session.email, workspaceId: session.workspace_id, role: session.role });
  }
  if (path === '/api/super-admin' || path.startsWith('/api/super-admin/')) {
    return adminApi(request, response, path);
  }
  const session = await requireRole(request, 'customer');
  if (request.headers['x-homeledger-account'] !== undefined
      && request.headers['x-homeledger-account'] !== encodeURIComponent(session.email)) {
    throw failure(401, 'Sign in to HomeLedger.');
  }
  if (path === '/api/customer-profile') {
    if (request.method === 'GET') return json(response, 200, await readCustomerProfile.get(session.workspace_id));
    if (request.method === 'POST') {
      const input = await body(request, maxImageRequestBytes);
      const current = await requireRole(request, 'customer');
      const name = profileName(input.name);
      const workspace = profileName(input.workspace);
      if (!name || !workspace) throw failure(400, 'Enter your name and workspace name.');
      const avatar = input.avatar === undefined ? undefined : uploadedImage(input.avatar);
      await db.transaction(async () => {
        if (!(await saveCustomerProfile.run(name, workspace, current.workspace_id)).changes) {
          throw failure(401, 'Sign in to HomeLedger.');
        }
        if (avatar) await saveAvatar.run(current.workspace_id, avatar.mime, avatar.image);

      });
      return json(response, 200, { name, workspace });
    }
  }
  if (path === '/api/customer-profile/avatar' && request.method === 'GET') {
    return sendImage(response, await readAvatar.get(session.workspace_id));
  }
  const agreement = path.match(/^\/api\/properties\/leases\/([a-f0-9-]{36})\/agreement$/);
  if (agreement) {
    const leaseId = agreement[1];
    if (request.method === 'GET') return sendImage(response, await readAgreement.get(session.workspace_id, leaseId));
    if (request.method === 'POST') {
      const { image } = await body(request, maxImageRequestBytes);
      const current = await requireRole(request, 'customer');
      const upload = uploadedImage(image);
      await db.transaction(async () => {
        await lockCustomerWorkspace(current);
        if (!await findLease.get(current.workspace_id, leaseId)) throw failure(404, 'Lease unavailable.');
        await saveAgreement.run(current.workspace_id, leaseId, upload.mime, upload.image);
      });
      return json(response, 200, {});
    }
  }
  if (path === '/api/property-import' && request.method === 'POST') {
    const snapshot = await body(request);
    return json(response, 200, await importWorkspace(await requireRole(request, 'customer'), snapshot));
  }
  if (path === '/api/properties') {
    if (request.method === 'GET') {
      const result = await db.transaction(async () => {
        await lockCustomerWorkspace(session);
        const data = await readWorkspace(session.workspace_id);
        const agreementLeaseIds = (await listAgreementIds.all(session.workspace_id)).map(row => row.lease_id);
        return { ...data, agreementLeaseIds };
      });
      return json(response, 200, result);
    }
    if (request.method === 'POST') {
      const input = await body(request);
      return json(response, 200, await writeCommand(await requireRole(request, 'customer'), input));
    }
  }
  throw failure(404, 'This API route does not exist.');
}

async function adminApi(request, response, path) {
  const admin = await requireRole(request, 'super_admin');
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
    return json(response, 200, await adminStore.customers(status, search));
  }
  if (path === '/api/super-admin/activity' && request.method === 'GET') {
    return json(response, 200, await adminStore.activity());
  }
  const customerPath = path.match(/^\/api\/super-admin\/customers\/([a-f0-9-]{36})(\/avatar)?$/);
  if (customerPath && request.method === 'GET') {
    const [, id, avatarPath] = customerPath;
    if (avatarPath) return sendImage(response, await readAvatar.get(id));
    const customer = await adminStore.customer(id);
    if (!customer) throw failure(404, 'Customer account not found.');
    return json(response, 200, { ...customer, hasAvatar: Boolean(await hasAvatar.get(id)) });
  }
  const target = path.match(/^\/api\/super-admin\/customers\/([a-f0-9-]{36})\/status$/);
  if (target && request.method === 'POST') {
    const { status, expectedStatus } = await body(request);
    if (!['active', 'suspended'].includes(status) || !['active', 'suspended'].includes(expectedStatus)
        || status === expectedStatus) throw failure(400, 'Select a valid status change.');
    const fresh = await requireRole(request, 'super_admin');
    return json(response, 200, await adminStore.setStatus(fresh.workspace_id, target[1], status, expectedStatus));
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
    const session = await currentSession(request, 'super_admin');
    const customer = !session && await currentSession(request, 'customer');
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
    const session = await currentSession(request, adminSignIn ? 'super_admin' : 'customer');
    if (path !== '/' && path !== '/app') return redirect(response, '/');
    if (path === '/' && session) return redirect(response, adminSignIn ? '/super-admin' : '/app');
    if (path === '/app' && !session) return denied(request, response, Boolean(await currentSession(request, 'super_admin')));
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
  await db.transaction(async () => {
    if (db.postgres) await db.exec('SELECT pg_advisory_xact_lock(185319219, 2)');
    if (await db.prepare("SELECT 1 FROM workspaces WHERE role = 'super_admin'").get()) {
      throw new Error('A Super Admin already exists.');
    }
    const result = await insertWorkspace.run(randomUUID(), email, salt, hash, 'Super Admin', null,
      new Date().toISOString(), 'super_admin');
    if (!result.changes) throw new Error('Use a dedicated email that is not registered as a customer.');
  });
  console.log('Super Admin created. Sign in through the HomeLedger sign-in page.');
}

async function resetSuperAdminPassword() {
  const { email, password } = credentials({
    email: process.env.HOMELEDGER_ADMIN_EMAIL, password: process.env.HOMELEDGER_ADMIN_PASSWORD,
  });
  const salt = randomBytes(16).toString('hex');
  const hash = (await hashPassword(password, salt, 64)).toString('hex');
  await db.transaction(async () => {
    const admin = await db.prepare("SELECT id FROM workspaces WHERE email = ? AND role = 'super_admin'").get(email);
    if (!admin) throw new Error('Super Admin account not found.');
    await db.prepare('UPDATE workspaces SET password_salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, admin.id);
    await db.prepare('DELETE FROM sessions WHERE workspace_id = ?').run(admin.id);

  });
  console.log('Super Admin password updated.');
}

async function importSqlite() {
  if (!db.postgres) throw new Error('Set DATABASE_URL to the destination PostgreSQL database.');
  const filename = process.argv[3];
  if (!filename) throw new Error('Usage: node server.cjs import-sqlite <path-to-sqlite-file>');
  const { DatabaseSync } = require('node:sqlite');
  const source = new DatabaseSync(resolve(filename), { readOnly: true });
  const tables = ['workspaces', 'sessions', 'platform_activity', 'property_requests',
    ...Object.keys(recordTables), 'customer_avatars', 'lease_agreements'];
  try {
    source.exec('BEGIN');
    if (!source.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'workspaces'").get()) {
      throw new Error('The SQLite file does not contain a HomeLedger workspace table.');
    }
    await db.transaction(async () => {
      await db.exec('LOCK TABLE ' + tables.join(', ') + ' IN SHARE ROW EXCLUSIVE MODE');
      for (const table of tables) {
        if (await db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()) {
          throw new Error('The destination already has HomeLedger data. Import into an empty database.');
        }
        // SQLite table_info omits generated columns. PostgreSQL recomputes them.
        const columns = source.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name);
        if (!columns.length) continue;
        const columnList = columns.map(column => '"' + column.replace(/"/g, '""') + '"').join(', ');
        const placeholders = columns.map(() => '?').join(', ');
        const statement = db.prepare(`INSERT INTO ${table} (${columnList}) VALUES (${placeholders})`);
        for (const row of source.prepare(`SELECT ${columnList} FROM ${table} ORDER BY rowid`).iterate()) {
          await statement.run(...columns.map(column => {
            const value = row[column];
            return value instanceof Uint8Array ? Buffer.from(value) : value;
          }));
        }
      }
      await db.exec(`SELECT setval(pg_get_serial_sequence('platform_activity', 'id'),
        COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM platform_activity`);
    });
    console.log('HomeLedger data imported from SQLite.');
  } finally {
    source.close();
  }
}

let initialization;
function ready() {
  initialization ??= initializeDatabase().catch(error => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}

async function handler(request, response) {
  try {
    await ready();
    await serve(request, response);
  } catch (error) {
    if (!error.status) console.error(error);
    if (response.headersSent) return response.destroy();
    json(response, error.status || 500, { error: error.status ? error.message : 'The server could not complete the request.' });
  }
}

module.exports = handler;

if (require.main === module) {
  const host = process.env.HOMELEDGER_HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 8000);
  const command = process.argv[2];
  const commands = {
    'setup-super-admin': setupSuperAdmin,
    'reset-super-admin-password': resetSuperAdminPassword,
    'import-sqlite': importSqlite,
  };
  if (Object.hasOwn(commands, command)) {
    ready().then(commands[command]).catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    }).finally(() => db.close());
  } else {
    ready().then(() => createServer(handler).listen(port, host, function () {
      console.log(`HomeLedger listening at http://${host}:${this.address().port}/`);
    })).catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
