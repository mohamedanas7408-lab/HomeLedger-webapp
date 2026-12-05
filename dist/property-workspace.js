'use strict';

const propertyWorkspace = (() => {
  const panel = document.getElementById('property-workspace');
  const workspace = document.getElementById('property-management');
  const storageKey = 'homeledger-property-v2:' + ledgerAccount?.id;
  let propertyId = '';
  let editor;
  let renderVersion = 0;

  async function request(path, payload) {
    const options = { headers: { 'X-HomeLedger-Account': encodeURIComponent(ledgerAccount.email) } };
    if (payload !== undefined) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(payload);
    }
    const response = await fetch('/api/' + path, options);
    const data = await response.json().catch(() => null);
    if (response.status === 401 || response.status === 403) verifyLedgerSession();
    if (!response.ok || !data) {
      throw Object.assign(new Error(data?.error ?? 'Open HomeLedger using the property server.'), { status: response.status });
    }
    return data;
  }

  function element(tag, content, className) {
    const node = document.createElement(tag);
    if (content !== undefined) node.textContent = content;
    if (className) node.className = className;
    return node;
  }

  function button(label, click) {
    const node = element('button', t(label), 'button secondary');
    node.type = 'button';
    node.addEventListener('click', click);
    return node;
  }

  function field(label, input) {
    const wrapper = element('label', t(label));
    wrapper.append(input);
    return wrapper;
  }

  function input(type = 'text', value = '') {
    const node = element('input');
    node.type = type;
    node.value = value;
    node.maxLength = 120;
    node.required = true;
    return node;
  }

  function amount(value = '') {
    const node = input('text', value);
    node.inputMode = 'decimal';
    node.pattern = '[0-9]{1,10}([.][0-9]{1,2})?';
    return node;
  }

  function select(options) {
    const node = element('select');
    node.append(...options.map(([id, label]) => new Option(label, id)));
    node.required = true;
    return node;
  }

  function choices(values) {
    return select(values.map(value => [value, t(value)]));
  }

  function today() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
  }

  function open(title, action, fields, fixed = {}) {
    const form = element('form');
    const grid = element('div', undefined, 'form-grid');
    const message = element('p', '', 'error');
    message.setAttribute('role', 'alert');
    message.hidden = true;
    for (const [key, label, node] of fields) {
      node.name = key;
      grid.append(field(label, node));
    }
    editor = element('dialog');
    const heading = element('h2', t(title));
    heading.id = 'property-editor-title';
    editor.setAttribute('aria-labelledby', heading.id);
    const actions = element('div', undefined, 'dialog-actions');
    const cancel = button('Cancel', () => editor.close());
    const submit = element('button', t('Save'), 'button primary');
    submit.type = 'submit';
    actions.append(cancel, submit);
    form.append(element('div', undefined, 'dialog-head'), grid, message, actions);
    form.firstElementChild.append(heading);
    editor.append(form);
    document.body.append(editor);
    editor.addEventListener('close', event => {
      event.currentTarget.remove();
      if (editor === event.currentTarget) editor = undefined;
    });
    let previousPayload;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      submit.disabled = true;
      cancel.disabled = true;
      message.hidden = true;
      const dialog = editor;
      const values = { ...Object.fromEntries(new FormData(form)), ...fixed };
      try {
        if (action === 'agreement') {
          const image = await readAccountImage(values.image);
          await request('properties/leases/' + fixed.lease + '/agreement', { image });
        } else {
          if (!previousPayload || JSON.stringify(previousPayload.values) !== JSON.stringify(values)) {
            previousPayload = { action, values, requestId: crypto.randomUUID() };
          }
          const record = await request('properties', previousPayload);
          if (action === 'property') propertyId = record.id;
        }
      } catch (error) {
        message.textContent = t(error.message);
        message.hidden = false;
        return;
      } finally {
        submit.disabled = false;
        cancel.disabled = false;
      }
      dialog.close();
      if (!workspace.hidden) render();
    });
    editor.showModal();
  }

  function table(title, headers, rows, action) {
    const section = element('details', undefined, 'property-section');
    section.name = 'property-records';
    section.dataset.section = title;
    section.append(element('summary', t(title)));
    const content = element('div', undefined, 'property-section-content');
    section.append(content);
    if (action) content.append(action);
    if (!rows.length) {
      content.append(element('p', t('No records yet.'), 'property-muted'));
      return section;
    }
    const wrapper = element('div', undefined, 'table-wrap');
    const table = element('table');
    table.setAttribute('aria-label', t(title));
    const head = table.createTHead().insertRow();
    for (const header of headers) {
      const cell = element('th', t(header));
      cell.scope = 'col';
      head.append(cell);
    }
    const body = table.createTBody();
    for (const values of rows) {
      const row = body.insertRow();
      for (const value of values) {
        const cell = row.insertCell();
        if (value instanceof Node) cell.append(value);
        else cell.textContent = value;
      }
    }
    wrapper.append(table);
    content.append(wrapper);
    return section;
  }

  async function render() {
    if (!ledgerAccount) return;
    const version = ++renderVersion;
    let data;
    try {
      data = await request('properties');
    } catch (error) {
      if (version !== renderVersion) return;
      panel.replaceChildren(element('p', t(error.message), 'error'));
      return;
    }
    if (version !== renderVersion || workspace.hidden) return;
    const property = data.properties.find(row => row.id === propertyId) ?? data.properties[0];
    const previousSection = panel.dataset.propertyId === property?.id
      ? panel.querySelector('.property-section[open]')?.dataset.section ?? ''
      : undefined;
    const toolbar = element('div', undefined, 'property-tools');
    const address = input();
    address.required = false;
    toolbar.append(button('Add property', () => open('Add property', 'property', [
      ['name', 'Property name', input()],
      ['type', 'Property type', choices(['standalone', 'apartment', 'commercial'])],
      ['address', 'Address', address],
    ])));
    panel.replaceChildren(toolbar);
    if (!property) {
      delete panel.dataset.propertyId;
      if (localStorage.getItem(storageKey)) {
        const migrate = button('Import browser property records', async () => {
          migrate.disabled = true;
          try {
            await request('property-import', JSON.parse(localStorage.getItem(storageKey)));
            render();
          } catch (error) {
            notify(t(error.message));
            migrate.disabled = false;
          }
        });
        toolbar.append(migrate);
      }
      panel.append(element('p', t('Add a property to set up units and leases.'), 'property-muted'));
      return;
    }
    propertyId = property.id;
    panel.dataset.propertyId = propertyId;
    const picker = select(data.properties.map(row => [row.id, row.name]));
    picker.value = propertyId;
    picker.addEventListener('change', () => {
      propertyId = picker.value;
      render();
    });
    toolbar.prepend(field('Property', picker));
    const units = propertyData.propertyUnits(data, propertyId);
    const propertyUnitIds = new Set(units.map(unit => unit.id));
    const leases = data.leases.filter(lease => propertyUnitIds.has(lease.unit_id));
    const agreements = new Set(data.agreementLeaseIds);
    const bills = data.bills.filter(bill => propertyUnitIds.has(bill.unit_id));
    const outstanding = bills.reduce((sum, bill) => sum + propertyData.billOutstanding(data, bill), 0);
    const billed = bills.reduce((sum, bill) => sum + bill.total_paise, 0);
    const liability = leases.reduce((sum, lease) => sum + propertyData.depositBalance(data, lease.id), 0);
    const blockDefault = property.type === 'standalone' ? 'Main' : '';
    const floorDefault = property.type === 'standalone' ? 'Ground' : '';
    const addUnit = button('Add unit', () => open('Add unit', 'unit', [
      ['block', 'Block', input('text', blockDefault)], ['floor', 'Floor', input('text', floorDefault)],
      ['code', 'Unit code', input()],
    ], { property: property.id }));
    function unitName(unit) {
      const floor = data.floors.find(row => row.id === unit.floor_id);
      const block = data.blocks.find(row => row.id === floor.block_id);
      return [block.code, floor.level, unit.code].join(' / ');
    }
    const tenantName = lease => data.parties.find(party => party.id === lease.tenant_id).name;
    const leaseName = lease => unitName(units.find(unit => unit.id === lease.unit_id)) + ' · ' + tenantName(lease);
    let addLease;
    if (units.length) {
      const due = input('number', '1');
      due.min = 1;
      due.max = 31;
      addLease = button('Add lease', () => open('Add lease', 'lease', [
        ['unit', 'Unit', select(units.map(unit => [unit.id, unitName(unit)]))],
        ['tenant', 'Tenant name', input()], ['start', 'Start date', input('date')], ['end', 'End date', input('date')],
        ['rent', 'Monthly rent (₹)', amount()], ['deposit', 'Agreed deposit (₹)', amount('0')],
        ['due', 'Due day', due],
      ]));
    }
    if (property.address) panel.append(element('p', property.address, 'property-muted'));
    const totals = element('dl', undefined, 'property-totals');
    for (const [label, value] of [
      ['Rent billed', billed], ['Rent collected', billed - outstanding],
      ['Rent outstanding', outstanding], ['Deposits held', liability],
    ]) {
      const group = element('div');
      group.append(element('dt', t(label)), element('dd', format(value)));
      totals.append(group);
    }
    panel.append(totals);
    const current = today();
    panel.append(table('Units', ['Unit', 'Occupancy'], units.map(unit => [
      unitName(unit), t(leases.some(lease => lease.unit_id === unit.id && propertyData.occupancyStates.has(lease.status)
        && lease.start_date <= current && current <= lease.end_date) ? 'Occupied' : 'Vacant'),
    ]), addUnit));
    panel.append(table('Leases', ['Unit and tenant', 'Lease dates', 'Rent', 'Deposit held', 'Status', 'Actions'], leases.map(lease => {
      const actions = element('div', undefined, 'property-tools');
      const hasAgreement = agreements.has(lease.id);
      if (hasAgreement) {
        const view = element('a', t('View agreement'), 'button secondary');
        view.href = '/api/properties/leases/' + lease.id + '/agreement';
        view.target = '_blank';
        view.rel = 'noopener';
        actions.append(view);
      }
      const attach = hasAgreement ? 'Replace agreement image' : 'Add agreement image';
      actions.append(button(attach, () => {
        const image = input('file');
        image.accept = 'image/jpeg,image/png,image/webp';
        open(attach, 'agreement', [['image', 'Agreement image (JPG, PNG or WebP, up to 5 MB)', image]], { lease: lease.id });
      }));
      const next = propertyData.leaseTransitions[lease.status];
      if (next?.length) actions.append(button('Change status', () => open('Change status', 'lease-status',
        [['status', 'Status', choices(next)]], { lease: lease.id })));
      if (propertyData.occupancyStates.has(lease.status)) {
        const period = input('month', current.slice(0, 7));
        period.min = lease.start_date.slice(0, 7);
        period.max = lease.end_date.slice(0, 7);
        if (period.value < period.min) period.value = period.min;
        if (period.value > period.max) period.value = period.max;
        actions.append(button('Issue rent bill', () => open('Issue rent bill', 'bill', [
          ['period', 'Billing month', period],
        ], { lease: lease.id })));
        actions.append(button('Record deposit event', () => open('Record deposit event', 'deposit', [
          ['event', 'Deposit event', choices(['receipt', 'refund'])], ['amount', 'Amount (₹)', amount()],
          ['date', 'Date', input('date', today())],
        ], { lease: lease.id })));
      }
      return [leaseName(lease), lease.start_date + ' – ' + lease.end_date, format(lease.rent_paise),
        format(propertyData.depositBalance(data, lease.id)), t(lease.status), actions];
    }), addLease));
    panel.append(table('Rent bills', ['Unit and tenant', 'Billing month', 'Due date', 'Billed', 'Outstanding', 'Status', 'Actions'],
      [...bills].reverse().map(bill => {
        const balance = propertyData.billOutstanding(data, bill);
        return [
          leaseName(leases.find(lease => lease.id === bill.lease_id)), bill.period, bill.due_date,
          format(bill.total_paise), format(balance),
          balance && bill.due_date < current ? t(bill.status) + ' · ' + t('Overdue') : t(bill.status),
          balance ? button('Record payment', () => open('Record payment', 'payment', [
            ['amount', 'Amount (₹)', amount((balance / 100).toFixed(2))], ['date', 'Date', input('date', today())],
            ['reference', 'Payment reference', input()],
          ], { bill: bill.id })) : '—',
        ];
      })));
    const billById = new Map(bills.map(bill => [bill.id, bill]));
    const paymentById = new Map(data.payments.map(payment => [payment.id, payment]));
    panel.append(table('Rent payments', ['Unit and tenant', 'Billing month', 'Date', 'Payment reference', 'Amount (₹)'],
      data.payment_allocations.filter(row => billById.has(row.bill_id)).reverse().map(row => {
        const bill = billById.get(row.bill_id);
        const payment = paymentById.get(row.payment_id);
        return [leaseName(leases.find(lease => lease.id === bill.lease_id)), bill.period, payment.date,
          payment.reference, format(row.amount_paise)];
      })));
    const leaseById = new Map(leases.map(lease => [lease.id, lease]));
    panel.append(table('Deposit history', ['Unit and tenant', 'Date', 'Deposit event', 'Amount (₹)'],
      data.deposits.filter(row => leaseById.has(row.lease_id)).reverse().map(row => [
        leaseName(leaseById.get(row.lease_id)), row.date, t(row.event_type), format(row.amount_paise),
      ])));
    const openSection = previousSection ?? (bills.length ? 'Rent bills' : units.length ? 'Leases' : 'Units');
    if (!document.getElementById('property-maintenance').open) {
      for (const section of panel.querySelectorAll('.property-section')) {
        if (section.dataset.section === openSection) section.open = true;
      }
    }
  }

  return { render };
})();
