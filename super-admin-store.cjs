'use strict';

function createAdminStore(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const columns = new Set(db.prepare('PRAGMA table_info(workspaces)').all().map(column => column.name));
    const additions = {
      display_name: 'TEXT',
      workspace_name: 'TEXT',
      joined_at: 'TEXT',
      last_sign_in_at: 'TEXT',
      status: "TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended'))",
      role: "TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'super_admin'))",
    };
    for (const [column, definition] of Object.entries(additions)) {
      if (!columns.has(column)) db.exec(`ALTER TABLE workspaces ADD COLUMN ${column} ${definition}`);
    }
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS one_super_admin ON workspaces(role) WHERE role = 'super_admin';
      CREATE TABLE IF NOT EXISTS platform_activity (
        id INTEGER PRIMARY KEY,
        admin_id TEXT NOT NULL REFERENCES workspaces(id),
        admin_email TEXT NOT NULL,
        customer_id TEXT NOT NULL REFERENCES workspaces(id),
        customer_email TEXT NOT NULL,
        previous_status TEXT NOT NULL CHECK (previous_status IN ('active', 'suspended')),
        new_status TEXT NOT NULL CHECK (new_status IN ('active', 'suspended') AND previous_status <> new_status),
        occurred_at TEXT NOT NULL
      ) STRICT;
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  db.function('customer_search_text', { deterministic: true }, value => (value ?? '').normalize().toLowerCase());
  const customers = db.prepare(`
    SELECT id, display_name AS name, email, workspace_name AS workspace, joined_at AS joinedAt, last_sign_in_at AS lastSignInAt, status
    FROM workspaces WHERE role = 'customer' AND (? = '' OR status = ?) AND
      (instr(customer_search_text(display_name), ?) > 0 OR instr(customer_search_text(email), ?) > 0 OR ? = '')
    ORDER BY email, id
  `);
  const activity = db.prepare(`
    SELECT admin_email AS admin, customer_email AS customer, previous_status AS previousStatus,
      new_status AS newStatus, occurred_at AS timestamp
    FROM platform_activity ORDER BY id DESC
  `);
  const customerDetails = db.prepare(`
    SELECT id, display_name AS name, email, workspace_name AS workspace, joined_at AS joinedAt,
      last_sign_in_at AS lastSignInAt, status
    FROM workspaces WHERE id = ? AND role = 'customer'
  `);
  const customerActivity = db.prepare(`
    SELECT admin_email AS admin, previous_status AS previousStatus, new_status AS newStatus, occurred_at AS timestamp
    FROM platform_activity WHERE customer_id = ? ORDER BY id DESC
  `);
  const getAccount = db.prepare('SELECT id, email, status, role FROM workspaces WHERE id = ?');
  const changeStatus = db.prepare('UPDATE workspaces SET status = ? WHERE id = ? AND role = ?');
  const revokeSessions = db.prepare('DELETE FROM sessions WHERE workspace_id = ?');
  const recordActivity = db.prepare(`
    INSERT INTO platform_activity (admin_id, admin_email, customer_id, customer_email, previous_status, new_status, occurred_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  function setStatus(adminId, customerId, status, expectedStatus) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const admin = getAccount.get(adminId);
      const customer = getAccount.get(customerId);
      if (admin?.role !== 'super_admin' || admin.status !== 'active') {
        throw Object.assign(new Error('Super Admin access required.'), { status: 403 });
      }
      if (customer?.role !== 'customer') {
        throw Object.assign(new Error('Customer account not found.'), { status: 404 });
      }
      if (customer.status !== expectedStatus || customer.status === status) {
        throw Object.assign(new Error('The customer status has changed. Refresh the list and try again.'), { status: 409 });
      }
      changeStatus.run(status, customerId, 'customer');
      if (status === 'suspended') revokeSessions.run(customerId);
      recordActivity.run(admin.id, admin.email, customer.id, customer.email, customer.status, status, new Date().toISOString());
      db.exec('COMMIT');
      return { id: customerId, status };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    customers: (status, query) => customers.all(status, status, query, query, query),
    customer: id => {
      const account = customerDetails.get(id);
      return account ? { ...account, activity: customerActivity.all(id) } : undefined;
    },
    activity: () => activity.all(),
    setStatus,
  };
}

module.exports = createAdminStore;
