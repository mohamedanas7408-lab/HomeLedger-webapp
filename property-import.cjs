'use strict';

const model = require('./dist/property-data.js');

function rebuildPropertyData(snapshot, workspaceId) {
  const data = model.create();
  const legacy = new Map();
  const migrated = new Map();
  const paymentBill = new Map();

  for (const collection of Object.keys(data)) {
    if (!Array.isArray(snapshot[collection])) throw new Error('The browser backup is incomplete.');
    for (const row of snapshot[collection]) {
      if (!row || typeof row.id !== 'string' || legacy.has(row.id)) throw new Error('The browser backup contains invalid records.');
      legacy.set(row.id, { collection, row });
    }
  }
  function find(id, collection) {
    const entry = legacy.get(id);
    if (entry?.collection !== collection) throw new Error('The browser backup contains an invalid link.');
    return entry.row;
  }
  function linked(id) {
    const next = migrated.get(id);
    if (!next) throw new Error('The browser backup contains an invalid link.');
    return next;
  }
  function money(value) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error('The browser backup contains an invalid amount.');
    return (value / 100).toFixed(2);
  }
  for (const allocation of snapshot.payment_allocations) {
    const payment = find(allocation.payment_id, 'payments');
    if (paymentBill.has(payment.id) || allocation.amount_paise !== payment.amount_paise) {
      throw new Error('The payment allocation in the browser backup cannot be imported.');
    }
    paymentBill.set(payment.id, allocation.bill_id);
  }

  for (const event of snapshot.audit_events) {
    if (typeof event.timestamp !== 'string' || !Number.isFinite(Date.parse(event.timestamp))) {
      throw new Error('The browser backup contains an invalid date.');
    }
    const id = event.entity_id;
    let values;
    switch (event.action) {
      case 'property': {
        const row = find(id, 'properties');
        values = { name: row.name, type: row.type, address: row.address };
        break;
      }
      case 'unit': {
        const unit = find(id, 'units');
        const floor = find(unit.floor_id, 'floors');
        const block = find(floor.block_id, 'blocks');
        values = { code: unit.code, floor: floor.level, block: block.code, property: linked(block.property_id) };
        break;
      }
      case 'lease': {
        const lease = find(id, 'leases');
        values = {
          unit: linked(lease.unit_id), tenant: find(lease.tenant_id, 'parties').name,
          start: lease.start_date, end: lease.end_date, due: String(lease.due_day),
          rent: money(lease.rent_paise), deposit: money(lease.deposit_paise),
        };
        break;
      }
      case 'lease-status':
        values = { lease: linked(id), status: event.status };
        break;
      case 'bill': {
        const bill = find(id, 'bills');
        const lease = find(bill.lease_id, 'leases');
        if (bill.total_paise !== lease.rent_paise) throw new Error('The rent amount in the browser backup cannot be imported.');
        values = { lease: linked(bill.lease_id), period: bill.period };
        break;
      }
      case 'payment': {
        const payment = find(id, 'payments');
        values = { bill: linked(paymentBill.get(id)), amount: money(payment.amount_paise),
          date: payment.date, reference: payment.reference };
        break;
      }
      case 'deposit': {
        const row = find(id, 'deposits');
        values = { lease: linked(row.lease_id), amount: money(row.amount_paise), date: row.date, event: row.event_type };
        break;
      }
      default:
        throw new Error('The browser backup contains an unsupported action.');
    }
    if (event.action !== 'lease-status' && migrated.has(id)) throw new Error('The browser backup contains a duplicate action.');
    const record = model.apply(data, event.action, values, workspaceId, new Date(event.timestamp).toISOString());
    migrated.set(id, record.id);
  }
  for (const collection of Object.keys(data)) {
    if (data[collection].length !== snapshot[collection].length) throw new Error('The browser backup does not reconcile.');
  }
  for (const collection of ['bills', 'leases']) {
    const records = new Map(data[collection].map(row => [row.id, row]));
    for (const old of snapshot[collection]) {
      const record = records.get(linked(old.id));
      if (record.status !== old.status || record.due_date !== old.due_date) {
        throw new Error('The browser backup does not reconcile.');
      }
    }
  }
  return data;
}

module.exports = rebuildPropertyData;
