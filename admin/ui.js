'use strict';

const routes = {
  '/super-admin': 'Customers',
  '/super-admin/customers': 'Customers',
  '/super-admin/admin-access': 'Admin Access',
  '/super-admin/activity-log': 'Activity Log',
};
let screen;
const byId = id => document.getElementById(id);
const statusLine = byId('admin-status');
const errorLine = byId('admin-error');
const retry = byId('admin-retry');
const results = byId('admin-results');
const filters = byId('customer-filters');
const dialog = byId('confirm-status');
const confirmError = byId('confirm-error');
const confirmSubmit = byId('confirm-submit');
const confirmCancel = byId('confirm-cancel');
const detailsDialog = byId('customer-details');
const detailsContent = byId('customer-details-content');
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
let pendingChange;
let loadVersion = 0;
let leaving = false;
const signInPage = '/?super-admin=1';
const signOutPath = '/api/super-admin/signout';
const menuLinks = document.querySelectorAll('.admin-nav a');

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

async function request(path, data) {
  const options = data === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
  const response = await fetch(path, { ...options, cache: 'no-store' });
  if ([401, 403].includes(response.status)) {
    results.replaceChildren();
    if (dialog.open) dialog.close();
    leaving = true;
    location.replace(signInPage);
    throw new Error('Your Super Admin session ended.');
  }
  const payload = await response.json().catch(() => null);
  if (!payload || typeof payload !== 'object') {
    throw new Error('HomeLedger returned an incomplete response. Reload this page and try again.');
  }
  if (!response.ok) throw new Error(payload.error || 'Could not complete the request.');
  return payload;
}

function table(headers, rows, className = 'admin-table') {
  const wrapper = node('div', undefined, 'table-wrap');
  wrapper.tabIndex = 0;
  wrapper.setAttribute('role', 'region');
  wrapper.setAttribute('aria-label', screen);
  const element = node('table', undefined, className);
  const head = element.createTHead().insertRow();
  for (const title of headers) {
    const cell = node('th', title);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = element.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) {
      const cell = row.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
    }
  }
  wrapper.append(element);
  return wrapper;
}

const stateLabel = status => status === 'active' ? 'Active' : 'Suspended';

let detailsVersion = 0;
async function showCustomerDetails(id) {
  const version = ++detailsVersion;
  detailsContent.replaceChildren(node('p', 'Loading…', 'admin-status'));
  detailsDialog.showModal();
  try {
    const path = '/api/super-admin/customers/' + id;
    const customer = await request(path);
    if (!detailsDialog.open || version !== detailsVersion) return;
    const profile = node('dl', undefined, 'admin-account');
    const profileHeader = node('div', undefined, 'admin-customer-profile');
    if (customer.hasAvatar) {
      const avatar = node('img', undefined, 'admin-customer-avatar');
      avatar.alt = 'Profile photo';
      avatar.src = path + '/avatar';
      profileHeader.append(avatar);
    }
    profileHeader.append(profile);
    const timestamp = value => value ? timeFormat.format(new Date(value)) : '—';
    for (const [label, value] of [
      ['Name', customer.name], ['Email', customer.email], ['Workspace', customer.workspace],
      ['Workspace ID', customer.id], ['Joined', timestamp(customer.joinedAt)],
      ['Last sign-in', timestamp(customer.lastSignInAt)], ['Account status', stateLabel(customer.status)],
    ]) {
      profile.append(node('dt', label), node('dd', value ?? '—'));
    }
    const history = node('section', undefined, 'admin-customer-history');
    history.append(node('h3', 'Status history'));
    if (customer.activity.length) {
      const list = node('ul');
      for (const event of customer.activity) {
        list.append(node('li', stateLabel(event.previousStatus) + ' → ' + stateLabel(event.newStatus)
          + ' · ' + timestamp(event.timestamp) + ' · ' + event.admin));
      }
      history.append(list);
    } else {
      history.append(node('p', 'No status changes recorded.', 'admin-status'));
    }
    detailsContent.replaceChildren(profileHeader, history);
  } catch (error) {
    if (detailsDialog.open && version === detailsVersion) {
      detailsContent.replaceChildren(node('p', error.message, 'error'));
    }
  }
}

byId('customer-details-close').addEventListener('click', () => detailsDialog.close());

function customerRows(customers) {
  return customers.map(customer => {
    const suspend = customer.status === 'active';
    const action = suspend ? 'Suspend' : 'Reactivate';
    const button = node('button', action, 'button secondary');
    button.type = 'button';
    button.setAttribute('aria-label', action + ' ' + customer.email);
    button.addEventListener('click', () => {
      pendingChange = { customer, status: suspend ? 'suspended' : 'active' };
      byId('confirm-title').textContent = action + ' customer';
      byId('confirm-description').textContent = suspend
        ? customer.email + ' will be signed out immediately. Their saved data will be preserved.'
        : customer.email + ' will be able to sign in again.';
      confirmError.hidden = true;
      confirmSubmit.textContent = action;
      dialog.showModal();
    });
    const view = node('button', 'View details', 'button secondary');
    view.type = 'button';
    view.setAttribute('aria-label', 'View details for ' + customer.email);
    view.addEventListener('click', () => showCustomerDetails(customer.id));
    const actions = node('div', undefined, 'admin-row-actions');
    actions.append(view, button);
    const identity = node('div', undefined, 'admin-customer-identity');
    if (customer.name) identity.append(node('strong', customer.name));
    identity.append(node('span', customer.email));
    return [identity, customer.workspace, customer.joinedAt && dateFormat.format(new Date(customer.joinedAt)),
      customer.lastSignInAt && timeFormat.format(new Date(customer.lastSignInAt)),
      node('span', stateLabel(customer.status), 'admin-badge ' + customer.status), actions];
  });
}

async function load() {
  const version = ++loadVersion;
  statusLine.hidden = false;
  statusLine.textContent = 'Loading…';
  errorLine.hidden = retry.hidden = true;
  results.replaceChildren();
  try {
    let content;
    let emptyMessage;
    if (screen === 'Customers') {
      const search = new URLSearchParams(new FormData(filters));
      const customers = await request('/api/super-admin/customers?' + search);
      if (customers.length) {
        content = table(['Customer', 'Workspace', 'Joined', 'Last sign-in', 'Status', 'Actions'],
          customerRows(customers), 'admin-table admin-customers');
      }
      emptyMessage = 'No customers match your filters.';
    } else if (screen === 'Activity Log') {
      const events = await request('/api/super-admin/activity');
      if (events.length) {
        content = table(['Timestamp', 'Super Admin', 'Customer', 'Previous status', 'New status'],
          events.map(event => [timeFormat.format(new Date(event.timestamp)), event.admin, event.customer,
            stateLabel(event.previousStatus), stateLabel(event.newStatus)]));
      }
      emptyMessage = 'No account status changes have been recorded.';
    } else {
      const account = await request('/api/super-admin/access');
      content = node('dl', undefined, 'admin-account');
      content.append(node('dt', 'Signed in as'), node('dd', account.email), node('dt', 'Role'), node('dd', account.role));
    }
    if (version !== loadVersion) return;
    statusLine.hidden = Boolean(content);
    statusLine.textContent = content ? '' : emptyMessage;
    if (content) results.replaceChildren(content);
  } catch (error) {
    if (version !== loadVersion) return;
    statusLine.hidden = true;
    errorLine.textContent = error.message;
    errorLine.hidden = retry.hidden = false;
  }
}

function showScreen() {
  screen = routes[location.pathname];
  byId('admin-title').textContent = screen;
  document.title = screen + ' | HomeLedger Super Admin';
  for (const link of menuLinks) {
    if (routes[new URL(link.href).pathname] === screen) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  filters.hidden = screen !== 'Customers';
  load();
}

for (const link of [...menuLinks, document.querySelector('.admin-header .brand')]) {
  link.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey
        || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.href === location.href) return;
    history.pushState(null, '', link.href);
    showScreen();
  });
}
window.addEventListener('popstate', () => {
  if (!leaving) showScreen();
});
window.addEventListener('pagehide', () => {
  if (leaving) return;
  leaving = true;
  document.body.hidden = true;
  if (!navigator.sendBeacon?.(signOutPath)) {
    fetch(signOutPath, { method: 'POST', keepalive: true }).catch(() => {});
  }
});
window.addEventListener('pageshow', event => {
  if (event.persisted) location.replace(signInPage);
});

filters.addEventListener('submit', event => { event.preventDefault(); load(); });
filters.elements.status.addEventListener('change', load);
retry.addEventListener('click', load);
confirmCancel.addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', event => { if (confirmSubmit.disabled) event.preventDefault(); });
byId('confirm-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!pendingChange || confirmSubmit.disabled) return;
  confirmSubmit.disabled = confirmCancel.disabled = true;
  confirmError.hidden = true;
  const { customer, status } = pendingChange;
  try {
    await request('/api/super-admin/customers/' + customer.id + '/status', { status, expectedStatus: customer.status });
    dialog.close();
    await load();
  } catch (error) {
    confirmError.textContent = error.message;
    confirmError.hidden = false;
    if (dialog.open) load();
  } finally {
    confirmSubmit.disabled = confirmCancel.disabled = false;
  }
});

byId('admin-sign-out').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await request(signOutPath, {});
    leaving = true;
    document.body.hidden = true;
    location.replace(signInPage);
  } catch (error) {
    errorLine.textContent = error.message;
    errorLine.hidden = false;
    button.disabled = false;
  }
});

showScreen();
