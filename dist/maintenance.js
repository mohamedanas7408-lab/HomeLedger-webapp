'use strict';

const maintenanceHouses = [
  { id: 'house-1', name: 'House 1' },
  { id: 'house-2', name: 'House 2' },
  { id: 'house-3', name: 'House 3' },
];
const maintenanceCategories = {
  plumbing: 'Plumbing & Water Supply',
  electrical: 'Electrical',
  painting: 'Painting',
  other: 'Other',
};
const maintenanceStatuses = { open: 'Open', 'in-progress': 'In Progress', resolved: 'Resolved' };
const maintenanceKey = 'homeledger-maintenance-v1' + ledgerStorageSuffix;
const maintenanceHouseKey = 'homeledger-maintenance-house-v1' + ledgerStorageSuffix;
const maintenancePhotoStore = 'maintenance-photos';
let maintenanceHouse;
let editingMaintenance;
let savingMaintenance = false;
let downloadingMaintenance = false;
let maintenancePhotoUrl;

function propertyAccounts(accounts) {
  const names = new Set(accounts.map(account => account.name.trim().toLowerCase()));
  return [...maintenanceHouses.filter(house => !names.has(house.name.toLowerCase())), ...accounts];
}

function maintenancePropertyId(id, properties) {
  const legacyHouse = maintenanceHouses.find(house => house.id === id);
  if (!legacyHouse) return id;
  return properties.find(property => property.name.trim().toLowerCase() === legacyHouse.name.toLowerCase())?.id ?? id;
}

function readMaintenanceReports() {
  const reports = JSON.parse(localStorage.getItem(maintenanceKey) ?? '[]');
  if (!Array.isArray(reports)) throw new Error('Invalid maintenance reports');
  return reports;
}

function selectedMaintenanceHouse(properties) {
  const saved = maintenanceHouse ?? readPreference(maintenanceHouseKey) ?? subcategory?.id;
  const id = maintenancePropertyId(saved, properties);
  return properties.find(property => property.id === id) ?? properties[0];
}

function maintenanceReportsFor(property, properties) {
  return readMaintenanceReports().filter(report => maintenancePropertyId(report.property, properties) === property.id)
    .sort((a, b) => b.reportedDate.localeCompare(a.reportedDate) || b.created - a.created);
}

function renderMaintenance() {
  const properties = savedSubcategories('rental');
  const house = selectedMaintenanceHouse(properties);
  const selector = $('maintenance-house');
  selector.replaceChildren(...properties.map(item => new Option(t(item.name), item.id)));
  selector.value = house?.id ?? '';
  selector.disabled = !house;
  $('new-maintenance-report').disabled = !house;
  const download = $('download-maintenance-reports');
  download.disabled = true;
  const records = $('maintenance-records');
  records.replaceChildren();
  if (!house) {
    records.textContent = t('Add a Property subcategory to create maintenance reports.');
    return;
  }

  let reports;
  try {
    reports = maintenanceReportsFor(house, properties);
  } catch {
    records.textContent = t('Maintenance reports could not be loaded.');
    return;
  }
  if (!reports.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = t('No maintenance reports for this property.');
    records.append(empty);
    return;
  }
  download.disabled = downloadingMaintenance;

  const wrapper = document.createElement('div');
  wrapper.className = 'table-wrap';
  const table = document.createElement('table');
  const heading = table.createTHead().insertRow();
  for (const label of ['Report title', 'Reported date', 'Category', 'Status', 'Actions']) {
    const column = document.createElement('th');
    column.scope = 'col';
    column.textContent = t(label);
    heading.append(column);
  }
  const body = table.createTBody();
  for (const report of reports) {
    const row = body.insertRow();
    row.insertCell().textContent = report.title;
    row.insertCell().textContent = shortDate.format(dateFromISO(report.reportedDate));
    row.insertCell().textContent = t(maintenanceCategories[report.category]);
    const status = document.createElement('span');
    status.className = 'maintenance-status';
    status.dataset.status = report.status;
    status.textContent = t(maintenanceStatuses[report.status]);
    row.insertCell().append(status);
    const actions = row.insertCell();
    actions.className = 'maintenance-actions';
    for (const [label, action] of [
      ['Open report', () => openMaintenanceEditor(report)],
      ['Record paid expense', () => recordMaintenanceExpense(report)],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button secondary';
      button.textContent = t(label);
      button.addEventListener('click', action);
      actions.append(button);
    }
  }
  wrapper.append(table);
  records.append(wrapper);
}

async function* maintenancePdfReports(reports, property) {
  const expenses = rentalExpenses();
  for (const report of reports) {
    const fields = [
      ['Report title', report.title],
      ['Property', t(property.name)],
      ['Reported date', shortDate.format(dateFromISO(report.reportedDate))],
      ['Category', t(maintenanceCategories[report.category])],
      ['Status', t(maintenanceStatuses[report.status])],
      ['Description', report.description],
      ['Next action', report.nextAction],
      ['Repair cost', report.repairCost == null ? t('Pending') : format(report.repairCost)],
    ];
    if (report.expense) {
      const linked = expenses.find(expense => expense.reference === report.expense);
      fields.push(['Linked paid expense', linked?.label ?? t('Linked expense unavailable')]);
    }
    const recorded = expenses.filter(expense => expense.row.maintenanceReportId === report.id && expense.reference !== report.expense);
    if (recorded.length) {
      fields.push(['Paid expenses recorded from this report', recorded.map(expense => expense.label).join('\n')]);
    }
    const photo = report.photo
      ? await receiptStorage('readonly', store => store.get(report.photo), maintenancePhotoStore)
      : undefined;
    yield { fields, photo };
  }
}

async function downloadMaintenanceReports() {
  if (downloadingMaintenance) return;
  const properties = savedSubcategories('rental');
  const property = selectedMaintenanceHouse(properties);
  if (!property) return;
  downloadingMaintenance = true;
  $('download-maintenance-reports').disabled = true;
  try {
    const reports = maintenanceReportsFor(property, properties);
    if (!reports.length) return;
    const pdf = await maintenancePdf(maintenancePdfReports(reports, property));
    const name = property.name.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || property.id;
    const filename = ['maintenance', name, localDate()].join('-');
    downloadBlob(pdf, filename + '.pdf');
  } catch {
    notify('The maintenance report PDF could not be downloaded.');
  } finally {
    downloadingMaintenance = false;
    renderMaintenance();
  }
}

function rentalExpenses() {
  const accounts = [{ id: '', name: 'Default account' }, ...savedSubcategories('rental')];
  return accounts.flatMap(account => {
    try {
      return readLedgerRows(transactionStorageKey('rental', account.id))
        .filter(row => row.type === 'expense' && !row.deletedAt)
        .map(row => ({
          row,
          reference: JSON.stringify([account.id, row.id]),
          label: [t(account.name), shortDate.format(dateFromISO(row.date)), row.note || t(row.category), format(row.amount)].join(' · '),
        }));
    } catch {
      return [];
    }
  }).sort((a, b) => b.row.date.localeCompare(a.row.date) || b.row.created - a.row.created);
}

function maintenanceExpenseOptions(report) {
  const expenses = rentalExpenses();
  const lines = expenses.filter(expense => report && expense.row.maintenanceReportId === report.id);
  const recorded = $('maintenance-recorded-expenses');
  recorded.hidden = !lines.length;
  recorded.textContent = t('Paid expenses recorded from this report') + ' — ' +
    lines.map(expense => expense.label).join(' | ');
  const recordedReferences = new Set(lines.map(expense => expense.reference));
  const options = [new Option(t('No existing expense linked'), '')];
  for (const expense of expenses) {
    if (!recordedReferences.has(expense.reference) || expense.reference === report?.expense) {
      options.push(new Option(expense.label, expense.reference));
    }
  }
  if (report?.expense && !options.some(option => option.value === report.expense)) {
    options.push(new Option(t('Linked expense unavailable'), report.expense));
  }
  const picker = $('maintenance-form').elements.expense;
  picker.replaceChildren(...options);
  picker.value = report?.expense ?? '';
}

function maintenancePhoto(blob) {
  if (maintenancePhotoUrl) URL.revokeObjectURL(maintenancePhotoUrl);
  maintenancePhotoUrl = blob ? URL.createObjectURL(blob) : undefined;
  const image = $('maintenance-photo');
  image.hidden = !blob;
  if (blob) image.src = maintenancePhotoUrl;
  else image.removeAttribute('src');
}

function openMaintenanceEditor(report) {
  const editor = $('maintenance-editor');
  const maintenanceForm = $('maintenance-form');
  const controls = maintenanceForm.elements;
  const properties = savedSubcategories('rental');
  if (!properties.length) return;
  editingMaintenance = report;
  maintenanceForm.reset();
  $('maintenance-error').hidden = true;
  $('maintenance-form-title').textContent = t(report ? 'Edit Maintenance Report' : 'New Maintenance Report');
  controls.property.replaceChildren(...properties.map(property => new Option(t(property.name), property.id)));
  controls.category.replaceChildren(...Object.entries(maintenanceCategories).map(([value, label]) => new Option(t(label), value)));
  controls.status.replaceChildren(...Object.entries(maintenanceStatuses).map(([value, label]) => new Option(t(label), value)));
  controls.property.value = report
    ? maintenancePropertyId(report.property, properties)
    : selectedMaintenanceHouse(properties).id;
  controls.reportedDate.value = report?.reportedDate ?? localDate();
  controls.title.value = report?.title ?? '';
  controls.category.value = report?.category ?? 'plumbing';
  controls.description.value = report?.description ?? '';
  controls.nextAction.value = report?.nextAction ?? '';
  controls.status.value = report?.status ?? 'open';
  controls.repairCost.value = report?.repairCost == null ? '' : (report.repairCost / 100).toFixed(2);
  maintenanceExpenseOptions(report);
  maintenancePhoto();
  editor.showModal();
  controls.title.focus();
  if (report?.photo) {
    receiptStorage('readonly', store => store.get(report.photo), maintenancePhotoStore).then(blob => {
      if (editor.open && editingMaintenance === report) maintenancePhoto(blob);
    }).catch(() => {
      if (editor.open && editingMaintenance === report) notify('The maintenance photo could not be loaded.');
    });
  }
}

function recordMaintenanceExpense(report) {
  const propertyId = maintenancePropertyId(report.property, savedSubcategories('rental'));
  switchLedger('rental', propertyId);
  openEditor(undefined, report);
}

function rememberMaintenanceHouse(id) {
  maintenanceHouse = id;
  try {
    localStorage.setItem(maintenanceHouseKey, id);
  } catch {
    // The current selection still applies until the page closes.
  }
}

function selectMaintenanceHouse(id) {
  rememberMaintenanceHouse(id);
  renderMaintenance();
}

async function saveMaintenanceReport(event) {
  event.preventDefault();
  if (savingMaintenance) return;
  const editor = $('maintenance-editor');
  const maintenanceForm = event.currentTarget;
  const controls = maintenanceForm.elements;
  const error = $('maintenance-error');
  const submit = maintenanceForm.querySelector('[type="submit"]');
  const title = controls.title.value.trim();
  const description = controls.description.value.trim();
  const nextAction = controls.nextAction.value.trim();
  error.hidden = true;
  if (!title || !description || !nextAction) {
    error.textContent = t('Enter a title, description, and next action.');
    error.hidden = false;
    return;
  }
  const report = {
    id: editingMaintenance?.id ?? crypto.randomUUID(),
    property: controls.property.value,
    title,
    category: controls.category.value,
    reportedDate: controls.reportedDate.value,
    description,
    nextAction,
    status: controls.status.value,
    repairCost: controls.repairCost.value === '' ? null : Math.round(controls.repairCost.valueAsNumber * 100),
    expense: controls.expense.value,
    created: editingMaintenance?.created ?? Date.now(),
  };
  const [file] = controls.photo.files;
  let photo;
  let previous;
  savingMaintenance = true;
  submit.disabled = true;
  try {
    if (file) {
      let image;
      try {
        image = await receiptImage(file, 'image/jpeg');
      } catch {
        throw new Error('This photo could not be opened.');
      }
      const photoId = crypto.randomUUID();
      await receiptStorage('readwrite', store => store.add(image, photoId), maintenancePhotoStore);
      photo = photoId;
    }
    const reports = readMaintenanceReports();
    previous = reports.find(item => item.id === report.id);
    if (photo || previous?.photo) report.photo = photo ?? previous.photo;
    const next = previous ? reports.map(item => item.id === report.id ? report : item) : [...reports, report];
    localStorage.setItem(maintenanceKey, JSON.stringify(next));
  } catch (failure) {
    if (photo) void receiptStorage('readwrite', store => store.delete(photo), maintenancePhotoStore).catch(console.error);
    error.textContent = t(failure.message === 'This photo could not be opened.'
      ? failure.message : 'The maintenance report could not be saved.');
    error.hidden = false;
    return;
  } finally {
    savingMaintenance = false;
    submit.disabled = false;
  }
  if (photo && previous?.photo) {
    void receiptStorage('readwrite', store => store.delete(previous.photo), maintenancePhotoStore).catch(console.error);
  }
  editor.close();
  selectMaintenanceHouse(report.property);
  notify('Maintenance report saved.');
}

function maintenanceIsVisible() {
  return !$('property-management').hidden && $('property-maintenance').open;
}

function initializeMaintenance() {
  const editor = $('maintenance-editor');
  $('property-maintenance').addEventListener('toggle', () => {
    if (maintenanceIsVisible()) renderMaintenance();
  });
  $('maintenance-house').addEventListener('change', event => selectMaintenanceHouse(event.target.value));
  $('new-maintenance-report').addEventListener('click', () => openMaintenanceEditor());
  $('download-maintenance-reports').addEventListener('click', downloadMaintenanceReports);
  $('maintenance-form').addEventListener('submit', saveMaintenanceReport);
  editor.querySelectorAll('.maintenance-close').forEach(button => {
    button.addEventListener('click', () => {
      if (!savingMaintenance) editor.close();
    });
  });
  editor.addEventListener('cancel', event => {
    if (savingMaintenance) event.preventDefault();
  });
  editor.addEventListener('close', () => maintenancePhoto());
}
