'use strict';

const categoryColors = ['#6043cf', '#16846e', '#ce526e', '#a46027', '#4377ba', '#8a55a1', '#268087', '#797044', '#6c6784'];
const ledgerProfiles = {
  home: {
    addLabel: 'Add transaction',
    types: { income: 'Income', expense: 'Expense' },
    categories: {
      income: ['Salary', 'Business', 'Rent received', 'Interest', 'Gifts', 'Other'],
      expense: ['Groceries', 'Housing', 'Rent', 'Utilities', 'Electricity bill', 'EMI', 'Transport', 'Health', 'Education', 'Dining', 'Shopping', 'Family', 'Entertainment', 'Insurance', 'Bank charges', 'Other'],
    },
  },
  office: {
    addLabel: 'Add Office Transaction',
    types: { income: 'Office Income', expense: 'Office Expense' },
    categories: {
      income: ['Client Payment', 'Project Advance', 'Consultation Fee', 'Design & Estimation Fee', 'Site Visit Fee', 'Other Income'],
      expense: ['Staff Salary', 'Office Rent', 'Electricity & Internet', 'Software Subscription', 'Travel & Site Visits', 'Printing & Stationery', 'Equipment', 'Marketing', 'Other Expenses'],
    },
  },
  rental: {
    addLabel: 'Add Property Transaction',
    types: { income: 'Rental Income', expense: 'Property Expense' },
    categories: {
      income: ['Monthly Rent', 'Pending Rent Received', 'Parking Rent', 'Maintenance Charges Collected', 'Other Income'],
      expense: ['Repairs & Maintenance', 'Property Tax', 'Water & Electricity', 'Painting & Cleaning', 'Association Charges', 'Brokerage', 'Insurance', 'Security', 'Landscaping', 'Capital Improvements', 'Other Expenses'],
    },
  },
};
const pages = {
  'property-workspace': ['Property management', 'Manage units, leases, rent bills and deposits.'],
  overview: ['Overview', 'Track your household income and expenses.'],
  transactions: ['Transactions', 'Record and manage your daily household entries.'],
  reports: ['Monthly reports', 'Review your monthly balance, cash flow and expenses.'],
  today: ["Today's spending", ''],
  maintenance: ['Maintenance Reports', 'Track repairs and follow-up for each property.'],
};
const ledgerNames = { home: 'Home', office: 'Office', rental: 'Rental Property' };
const ledgerPreferenceKey = 'homeledger-active-ledger-v1' + ledgerStorageSuffix;
const subcategoriesKey = 'homeledger-subcategories-v1' + ledgerStorageSuffix;
const undoWindow = 15000;
let ledger = 'home';
let subcategory;
let key;
let optionsKey;
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 });
let shortDate;
let monthDate;
let shortTime;
const $ = id => document.getElementById(id);
const icon = id => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
const format = paise => {
  const value = money.format(paise / 100);
  return /\.\d$/.test(value) ? value + '0' : value;
};
const monthInput = $('month');
const form = $('entry-form');
const fields = form.elements;
const quantityUnits = new Set(Array.from(fields.quantityUnit.options, option => option.value));
let editing = null;
let noticeTimer;
let entries = [];
let deletedEntries = [];
let undoTimer;
let midnightTimer;
let activeScan;
let savingEntry = false;
let maintenanceExpenseReport;

function readPreference(preference) {
  try {
    return localStorage.getItem(preference);
  } catch {
    return null;
  }
}

function readSubcategories(selection = ledger) {
  const accounts = JSON.parse(localStorage.getItem(subcategoriesKey + ':' + selection) ?? '[]');
  if (!Array.isArray(accounts)) throw new Error('Invalid subcategory list');
  return accounts;
}

function savedSubcategories(selection = ledger) {
  let accounts;
  try {
    accounts = readSubcategories(selection);
  } catch {
    accounts = [];
  }
  return (selection === 'rental' ? propertyAccounts(accounts) : accounts).filter(account => !account.archived);
}

function renderSubcategoryPicker(accounts = savedSubcategories()) {
  if (ledger === 'home') {
    toggleSubcategoryChoices(false);
    return;
  }
  const toggle = $('subcategory-toggle');
  const list = $('subcategory-choices');
  const defaultName = t('Default account');
  toggle.textContent = subcategory ? t(subcategory.name) : defaultName;
  if (list.hidden) return;
  list.replaceChildren(...[null, ...accounts].map(account => {
    const name = account ? t(account.name) : defaultName;
    const accountId = account?.id ?? '';
    const item = document.createElement('li');
    const choose = document.createElement('button');
    choose.type = 'button';
    choose.className = 'choose-option';
    choose.textContent = name;
    if (accountId === (subcategory?.id ?? '')) choose.setAttribute('aria-current', 'true');
    choose.addEventListener('click', () => {
      toggleSubcategoryChoices(false);
      switchLedger(ledger, accountId);
      toggle.focus();
    });
    item.append(choose);
    if (account) item.append(optionDeleteButton(name, () => archiveSubcategory(account)));
    return item;
  }));
}

function toggleSubcategoryChoices(open) {
  $('subcategory-choices').hidden = !open;
  $('subcategory-toggle').setAttribute('aria-expanded', String(open));
  if (open) renderSubcategoryPicker();
}

function ledgerKeySuffix(selection, accountId) {
  return ledgerStorageSuffix + (selection === 'home' ? '' : ':' + selection) +
    (accountId ? ':subcategory:' + accountId : '');
}

function transactionStorageKey(selection, accountId) {
  return 'homeledger-transactions-v1' + ledgerKeySuffix(selection, accountId);
}

function useLedger(selection, accountId) {
  ledger = Object.hasOwn(ledgerNames, selection) ? selection : 'home';
  const accounts = ledger === 'home' ? [] : savedSubcategories();
  const selectedAccount = accountId ?? readPreference(ledgerPreferenceKey + ':' + ledger);
  subcategory = accounts.find(account => account.id === selectedAccount);
  // The default accounts retain their previous transaction and custom option keys.
  key = transactionStorageKey(ledger, subcategory?.id);
  optionsKey = 'homeledger-options-v1' + ledgerKeySuffix(ledger, subcategory?.id);
  $('ledger-select').value = ledger;
  const showWeight = ledger === 'home';
  $('ledger-subcategories').hidden = showWeight;
  renderSubcategoryPicker(accounts);
  $('weight-field').hidden = !showWeight;
  fields.weight.disabled = !showWeight;
  fields.quantityUnit.disabled = !showWeight;
}

useLedger(readPreference(ledgerPreferenceKey));

function activeLedgerName() {
  const name = t(ledgerNames[ledger]);
  return subcategory ? name + ' · ' + t(subcategory.name) : name;
}

function entryQuantityUnit(entry) {
  const unit = entry?.quantityUnit;
  return typeof unit === 'string' && unit ? unit : 'kg';
}

function setDateFormats() {
  const locale = ledgerLanguage + '-IN';
  shortDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  monthDate = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
  shortTime = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
}

setDateFormats();

function readOptions() {
  return JSON.parse(localStorage.getItem(optionsKey) ?? '[]');
}

function savedOptions() {
  try {
    return readOptions();
  } catch {
    return [];
  }
}

function sectionValue({ type, section }) {
  return section ? type + ':' + section : type;
}

function selectedType() {
  return fields.type.value.split(':', 1)[0];
}

function readLedgerRows(storageKey = key) {
  const data = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(data)) throw new Error('Invalid ledger data');
  return data;
}

function readEntries() {
  return readLedgerRows().filter(row => !row.deletedAt);
}

function notify(message, persistent = false) {
  window.clearTimeout(noticeTimer);
  $('notice').textContent = t(message);
  $('notice').hidden = false;
  if (!persistent) noticeTimer = window.setTimeout(() => { $('notice').hidden = true; }, 4500);
}

function refreshEntries() {
  try {
    const rows = readLedgerRows();
    setLedgerRows(rows);
    const expired = rows.filter(row => row.deletedAt && row.deletedAt + undoWindow <= Date.now());
    if (expired.length) {
      const removed = new Set(expired);
      localStorage.setItem(key, JSON.stringify(rows.filter(row => !removed.has(row))));
      for (const row of expired) {
        if (row.receipt) void deleteReceipt(row.receipt).catch(console.error);
      }
    }
  } catch {
    notify('Saved transactions could not be loaded from this browser.', true);
  }
}

function setLedgerRows(rows) {
  entries = rows.filter(row => !row.deletedAt);
  deletedEntries = rows.filter(row => row.deletedAt);
}

function commit(update) {
  const next = update(readLedgerRows());
  localStorage.setItem(key, JSON.stringify(next));
  setLedgerRows(next);
}

function localDate() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-');
}

let month = localDate().slice(0, 7);
monthInput.value = month;

function dateFromISO(date) {
  return new Date(date + 'T12:00:00');
}

function pageName() {
  const hash = location.hash.slice(1);
  if (['maintenance', 'property-workspace'].includes(hash) && ledger !== 'rental') return 'overview';
  return Object.hasOwn(pages, hash) ? hash : 'overview';
}

function entriesForPeriod(period) {
  return entries.filter(entry => entry.date.startsWith(period))
    .sort((a, b) => b.date.localeCompare(a.date) ||
      (b.time || '').localeCompare(a.time || '') || b.created - a.created);
}

function monthlyEntries() {
  return entriesForPeriod(month);
}

function tally(rows) {
  return rows.reduce((totals, row) => {
    totals[row.type] += row.amount;
    return totals;
  }, { income: 0, expense: 0 });
}

function renderSummary(rows) {
  const totals = tally(rows);
  const lines = [
    ['balance', t('Net balance'), totals.income - totals.expense, null],
    ['income', t('Total income'), totals.income, rows.filter(row => row.type === 'income').length],
    ['expense', t('Total expenses'), totals.expense, rows.filter(row => row.type === 'expense').length],
  ];
  $('summary').innerHTML = lines.map(([type, label, value, count]) => {
    const detail = count === null ? t('Income less expenses') : count + ' ' + t(count === 1 ? 'entry' : 'entries');
    const coin = type === 'balance' ? '<span class="balance-coin" aria-hidden="true">₹</span>' : '';
    return '<article class="stat ' + type + '">' + coin + '<div class="stat-line">' + label + '<span class="stat-icon">' + icon(type === 'balance' ? 'wallet' : type) + '</span></div><strong>' + format(value) + '</strong><small>' + detail + '</small></article>';
  }).join('');
}

function renderFlow(rows) {
  const [year, period] = month.split('-').map(Number);
  const days = new Date(year, period, 0).getDate();
  const daily = Array.from({ length: days }, () => ({ income: 0, expense: 0 }));
  for (const row of rows) daily[Number(row.date.slice(-2)) - 1][row.type] += row.amount;
  const highest = Math.max(0, ...daily.flatMap(day => [day.income, day.expense]));
  const step = 10 ** Math.max(2, Math.floor(Math.log10(highest || 100)) - 1);
  const ceiling = highest ? 4 * Math.ceil(highest / (4 * step)) * step : 400000;
  const axis = [4, 3, 2, 1, 0].map(mark => '<span>' + format(ceiling * mark / 4) + '</span>').join('');
  const bars = daily.map((totals, index) => {
    const label = t('Day') + ' ' + (index + 1) + ', ' + t('Income') + ' ' + format(totals.income) + ', ' + t('Expenses') + ' ' + format(totals.expense);
    const heights = ['income', 'expense'].map(type => '<span class="bar ' + type + '" style="height:' + (totals[type] / ceiling * 100) + '%"></span>').join('');
    return '<div class="bars" title="' + label + '">' + heights + '</div>';
  }).join('');
  const empty = highest ? '' : '<div class="chart-empty"><span>' + t('No activity to plot') + '</span></div>';
  const labels = [1, 8, 15, 22, days].map(day => '<span style="grid-column:' + day + '">' + day + '</span>').join('');
  $('flow').innerHTML = '<div class="chart"><div class="axis" aria-hidden="true">' + axis + '</div><div class="plot" role="img" aria-label="' + t('Daily income and expense chart. Exact amounts are listed in the transactions table.') + '" style="--days:' + days + '">' + bars + empty + '</div><div class="chart-labels" style="--days:' + days + '" aria-hidden="true">' + labels + '</div></div>';
}

function expenseBreakdown(rows) {
  const amounts = new Map(ledgerProfiles[ledger].categories.expense.map(category => [category, 0]));
  for (const row of rows) {
    if (row.type === 'expense') {
      amounts.set(row.category, (amounts.get(row.category) ?? 0) + row.amount);
    }
  }
  return [...amounts].filter(([, amount]) => amount > 0).sort((a, b) => b[1] - a[1]);
}

function renderSpending(rows) {
  const spending = expenseBreakdown(rows);
  const total = spending.reduce((sum, [, value]) => sum + value, 0);
  const highlight = $('spending-highlight');
  highlight.hidden = !spending.length;
  if (!spending.length) {
    $('spending').innerHTML = '<div class="donut"><div><strong>₹0</strong><small>' + t('Total expenses') + '</small></div></div><p class="category-empty">' + t('No expenses this month') + '</p>';
    return;
  }
  const highest = spending[0][1];
  const leaders = spending.filter(([, amount]) => amount === highest).map(([category]) => t(category));
  highlight.textContent = t('Most spent on') + ' ' + leaders.join(', ') + ' · ' + format(highest) + ' (' +
    percent.format(highest / total) + ' ' + t('of expenses') + ')' + (leaders.length > 1 ? ' ' + t('each') : '');

  let cumulative = 0;
  const stops = [];
  const items = spending.map(([, value], index) => {
    const color = categoryColors[index % categoryColors.length];
    const share = value / total * 100;
    const end = index === spending.length - 1 ? 100 : cumulative + share;
    stops.push(color + ' ' + cumulative + '% ' + end + '%');
    cumulative = end;
    return '<li><span><i style="background:' + color + '"></i><span></span></span><strong>' + format(value) + '</strong></li>';
  });
  const donut = '<div class="donut" style="--segments:conic-gradient(' + stops.join(',') + ')"><div><strong>' + format(total) + '</strong><small>' + t('Total expenses') + '</small></div></div>';
  $('spending').innerHTML = donut + '<ul class="category-list">' + items.join('') + '</ul>';
  $('spending').querySelectorAll('.category-list li > span > span').forEach((label, index) => {
    label.textContent = t(spending[index][0]);
  });
}

function addButtonEvents(root) {
  root.querySelectorAll('.add').forEach(button => button.addEventListener('click', () => openEditor()));
}

function renderLedger(page, rows) {
  const query = $('search').value.trim().toLowerCase();
  const filter = $('filter-type').value;
  const filtered = page === 'transactions'
    ? rows.filter(row => (!filter || filter === row.type || filter === sectionValue(row)) && [row.note, row.category, t(row.category), row.section, row.date, row.time, row.weight].join(' ').toLowerCase().includes(query))
    : rows;
  const titles = { overview: 'Recent transactions', transactions: 'All transactions', reports: 'Monthly transaction details', today: "Today's expenses" };
  $('ledger-title').textContent = t(titles[page]);
  const period = page === 'today' ? shortDate.format(dateFromISO(localDate())) : monthDate.format(dateFromISO(month + '-01'));
  $('ledger-detail').textContent = period + ' · ' + filtered.length + ' ' + t(filtered.length === 1 ? 'entry' : 'entries');
  $('view-all').hidden = page !== 'overview';
  $('report-downloads').hidden = page !== 'reports';
  $('filters').hidden = page !== 'transactions';
  const records = $('records');
  if (filtered.length === 0) {
    const title = rows.length ? 'No matching transactions' : page === 'today' ? 'No expenses today' : 'No transactions this month';
    const detail = rows.length ? 'Try a different search or transaction type.'
      : page === 'today' ? 'Add an expense to see it here.' : 'Add an income or expense to start your household ledger.';
    const addLabel = ledger === 'home' ? 'Add a transaction' : ledgerProfiles[ledger].addLabel;
    const button = rows.length ? '' : '<button class="button secondary add">' + icon('plus') + ' ' + t(addLabel) + '</button>';
    records.innerHTML = '<div class="empty"><span>' + icon('ledger') + '</span><strong>' + t(title) + '</strong><p>' + t(detail) + '</p>' + button + '</div>';
    addButtonEvents(records);
    return;
  }

  records.innerHTML = '<div class="table-wrap"><table><thead><tr><th scope="col">' + t('Description') + '</th><th scope="col">' + t('Category') + '</th><th scope="col">' + t('Date') + '</th><th scope="col">' + t('Amount') + '</th><th scope="col" class="actions">' + t('Actions') + '</th></tr></thead><tbody></tbody></table></div>';
  const body = records.querySelector('tbody');
  for (const entry of page === 'overview' ? filtered.slice(0, 6) : filtered) {
    const row = body.insertRow();
    const description = row.insertCell();
    description.textContent = entry.note || t(entry.category);
    if (ledger === 'home' && entry.weight != null) {
      const weight = document.createElement('small');
      weight.className = 'entry-section';
      weight.textContent = entry.weight + ' ' + t(entryQuantityUnit(entry));
      description.append(weight);
    }
    row.insertCell().textContent = t(entry.category);
    const date = row.insertCell();
    date.textContent = shortDate.format(dateFromISO(entry.date));
    if (entry.time) {
      const time = document.createElement('small');
      time.className = 'entry-section';
      time.textContent = shortTime.format(new Date('2000-01-01T' + entry.time));
      date.append(time);
    }
    const amount = row.insertCell();
    amount.className = 'amount ' + entry.type;
    amount.textContent = (entry.type === 'income' ? '+' : '−') + format(entry.amount);
    if (entry.section) {
      const section = document.createElement('small');
      section.className = 'entry-section';
      section.textContent = entry.section;
      amount.append(section);
    }
    const actions = row.insertCell();
    actions.className = 'actions';
    actions.innerHTML = '<button class="icon-button" aria-label="' + t('Edit transaction') + '" title="' + t('Edit transaction') + '">' + icon('edit') + '</button><button class="icon-button" aria-label="' + t('Delete transaction') + '" title="' + t('Delete transaction') + '">' + icon('trash') + '</button>';
    actions.children[0].addEventListener('click', () => openEditor(entry));
    actions.children[1].addEventListener('click', () => deleteEntry(entry));
    if (page === 'reports' && entry.receipt) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button secondary';
      button.textContent = t('Receipt PDF');
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          const receipt = await readReceipt(entry.receipt);
          if (!receipt) throw new Error('Saved receipt could not be loaded');
          downloadBlob(receipt, 'receipt-' + entry.date + '.pdf');
        } catch {
          notify('The receipt PDF could not be downloaded.');
        } finally {
          button.disabled = false;
        }
      });
      actions.append(button);
    }
  }
}

function render() {
  if (!ledgerAccount) return;
  const page = pageName();
  const todayView = page === 'today';
  const maintenanceView = page === 'maintenance';
  const propertyView = page === 'property-workspace';
  const propertyPanel = maintenanceView || propertyView;
  updateUndo();
  window.clearTimeout(midnightTimer);
  $('month-field').hidden = todayView || propertyPanel;
  $('summary').hidden = todayView || propertyPanel;
  $('today-summary').hidden = !todayView;
  $('analytics').hidden = todayView || propertyPanel || page === 'transactions';
  $('ledger-panel').hidden = propertyPanel;
  $('property-workspace').hidden = !propertyView;
  $('property-workspace-link').hidden = ledger !== 'rental';
  $('maintenance').hidden = !maintenanceView;
  $('maintenance-link').hidden = ledger !== 'rental';
  const [title, description] = pages[page].map(text => t(text));
  $('page-title').textContent = title;
  $('header-add-label').textContent = t(ledgerProfiles[ledger].addLabel);
  $('page-description').textContent = todayView ? activeLedgerName() : description;
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (propertyView) {
    propertyWorkspace.render();
    return;
  }
  if (maintenanceView) {
    renderMaintenance();
    return;
  }
  if (todayView) {
    const rows = entriesForPeriod(localDate()).filter(row => row.type === 'expense');
    $('today-amount').textContent = format(tally(rows).expense);
    renderLedger(page, rows);
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    midnightTimer = window.setTimeout(render, midnight - Date.now());
    return;
  }
  const rows = monthlyEntries();
  const filter = $('filter-type');
  const selectedFilter = filter.value;
  const types = ledgerProfiles[ledger].types;
  filter.replaceChildren(new Option(t('All types'), ''), new Option(t(types.income), 'income'),
    new Option(t(ledger === 'home' ? 'Expenses' : types.expense), 'expense'), ...sectionOptions(entries));
  filter.value = [...filter.options].some(option => option.value === selectedFilter) ? selectedFilter : '';
  renderSummary(rows);
  if (page !== 'transactions') {
    renderFlow(rows);
    renderSpending(rows);
  }
  renderLedger(page, rows);
}

function sectionOptions(historicalEntries) {
  const sections = new Map(savedOptions().filter(option => option.section).map(option => [sectionValue(option), option.section]));
  for (const row of historicalEntries) {
    if (row.section) sections.set(sectionValue(row), row.section);
  }
  return [...sections].map(([value, name]) => new Option(name, value));
}

function setTypes(value, entry) {
  fields.type.replaceChildren(...baseTypeOptions(), ...sectionOptions(entry ? [entry] : []));
  fields.type.value = value;
}

function baseTypeOptions() {
  const { expense, income } = ledgerProfiles[ledger].types;
  return [new Option(t(expense), 'expense'), new Option(t(income), 'income')];
}

function categoryNames() {
  const custom = savedOptions().filter(option => option.scope === fields.type.value).map(option => option.category);
  return [...new Set([...ledgerProfiles[ledger].categories[selectedType()], ...custom])];
}

function setCategories(value) {
  const names = categoryNames();
  if (value && !names.includes(value)) names.push(value);
  fields.category.replaceChildren(...names.map(name => new Option(t(name), name)));
  if (value) fields.category.value = value;
  updateChoices();
}

function matchesSelectedOption(option, isSection) {
  return isSection
    ? Boolean(option.section) && sectionValue(option) === fields.type.value
    : option.scope === fields.type.value && option.category === fields.category.value;
}

function updateChoices() {
  const options = savedOptions();
  renderChoices(true, options);
  renderChoices(false, options);
}

function renderChoices(isSection, saved = savedOptions()) {
  const kind = isSection ? 'type' : 'category';
  const field = fields[kind];
  const toggle = $(kind + '-toggle');
  const list = $(kind + '-choices');
  const selected = field.selectedOptions[0]?.text ?? '';
  toggle.textContent = selected;
  toggle.setAttribute('aria-label', (isSection ? t('Type') : t('Category')) + ': ' + selected);
  if (list.hidden) return;
  list.replaceChildren(...[...field.options].map(option => {
    const item = document.createElement('li');
    const choose = document.createElement('button');
    choose.type = 'button';
    choose.className = 'choose-option';
    choose.textContent = option.text;
    if (option.value === field.value) choose.setAttribute('aria-current', 'true');
    choose.addEventListener('click', () => {
      field.value = option.value;
      toggleChoices(kind, false);
      field.dispatchEvent(new Event('change'));
      toggle.focus();
    });
    item.append(choose);
    const custom = saved.find(candidate => isSection
      ? candidate.section && sectionValue(candidate) === option.value
      : candidate.scope === fields.type.value && candidate.category === option.value);
    if (custom) item.append(optionDeleteButton(option.text, () => deleteOption(isSection, custom, true)));
    return item;
  }));
}

function toggleChoices(kind, expanded) {
  const list = $(kind + '-choices');
  const toggle = $(kind + '-toggle');
  list.hidden = !expanded;
  toggle.setAttribute('aria-expanded', String(expanded));
  if (!expanded) return;

  list.classList.remove('opens-up');
  list.style.removeProperty('--choice-space');
  renderChoices(kind === 'type');

  const field = toggle.closest('.form-choice').getBoundingClientRect();
  const dialog = $('editor').getBoundingClientRect();
  const below = dialog.bottom - field.bottom - 8;
  const above = field.top - dialog.top - 8;
  const opensUp = list.offsetHeight > below && above > below;
  list.classList.toggle('opens-up', opensUp);
  list.style.setProperty('--choice-space', Math.max(0, opensUp ? above : below) + 'px');
}

function optionDeleteButton(name, remove) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button';
  button.innerHTML = icon('trash');
  button.setAttribute('aria-label', t('Delete {name}', { name }));
  button.addEventListener('click', remove);
  return button;
}

function deleteOption(isSection, target, fromChoices = false) {
  const name = isSection ? target.section : target.category;
  if (!name || !window.confirm(t('Delete “{name}” from the list? Existing transactions will keep it.', { name }))) return;
  const matches = option => {
    return isSection
      ? option.section === target.section && option.type === target.type
      : option.scope === target.scope && option.category === target.category;
  };
  try {
    const options = readOptions().filter(option => !matches(option));
    localStorage.setItem(optionsKey, JSON.stringify(options));
  } catch {
    $('form-error').textContent = t('This option could not be deleted. Browser storage may be unavailable.');
    $('form-error').hidden = false;
    return;
  }
  $('form-error').hidden = true;
  const keepCategory = !matchesSelectedOption(target, isSection);
  if (isSection) {
    const type = keepCategory ? fields.type.value : selectedType();
    setTypes(type, entries.find(entry => entry.id === editing && sectionValue(entry) === type));
  }
  setCategories(keepCategory ? fields.category.value : undefined);
  if (fromChoices) {
    $(isSection ? 'type-toggle' : 'category-toggle').focus();
  } else {
    renderCustomOptions(isSection);
    fields.optionName.focus();
  }
  render();
}

function renderCustomOptions(isSection) {
  const list = $('custom-options');
  const options = savedOptions().filter(option => isSection ? option.section : option.scope === fields.type.value);
  list.hidden = !options.length;
  list.replaceChildren(...options.map(option => {
    const name = isSection ? option.section : option.category;
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = name;
    item.append(label, optionDeleteButton(name, () => deleteOption(isSection, option)));
    return item;
  }));
}

function openOptionEditor(isSection) {
  $('option-editor').hidden = false;
  $('section-kind').hidden = !isSection;
  $('option-title').textContent = isSection ? t('Add section') : t('Add category');
  $('save-option').textContent = isSection ? t('Save section') : t('Save category');
  $('option-error').hidden = true;
  fields.optionName.value = '';
  fields.sectionKind.replaceChildren(...baseTypeOptions());
  fields.sectionKind.value = selectedType();
  renderCustomOptions(isSection);
  fields.optionName.focus();
}

function closeOptionEditor() {
  $('option-editor').hidden = true;
}

function saveOption() {
  const name = fields.optionName.value.trim();
  const isSection = !$('section-kind').hidden;
  const option = isSection
    ? { section: name, type: fields.sectionKind.value }
    : { category: name, scope: fields.type.value };
  const existing = isSection
    ? [...Object.values(ledgerProfiles[ledger].types), ...sectionOptions([]).map(item => item.text)]
    : categoryNames();
  const error = $('option-error');
  if (!name || existing.some(label => [label, t(label)].some(value => value.toLowerCase() === name.toLowerCase()))) {
    error.textContent = name ? t('This name is already in use.') : t('Enter a name.');
    error.hidden = false;
    fields.optionName.focus();
    return;
  }
  try {
    const options = readOptions();
    const duplicate = options.some(saved => isSection
      ? saved.section?.toLowerCase() === name.toLowerCase()
      : saved.scope === option.scope && saved.category.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      error.textContent = t('This name is already in use.');
      error.hidden = false;
      return;
    }
    localStorage.setItem(optionsKey, JSON.stringify([...options, option]));
  } catch {
    error.textContent = t('This option could not be saved. Browser storage may be unavailable.');
    error.hidden = false;
    return;
  }
  closeOptionEditor();
  if (isSection) setTypes(sectionValue(option));
  setCategories(isSection ? undefined : name);
  $(isSection ? 'type-toggle' : 'category-toggle').focus();
  render();
}

function openEditor(entry, report) {
  activeScan = undefined;
  maintenanceExpenseReport = report;
  editing = entry?.id ?? null;
  form.reset();
  toggleChoices('type', false);
  toggleChoices('category', false);
  $('option-editor').hidden = true;
  $('form-title').textContent = t(entry ? 'Edit transaction' : ledgerProfiles[ledger].addLabel);
  $('form-error').hidden = true;
  $('receipt-status').hidden = true;
  $('saved-receipt').hidden = !entry?.receipt;
  $('saved-receipt').textContent = t('New files will be added to the saved receipt PDF.');
  setTypes(entry ? sectionValue(entry) : 'expense', entry);
  for (const control of ['type-toggle', 'category-toggle', 'add-section', 'add-category']) {
    $(control).disabled = Boolean(report);
  }
  fields.date.value = entry?.date ?? (report || pageName() === 'today' || localDate().startsWith(month) ? localDate() : month + '-01');
  const now = new Date();
  fields.time.value = entry ? entry.time ?? '' : [now.getHours(), now.getMinutes()].map(part => String(part).padStart(2, '0')).join(':');
  fields.weight.value = entry?.weight ?? '';
  const unit = entryQuantityUnit(entry);
  fields.quantityUnit.querySelector('[data-saved-unit]')?.remove();
  if (!fields.quantityUnit.disabled && !quantityUnits.has(unit)) {
    const savedUnit = new Option(t(unit), unit);
    savedUnit.dataset.savedUnit = '';
    fields.quantityUnit.add(savedUnit);
  }
  fields.quantityUnit.value = unit;
  setCategories(report ? 'Repairs & Maintenance' : entry?.category);
  if (entry) {
    fields.amount.value = (entry.amount / 100).toFixed(2);
    fields.note.value = entry.note;
  } else if (report) {
    fields.note.value = report.title;
  }
  $('editor').showModal();
  fields.amount.focus();
}

fields.receipt.addEventListener('change', async () => {
  const files = [...fields.receipt.files];
  const file = files.find(item => !isPdfReceipt(item));
  const status = $('receipt-status');
  const scan = {};
  activeScan = scan;
  status.hidden = !files.length;
  if (!files.length) return;
  if (!file) {
    status.textContent = t('PDF selected. Enter the amount and date to save the transaction.');
    return;
  }
  status.textContent = t('Reading receipt…');
  const originalAmount = fields.amount.value;
  const originalDate = fields.date.value;
  try {
    const { amount, date } = await scanReceipt(file);
    if (activeScan !== scan || !$('editor').open) return;
    if (!savingEntry) {
      if (amount !== undefined && fields.amount.value === originalAmount) fields.amount.value = amount.toFixed(2);
      if (date && fields.date.value === originalDate) fields.date.value = date;
    }
    status.textContent = t(amount !== undefined || date
      ? 'Review the scanned details and enter anything missing.'
      : 'Enter the amount and date manually. The receipt will be saved as a PDF.');
  } catch (error) {
    if (activeScan === scan && $('editor').open) {
      status.textContent = t(error.message === 'Unsupported receipt image'
        ? 'This image could not be opened. Try a JPG, PNG, or PDF.'
        : 'Enter the amount and date manually. The receipt will be saved as a PDF.');
    }
  }
});

function deleteEntry(entry) {
  if (!window.confirm(t('Delete {name}?', { name: entry.note || t(entry.category) }))) return;
  try {
    const deletedAt = Date.now();
    commit(rows => rows.map(row => row.id === entry.id && !row.deletedAt ? { ...row, deletedAt } : row));
    render();
  } catch {
    notify('The transaction could not be deleted. Browser storage may be unavailable.', true);
  }
}

function undoableEntry() {
  const cutoff = Date.now() - undoWindow;
  return deletedEntries.filter(row => row.deletedAt > cutoff).sort((a, b) => b.deletedAt - a.deletedAt)[0];
}

function updateUndo() {
  window.clearTimeout(undoTimer);
  const entry = undoableEntry();
  $('undo-delete').hidden = !entry;
  if (!entry) return;
  $('undo-message').textContent = t('Transaction deleted.');
  const nextExpiry = Math.min(...deletedEntries.filter(row => row.deletedAt + undoWindow > Date.now())
    .map(row => row.deletedAt + undoWindow), entry.deletedAt + undoWindow);
  undoTimer = window.setTimeout(() => {
    refreshEntries();
    render();
  }, Math.max(0, nextExpiry - Date.now()));
}

$('undo-button').addEventListener('click', () => {
  const pending = undoableEntry();
  if (!pending) {
    refreshEntries();
    render();
    return;
  }
  try {
    commit(rows => {
      const entry = rows.find(row => row.id === pending.id && row.deletedAt === pending.deletedAt);
      if (!entry || entry.deletedAt + undoWindow <= Date.now()) throw new Error('Undo unavailable');
      if (ledger === 'home' && entry.type === 'income' && monthlyIncomeExists(rows, entry.date.slice(0, 7))) {
        throw new Error('Income exists');
      }
      const restored = { ...entry };
      delete restored.deletedAt;
      return rows.map(row => row === entry ? restored : row);
    });
    render();
    notify('Transaction restored.');
  } catch (error) {
    refreshEntries();
    render();
    notify(error.message === 'Income exists'
      ? 'This month already has an income entry. Remove it before restoring the deleted income.'
      : 'The transaction could not be restored.');
  }
});

function monthlyIncomeExists(rows, period) {
  return rows.some(row => !row.deletedAt && row.type === 'income' && row.date.startsWith(period));
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (savingEntry) return;
  if (!$('option-editor').hidden) {
    saveOption();
    return;
  }
  const type = selectedType();
  const entry = {
    id: editing ?? crypto.randomUUID(),
    ledgerType: ledger,
    type,
    section: fields.type.value.slice(type.length + 1),
    amount: Math.round(Number(fields.amount.value) * 100),
    date: fields.date.value,
    ...(fields.time.value && { time: fields.time.value }),
    ...(!fields.weight.disabled && fields.weight.value && {
      weight: fields.weight.valueAsNumber,
      quantityUnit: entryQuantityUnit({ quantityUnit: fields.quantityUnit.value }),
    }),
    category: fields.category.value,
    note: fields.note.value.trim(),
    created: Date.now(),
  };
  const entryMonth = entry.date.slice(0, 7);
  const files = [...fields.receipt.files];
  const saveButton = form.querySelector('button[type="submit"]');
  let newReceipt;
  let previousReceipt;
  savingEntry = true;
  saveButton.disabled = true;
  fields.receipt.disabled = true;
  try {
    if (files.length) {
      previousReceipt = readEntries().find(row => row.id === entry.id)?.receipt;
      const pdf = await receiptFilesPdf(files, previousReceipt);
      const id = crypto.randomUUID();
      await saveReceipt(id, pdf);
      newReceipt = id;
    }
    commit(rows => {
      const previous = editing ? rows.find(row => row.id === editing && !row.deletedAt) : undefined;
      if (editing && !previous) throw new Error('Entry removed');
      const alreadyCounted = previous?.type === 'income' && previous.date.slice(0, 7) === entryMonth;
      if (ledger === 'home' && entry.type === 'income' && !alreadyCounted &&
          monthlyIncomeExists(rows, entryMonth)) {
        throw new Error('Monthly income limit');
      }
      if (newReceipt && previous?.receipt !== previousReceipt) throw new Error('Receipt changed');
      const receipt = newReceipt ?? previous?.receipt;
      if (receipt) entry.receipt = receipt;
      const maintenanceReportId = maintenanceExpenseReport?.id ?? previous?.maintenanceReportId;
      if (maintenanceReportId) entry.maintenanceReportId = maintenanceReportId;
      if (fields.weight.disabled && previous?.weight != null) {
        entry.weight = previous.weight;
        entry.quantityUnit = entryQuantityUnit(previous);
      }
      if (!previous) return [...rows, entry];
      return rows.map(row => row.id === editing ? { ...entry, created: row.created } : row);
    });
  } catch (error) {
    if (newReceipt) void deleteReceipt(newReceipt).catch(console.error);
    const messages = {
      'Entry removed': 'This transaction was deleted in another tab.',
      'Monthly income limit': 'An income entry already exists for this month. Edit that entry to update your monthly income.',
      'Receipt changed': 'The receipt changed in another tab. Reopen the transaction and try again.',
      'Receipt file could not be opened': 'A receipt file could not be opened. Choose a readable image or an unlocked PDF.',
    };
    $('form-error').textContent = t(messages[error.message] ??
      'The transaction could not be saved. Browser storage may be unavailable.');
    $('form-error').hidden = false;
    return;
  } finally {
    savingEntry = false;
    saveButton.disabled = false;
    fields.receipt.disabled = false;
  }
  if (newReceipt && previousReceipt) void deleteReceipt(previousReceipt).catch(console.error);
  month = entryMonth;
  monthInput.value = month;
  $('search').value = '';
  $('filter-type').value = '';
  $('editor').close();
  render();
  notify(editing ? 'Transaction updated.' : 'Transaction added.');
});

$('report-downloads').addEventListener('click', async event => {
  const button = event.target.closest('button[data-format]');
  if (!button) return;
  const type = button.dataset.format;
  const rows = monthlyEntries().reverse();
  const report = {
    month,
    ledger,
    subcategory: subcategory?.name,
    types: ledgerProfiles[ledger].types,
    title: activeLedgerName() + ' · ' + monthDate.format(dateFromISO(month + '-01')),
    rows,
    totals: tally(rows),
    spending: expenseBreakdown(rows),
  };
  button.disabled = true;
  try {
    await downloadMonthlyReport(type, report);
  } catch {
    notify('The report could not be downloaded. Please try again.');
  } finally {
    button.disabled = false;
  }
});

function switchLedger(selection, accountId) {
  if ($('editor').open || $('maintenance-editor').open) return;
  setSubcategoryForm(false);
  useLedger(selection, accountId);
  if (ledger === 'rental' && accountId && subcategory) rememberMaintenanceHouse(subcategory.id);
  setLedgerRows([]);
  $('search').value = '';
  $('filter-type').value = '';
  try {
    localStorage.setItem(ledgerPreferenceKey, ledger);
    if (ledger !== 'home') localStorage.setItem(ledgerPreferenceKey + ':' + ledger, subcategory?.id ?? '');
  } catch {
    // The selection still applies in this tab.
  }
  refreshEntries();
  render();
}

function setSubcategoryForm(open) {
  $('subcategory-form').hidden = !open;
  $('add-subcategory').setAttribute('aria-expanded', String(open));
  $('subcategory-error').hidden = true;
  $('subcategory-form').reset();
  if (open) $('subcategory-name').focus();
}

$('ledger-select').addEventListener('change', event => switchLedger(event.target.value));
$('subcategory-toggle').addEventListener('click', () => toggleSubcategoryChoices($('subcategory-choices').hidden));
document.addEventListener('click', event => {
  if (!event.composedPath().includes($('subcategory-choices').parentElement)) toggleSubcategoryChoices(false);
});
$('subcategory-choices').parentElement.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || $('subcategory-choices').hidden) return;
  event.preventDefault();
  toggleSubcategoryChoices(false);
  $('subcategory-toggle').focus();
});

function archiveSubcategory(account) {
  if (!window.confirm(t('Remove “{name}” from the list? Add it again to recover its records.', { name: account.name }))) return;
  try {
    const accounts = readSubcategories();
    const archived = { ...account, archived: true };
    const updated = accounts.some(item => item.id === account.id)
      ? accounts.map(item => item.id === account.id ? archived : item)
      : [...accounts, archived];
    localStorage.setItem(subcategoriesKey + ':' + ledger, JSON.stringify(updated));
  } catch {
    notify('The subcategory could not be saved. Check browser storage and try again.');
    return;
  }
  if (subcategory?.id === account.id) switchLedger(ledger, '');
  else renderSubcategoryPicker();
  if (pageName() === 'maintenance') renderMaintenance();
  $('subcategory-toggle').focus();
}

$('add-subcategory').addEventListener('click', () => setSubcategoryForm($('subcategory-form').hidden));
$('cancel-subcategory').addEventListener('click', () => {
  setSubcategoryForm(false);
  $('add-subcategory').focus();
});
$('subcategory-form').addEventListener('submit', event => {
  event.preventDefault();
  if (ledger === 'home' || $('editor').open) return;
  const name = $('subcategory-name').value.trim();
  const error = $('subcategory-error');
  try {
    const accounts = readSubcategories();
    const available = savedSubcategories();
    const names = ['Default account', t('Default account'), ...available.flatMap(account => [account.name, t(account.name)])];
    if (!name || names.some(label => label.toLowerCase() === name.toLowerCase())) {
      error.textContent = t(name ? 'This name is already in use.' : 'Enter a name.');
      error.hidden = false;
      $('subcategory-name').focus();
      return;
    }
    const archived = accounts.find(account => account.archived && account.name.toLowerCase() === name.toLowerCase());
    const account = { id: archived?.id ?? crypto.randomUUID(), name };
    const updated = archived ? accounts.map(item => item.id === archived.id ? account : item) : [...accounts, account];
    localStorage.setItem(subcategoriesKey + ':' + ledger, JSON.stringify(updated));
    switchLedger(ledger, account.id);
    $('subcategory-toggle').focus();
    notify('Subcategory account created.');
  } catch {
    error.textContent = t('The subcategory could not be saved. Check browser storage and try again.');
    error.hidden = false;
  }
});

monthInput.min = '1900-01';
monthInput.max = '9999-12';
monthInput.addEventListener('change', () => {
  if (!monthInput.value || !monthInput.validity.valid) {
    monthInput.value = month;
    return;
  }
  month = monthInput.value;
  render();
});
fields.type.addEventListener('change', () => {
  setCategories();
  closeOptionEditor();
});
fields.category.addEventListener('change', updateChoices);
for (const kind of ['type', 'category']) {
  $(kind + '-toggle').addEventListener('click', () => {
    toggleChoices(kind === 'type' ? 'category' : 'type', false);
    toggleChoices(kind, $(kind + '-choices').hidden);
  });
  form.addEventListener('click', event => {
    if (!event.target.closest('.form-choice')?.contains($(kind + '-toggle'))) toggleChoices(kind, false);
  });
}
$('add-section').addEventListener('click', () => openOptionEditor(true));
$('add-category').addEventListener('click', () => openOptionEditor(false));
$('cancel-option').addEventListener('click', closeOptionEditor);
$('save-option').addEventListener('click', saveOption);
fields.optionName.addEventListener('keydown', event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  saveOption();
});
form.querySelectorAll('.close').forEach(button => button.addEventListener('click', () => {
  if (!savingEntry) $('editor').close();
}));
$('editor').addEventListener('cancel', event => {
  if (savingEntry) event.preventDefault();
});
$('search').addEventListener('input', () => renderLedger('transactions', monthlyEntries()));
$('filter-type').addEventListener('change', () => renderLedger('transactions', monthlyEntries()));
window.addEventListener('hashchange', render);
document.addEventListener('visibilitychange', () => {
  if (ledgerAccount && !document.hidden && pageName() === 'today') render();
});
window.addEventListener('storage', event => {
  if (!ledgerAccount) return;
  if ((event.key === maintenanceKey || event.key === subcategoriesKey + ':rental') &&
      pageName() === 'maintenance') renderMaintenance();
  if (event.key === subcategoriesKey + ':' + ledger || event.key === null) renderSubcategoryPicker();
  if (event.key !== key && event.key !== optionsKey && event.key !== null) return;
  refreshEntries();
  if ($('editor').open) updateChoices();
  render();
});
addButtonEvents(document);
initializeMaintenance();
document.addEventListener('ledgerlanguagechange', () => {
  setDateFormats();
  renderSubcategoryPicker();
  render();
});
if (ledgerAccount) {
  refreshEntries();
  render();
}
if (location.protocol !== 'file:' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(console.error);
}
