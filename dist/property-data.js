'use strict';

const propertyData = (() => {
  const leaseTransitions = {
    DRAFT: ['ACTIVE', 'CANCELLED'],
    ACTIVE: ['NOTICE'],
    NOTICE: ['MOVE_OUT_PENDING'],
    MOVE_OUT_PENDING: ['SETTLEMENT_PENDING'],
    SETTLEMENT_PENDING: ['CLOSED'],
  };
  const occupancyStates = new Set(['ACTIVE', 'NOTICE', 'MOVE_OUT_PENDING', 'SETTLEMENT_PENDING']);

  function create() {
    return {
      properties: [], blocks: [], floors: [], units: [], parties: [], leases: [],
      bills: [], payments: [], payment_allocations: [], deposits: [], audit_events: [],
    };
  }

  function requireValue(condition, message) {
    if (!condition) throw new Error(message);
  }

  function name(value) {
    const result = String(value ?? '').trim();
    requireValue(result.length > 0 && result.length <= 120, 'Enter a name or code of up to 120 characters.');
    return result;
  }

  function date(value) {
    requireValue(/^\d{4}-\d{2}-\d{2}$/.test(value), 'Enter a valid date.');
    const parsed = new Date(value + 'T00:00:00Z');
    requireValue(Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value && value >= '1900-01-01',
      'Enter a valid date.');
    return value;
  }

  function paise(value, allowZero = false) {
    requireValue(/^\d{1,10}(?:\.\d{1,2})?$/.test(value), 'Enter an amount with up to two decimal places.');
    const [whole, fraction = ''] = value.split('.');
    const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    requireValue(allowZero || result > 0, 'Enter a positive amount.');
    return result;
  }

  function byId(rows, id) {
    const row = rows.find(item => item.id === id);
    requireValue(row, 'Select an existing record.');
    return row;
  }

  function propertyUnits(data, propertyId) {
    const blocks = new Set(data.blocks.filter(block => block.property_id === propertyId).map(block => block.id));
    const floors = new Set(data.floors.filter(floor => blocks.has(floor.block_id)).map(floor => floor.id));
    return data.units.filter(unit => floors.has(unit.floor_id));
  }

  function billOutstanding(data, bill) {
    return bill.total_paise - data.payment_allocations
      .filter(allocation => allocation.bill_id === bill.id)
      .reduce((total, allocation) => total + allocation.amount_paise, 0);
  }

  function depositBalance(data, leaseId) {
    return data.deposits.filter(row => row.lease_id === leaseId)
      .reduce((total, row) => total + (row.event_type === 'receipt' ? row.amount_paise : -row.amount_paise), 0);
  }

  function apply(data, action, values, workspaceId, now = new Date().toISOString()) {
    function insert(table, fields) {
      const row = {
        id: crypto.randomUUID(), workspace_id: workspaceId, created_at: now, updated_at: now,
        created_by: workspaceId, ...fields,
      };
      data[table].push(row);
      return row;
    }

    let record;
    switch (action) {
      case 'property':
        requireValue(['standalone', 'apartment', 'commercial'].includes(values.type), 'Select a property type.');
        record = insert('properties', { name: name(values.name), type: values.type, address: String(values.address ?? '').trim() });
        break;
      case 'unit': {
        byId(data.properties, values.property);
        const code = name(values.code);
        const blockCode = name(values.block);
        const floorLevel = name(values.floor);
        requireValue(!propertyUnits(data, values.property).some(unit => unit.code.toLowerCase() === code.toLowerCase()),
          'This unit code already exists in the property.');
        const block = data.blocks.find(row => row.property_id === values.property && row.code.toLowerCase() === blockCode.toLowerCase())
          ?? insert('blocks', { property_id: values.property, code: blockCode });
        const floor = data.floors.find(row => row.block_id === block.id && row.level.toLowerCase() === floorLevel.toLowerCase())
          ?? insert('floors', { block_id: block.id, level: floorLevel });
        record = insert('units', { floor_id: floor.id, code });
        break;
      }
      case 'lease': {
        byId(data.units, values.unit);
        const start = date(values.start);
        const end = date(values.end);
        const dueDay = Number(values.due);
        requireValue(end >= start, 'The end date must be on or after the start date.');
        requireValue(Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31, 'Enter a due day from 1 to 31.');
        const rent = paise(values.rent);
        const deposit = paise(values.deposit, true);
        const tenant = insert('parties', { name: name(values.tenant), party_type: 'tenant' });
        record = insert('leases', {
          unit_id: values.unit, tenant_id: tenant.id, start_date: start, end_date: end,
          rent_paise: rent, deposit_paise: deposit, due_day: dueDay, status: 'DRAFT',
        });
        break;
      }
      case 'lease-status': {
        record = byId(data.leases, values.lease);
        requireValue(leaseTransitions[record.status]?.includes(values.status), 'This lease transition is unavailable.');
        if (values.status === 'ACTIVE') {
          requireValue(!data.leases.some(other => other.unit_id === record.unit_id && occupancyStates.has(other.status)
            && other.start_date <= record.end_date && record.start_date <= other.end_date),
          'An active lease already covers these dates.');
        }
        if (values.status === 'CLOSED') {
          requireValue(depositBalance(data, record.id) === 0, 'Refund the remaining deposit before closing.');
        }
        record.status = values.status;
        record.updated_at = now;
        break;
      }
      case 'bill': {
        const lease = byId(data.leases, values.lease);
        requireValue(occupancyStates.has(lease.status), 'Rent bills require an active lease workflow.');
        requireValue(/^\d{4}-(0[1-9]|1[0-2])$/.test(values.period)
          && values.period >= lease.start_date.slice(0, 7) && values.period <= lease.end_date.slice(0, 7),
        'Choose a month within the lease dates.');
        requireValue(!data.bills.some(bill => bill.lease_id === lease.id && bill.period === values.period),
          'A rent bill already exists for this lease and month.');
        const [year, month] = values.period.split('-').map(Number);
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const dueDate = values.period + '-' + String(Math.min(lease.due_day, lastDay)).padStart(2, '0');
        record = insert('bills', {
          lease_id: lease.id, unit_id: lease.unit_id, payer_id: lease.tenant_id, bill_type: 'rent',
          period: values.period, due_date: dueDate < lease.start_date ? lease.start_date : dueDate,
          total_paise: lease.rent_paise, status: 'ISSUED',
        });
        break;
      }
      case 'payment': {
        const bill = byId(data.bills, values.bill);
        const amount = paise(values.amount);
        const reference = name(values.reference);
        requireValue(!data.payments.some(row => row.payer_id === bill.payer_id && row.reference === reference),
          'A payment with this reference already exists for the payer.');
        requireValue(amount <= billOutstanding(data, bill), 'Payment exceeds the outstanding amount.');
        record = insert('payments', { payer_id: bill.payer_id, amount_paise: amount, date: date(values.date), reference });
        insert('payment_allocations', { payment_id: record.id, bill_id: bill.id, amount_paise: amount });
        bill.status = billOutstanding(data, bill) === 0 ? 'PAID' : 'PART_PAID';
        bill.updated_at = now;
        break;
      }
      case 'deposit': {
        const lease = byId(data.leases, values.lease);
        const amount = paise(values.amount);
        const balance = depositBalance(data, lease.id);
        requireValue(occupancyStates.has(lease.status), 'Deposit events require an active lease workflow.');
        requireValue(['receipt', 'refund'].includes(values.event), 'Select a deposit event.');
        if (values.event === 'refund') requireValue(amount <= balance, 'Refund exceeds the deposit balance.');
        else requireValue(amount + balance <= lease.deposit_paise, 'Receipt exceeds the agreed deposit.');
        record = insert('deposits', { lease_id: lease.id, amount_paise: amount, event_type: values.event, date: date(values.date) });
        break;
      }
      default:
        throw new Error('This action is unavailable.');
    }
    insert('audit_events', { entity_id: record.id, action, status: record.status, timestamp: now });
    return record;
  }

  return { create, apply, propertyUnits, leaseTransitions, occupancyStates, billOutstanding, depositBalance };
})();

if (typeof module !== 'undefined') module.exports = propertyData;
