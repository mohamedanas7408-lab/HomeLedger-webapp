'use strict';

const categoryColors = ['#6043cf', '#16846e', '#ce526e', '#a46027', '#4377ba', '#8a55a1', '#268087', '#797044', '#6c6784'];
const categories = {
  expense: ['Groceries', 'Housing', 'Utilities', 'Transport', 'Health', 'Education', 'Dining', 'Shopping', 'Other'],
  income: ['Salary', 'Business', 'Rent received', 'Interest', 'Gifts', 'Other'],
};
const pages = {
  overview: ['Overview', 'Track your household income and expenses.'],
  transactions: ['Transactions', 'Record and manage your daily household entries.'],
  reports: ['Monthly reports', 'Review your monthly balance, cash flow and expenses.'],
};
const key = 'homeledger-transactions-v1';
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const monthDate = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });
const $ = id => document.getElementById(id);
const icon = id => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
const format = paise => {
  const value = money.format(paise / 100);
  return /\.\d$/.test(value) ? value + '0' : value;
};
const monthInput = $('month');
const form = $('entry-form');
const fields = form.elements;
let editing = null;
let noticeTimer;
let entries = [];

function readEntries() {
  const data = JSON.parse(localStorage.getItem(key) ?? '[]');
  if (!Array.isArray(data)) throw new Error('Invalid ledger data');
  return data;
}

function notify(message, persistent = false) {
  window.clearTimeout(noticeTimer);
  $('notice').textContent = message;
  $('notice').hidden = false;
  if (!persistent) noticeTimer = window.setTimeout(() => { $('notice').hidden = true; }, 4500);
}

function refreshEntries() {
  try {
    entries = readEntries();
  } catch {
    notify('Saved transactions could not be loaded from this browser.', true);
  }
}

function commit(update) {
  const next = update(readEntries());
  localStorage.setItem(key, JSON.stringify(next));
  entries = next;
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
  return Object.hasOwn(pages, hash) ? hash : 'overview';
}

function monthlyEntries() {
  return entries.filter(entry => entry.date.slice(0, 7) === month)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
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
    ['balance', 'Net balance', totals.income - totals.expense, null],
    ['income', 'Total income', totals.income, rows.filter(row => row.type === 'income').length],
    ['expense', 'Total expenses', totals.expense, rows.filter(row => row.type === 'expense').length],
  ];
  $('summary').innerHTML = lines.map(([type, label, value, count]) => {
    const detail = count === null ? 'Income less expenses' : count + (count === 1 ? ' entry' : ' entries');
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
    const label = 'Day ' + (index + 1) + ', income ' + format(totals.income) + ', expenses ' + format(totals.expense);
    const heights = ['income', 'expense'].map(type => '<span class="bar ' + type + '" style="height:' + (totals[type] / ceiling * 100) + '%"></span>').join('');
    return '<div class="bars" title="' + label + '">' + heights + '</div>';
  }).join('');
  const empty = highest ? '' : '<div class="chart-empty"><span>No activity to plot</span></div>';
  const labels = [1, 8, 15, 22, days].map(day => '<span style="grid-column:' + day + '">' + day + '</span>').join('');
  $('flow').innerHTML = '<div class="chart"><div class="axis" aria-hidden="true">' + axis + '</div><div class="plot" role="img" aria-label="Daily income and expense chart. Exact amounts are listed in the transactions table." style="--days:' + days + '">' + bars + empty + '</div><div class="chart-labels" style="--days:' + days + '" aria-hidden="true">' + labels + '</div></div>';
}

function expenseBreakdown(rows) {
  const amounts = new Map(categories.expense.map(category => [category, 0]));
  for (const row of rows) {
    if (row.type === 'expense') {
      const category = amounts.has(row.category) ? row.category : 'Other';
      amounts.set(category, amounts.get(category) + row.amount);
    }
  }
  return [...amounts].filter(([, amount]) => amount > 0).sort((a, b) => b[1] - a[1]);
}

function renderSpending(rows) {
  const spending = expenseBreakdown(rows);
  const total = spending.reduce((sum, [, value]) => sum + value, 0);
  if (!spending.length) {
    $('spending').innerHTML = '<div class="donut"><div><strong>₹0</strong><small>Total expenses</small></div></div><p class="category-empty">No expenses this month</p>';
    return;
  }

  let cumulative = 0;
  const stops = [];
  const items = spending.map(([category, value], index) => {
    const color = categoryColors[index];
    const share = value / total * 100;
    const end = index === spending.length - 1 ? 100 : cumulative + share;
    stops.push(color + ' ' + cumulative + '% ' + end + '%');
    cumulative = end;
    return '<li><span><i style="background:' + color + '"></i>' + category + '</span><strong>' + format(value) + '</strong></li>';
  });
  const donut = '<div class="donut" style="--segments:conic-gradient(' + stops.join(',') + ')"><div><strong>' + format(total) + '</strong><small>Total expenses</small></div></div>';
  $('spending').innerHTML = donut + '<ul class="category-list">' + items.join('') + '</ul>';
}

function addButtonEvents(root) {
  root.querySelectorAll('.add').forEach(button => button.addEventListener('click', () => openEditor()));
}

function renderLedger(page, rows) {
  const query = $('search').value.trim().toLowerCase();
  const filter = $('filter-type').value;
  const filtered = page === 'transactions'
    ? rows.filter(row => (!filter || filter === row.type) && [row.note, row.category, row.date].join(' ').toLowerCase().includes(query))
    : rows;
  $('ledger-title').textContent = { overview: 'Recent transactions', transactions: 'All transactions', reports: 'Monthly transaction details' }[page];
  $('ledger-detail').textContent = monthDate.format(dateFromISO(month + '-01')) + ' · ' + filtered.length + (filtered.length === 1 ? ' entry' : ' entries');
  $('view-all').hidden = page !== 'overview';
  $('exports').hidden = page !== 'reports';
  $('filters').hidden = page !== 'transactions';
  const records = $('records');
  if (filtered.length === 0) {
    const title = rows.length ? 'No matching transactions' : 'No transactions this month';
    const detail = rows.length ? 'Try a different search or transaction type.' : 'Add an income or expense to start your household ledger.';
    const button = rows.length ? '' : '<button class="button secondary add">' + icon('plus') + ' Add a transaction</button>';
    records.innerHTML = '<div class="empty"><span>' + icon('ledger') + '</span><strong>' + title + '</strong><p>' + detail + '</p>' + button + '</div>';
    addButtonEvents(records);
    return;
  }

  records.innerHTML = '<div class="table-wrap"><table><thead><tr><th scope="col">Description</th><th scope="col">Category</th><th scope="col">Date</th><th scope="col">Amount</th><th scope="col" class="actions">Actions</th></tr></thead><tbody></tbody></table></div>';
  const body = records.querySelector('tbody');
  for (const entry of page === 'overview' ? filtered.slice(0, 6) : filtered) {
    const row = body.insertRow();
    row.insertCell().textContent = entry.note || entry.category;
    row.insertCell().textContent = entry.category;
    row.insertCell().textContent = shortDate.format(dateFromISO(entry.date));
    const amount = row.insertCell();
    amount.className = 'amount ' + entry.type;
    amount.textContent = (entry.type === 'income' ? '+' : '−') + format(entry.amount);
    const actions = row.insertCell();
    actions.className = 'actions';
    actions.innerHTML = '<button class="icon-button" aria-label="Edit transaction" title="Edit transaction">' + icon('edit') + '</button><button class="icon-button" aria-label="Delete transaction" title="Delete transaction">' + icon('trash') + '</button>';
    actions.children[0].addEventListener('click', () => openEditor(entry));
    actions.children[1].addEventListener('click', () => deleteEntry(entry));
  }
}

function render() {
  const page = pageName();
  const [title, description] = pages[page];
  $('page-title').textContent = title;
  $('page-description').textContent = description;
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const rows = monthlyEntries();
  renderSummary(rows);
  $('analytics').hidden = page === 'transactions';
  if (page !== 'transactions') {
    renderFlow(rows);
    renderSpending(rows);
  }
  renderLedger(page, rows);
}

function setCategories() {
  fields.category.replaceChildren(...categories[fields.type.value].map(category => new Option(category, category)));
}

function openEditor(entry) {
  editing = entry?.id ?? null;
  form.reset();
  $('form-title').textContent = entry ? 'Edit transaction' : 'Add transaction';
  $('form-error').hidden = true;
  fields.type.value = entry?.type ?? 'expense';
  fields.date.value = entry?.date ?? (localDate().startsWith(month) ? localDate() : month + '-01');
  setCategories();
  if (entry) {
    fields.amount.value = (entry.amount / 100).toFixed(2);
    fields.category.value = entry.category;
    fields.note.value = entry.note;
  }
  $('editor').showModal();
  fields.amount.focus();
}

function deleteEntry(entry) {
  if (!window.confirm('Delete ' + (entry.note || entry.category) + '?')) return;
  try {
    commit(rows => rows.filter(row => row.id !== entry.id));
    render();
    notify('Transaction deleted.');
  } catch {
    notify('The transaction could not be deleted. Browser storage may be unavailable.', true);
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const entry = {
    id: editing ?? crypto.randomUUID(),
    type: fields.type.value,
    amount: Math.round(Number(fields.amount.value) * 100),
    date: fields.date.value,
    category: fields.category.value,
    note: fields.note.value.trim(),
    created: Date.now(),
  };
  try {
    commit(rows => {
      if (!editing) return [...rows, entry];
      if (!rows.some(row => row.id === editing)) throw new Error('Entry removed');
      return rows.map(row => row.id === editing ? { ...entry, created: row.created } : row);
    });
  } catch (error) {
    $('form-error').textContent = error.message === 'Entry removed'
      ? 'This transaction was deleted in another tab.'
      : 'The transaction could not be saved. Browser storage may be unavailable.';
    $('form-error').hidden = false;
    return;
  }
  month = entry.date.slice(0, 7);
  monthInput.value = month;
  $('search').value = '';
  $('filter-type').value = '';
  $('editor').close();
  render();
  notify(editing ? 'Transaction updated.' : 'Transaction added.');
});

$('exports').addEventListener('click', async event => {
  const button = event.target.closest('button[data-format]');
  if (!button) return;
  const type = button.dataset.format;
  const rows = monthlyEntries().reverse();
  const report = {
    month,
    title: monthDate.format(dateFromISO(month + '-01')),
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
fields.type.addEventListener('change', setCategories);
form.querySelectorAll('.close').forEach(button => button.addEventListener('click', () => $('editor').close()));
$('search').addEventListener('input', () => renderLedger('transactions', monthlyEntries()));
$('filter-type').addEventListener('change', () => renderLedger('transactions', monthlyEntries()));
window.addEventListener('hashchange', render);
window.addEventListener('storage', event => {
  if (event.key !== key && event.key !== null) return;
  refreshEntries();
  render();
});
addButtonEvents(document);
refreshEntries();
render();
