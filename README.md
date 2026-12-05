# HomeLedger

HomeLedger tracks income and expenses in rupees. Use **தமிழ்** or **English** on the sign-in page or in the app header to change the display language.

## Run locally

Install Node.js 24 or later. From the HomeLedger project folder, run this command in PowerShell.

```powershell
node server.cjs
```

Open `http://127.0.0.1:8000/` to create an account or sign in. Use the same hostname, port, and browser profile you previously used to keep access to its saved ledger and receipts. Set `PORT` before running the server to use a different port.

The server binds to localhost by default and creates or upgrades `data/homeledger.sqlite` on startup. Keep using your existing database path. If you already set `HOMELEDGER_DB`, use that same setting for the server and the setup command below. For HTTPS behind a reverse proxy, preserve the request host and set `HOMELEDGER_SECURE_COOKIE=1`.

### Existing customer accounts

- If you already created a Property server account, sign in with that account's email and password. If the old browser password was different, enter it in **Old browser password (if different)** on your first sign-in from that browser to reconnect your local ledger and receipts.
- If you only had a browser account, sign in with your old email and password from that same browser. HomeLedger verifies the old password locally, creates a server account, and retains the original browser storage keys. Later sign-ins use the server account.
- Names, workspace labels, and join dates for existing server accounts may be blank in the admin list because earlier versions did not collect them.

### Create the first Super Admin

1. Open PowerShell in this project folder. Choose a dedicated email that has not already been registered as a HomeLedger customer. Replace the example below with that email.
2. Run these commands. The password prompt is masked. Use a password with at least eight characters.

   ```powershell
   $env:HOMELEDGER_ADMIN_EMAIL = 'admin@example.com'
   $adminPassword = Read-Host 'New Super Admin password' -AsSecureString
   $env:HOMELEDGER_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $adminPassword).Password
   try { node server.cjs setup-super-admin }
   finally { Remove-Item Env:HOMELEDGER_ADMIN_PASSWORD, Env:HOMELEDGER_ADMIN_EMAIL }
   ```

3. Start or restart the server with `node server.cjs`. Press **Ctrl+A** on the HomeLedger sign-in page to open Super Admin sign-in, then enter the new credentials. HomeLedger opens `/super-admin`. Customer accounts use `/app`.

Each area has its own session and sign-out.

Suspension revokes the customer's server sessions and leaves saved records intact. After reactivation, the customer signs in again. The panel shows account details and status history. Cash ledgers and receipt files already stored on a device remain in its browser storage.

Run `node --test test/super-admin.test.cjs` to check role boundaries, suspension and reactivation, and audit rollback using a temporary database.

## Choose a ledger

- **Home** keeps the household ledger and includes optional quantities. It supports one income entry per month.
- **Office** uses Office Income and Office Expense categories.
- **Rental Property** uses Rental Income and Property Expense categories.

For Office or Rental Property, select **Add subcategory** to create a named account. Use the **Subcategory** dropdown to switch between accounts. Each account has its own transactions, custom categories, and reports. Entries from before subcategories were added are available under **Default account**.

## Record a transaction

1. Choose the ledger and, for Office or Property, the subcategory.
2. Open the add-transaction form. Choose the type and category, then enter the amount and date. New entries fill in the current local time, which you can edit.
3. In Home, enter a quantity and select its unit if needed. See [Categories and quantity units](CATEGORIES-AND-UNITS.md).
4. Optionally attach one or more receipt images or PDFs. The scanner checks the first selected image for a total and date. Review the results and fill in any missing fields before saving. The attachments are saved together as a receipt PDF.

After deleting a transaction, select **Undo** within 15 seconds to restore it along with its receipt.

## Property management

Select **Rental Property → Property management**. Add a property, then add units by entering their block, floor, and unit code. Create a lease for a unit and change its status from **Draft** to **Active** to issue monthly rent bills and record deposits.

Use **Record payment** on a bill to enter a full or partial rent payment. The property page shows billed rent, collections, outstanding rent, and deposits held. Use **Record deposit event** to enter deposit receipts and refunds.

Open **Leases** and select **Add agreement image** on a saved lease. Use **View agreement** or **Replace agreement image** after uploading. In **Account profile**, choose a profile photo and select **Save**. Both accept JPG, PNG, and WebP images up to 5 MB.

Property management uses the same server sign-in as the rest of HomeLedger.

If you used Property management before the server was introduced, select **Import browser property records** before adding properties on the server. The import validates and reconciles the existing properties, leases, bills, payments, and deposits, and keeps the browser copy. The server stores new Property management records in its SQLite database.

Existing Home, Office, and Property cash transactions, receipts, and monthly reports still use browser storage. Rent payments entered in Property management appear in its collections and payment history without creating a cash transaction.

## Maintenance reports

1. Select **Rental Property → Property management**. Open **Maintenance Reports** and choose the property for the report.
2. Select **New Maintenance Report**. Enter the issue, what to do next, and the status. You can attach a photo and add a repair cost once you know it.
3. Select **Open report** from that house's list to edit the details or change the status.

Use **Link existing paid expense** to associate a saved Property expense with a report. To enter a new payment, choose **Record paid expense** from the report list, enter the actual amount paid, then save it under **Repairs & Maintenance**. The payment goes into that house's Property subcategory. Reports and repair estimates stay separate from monthly expense totals.

## Reports and today's spending

- Open **Monthly reports** and select a month to review the active account. Download the report as PDF, CSV, or Excel.
- Select **Receipt PDF** in a report row to download its receipt. The monthly PDF download also includes the saved receipt pages.
- Open **Today's spending** to see today's expenses for the active account. When HomeLedger is installed from an HTTPS site, its phone home-screen icon opens this view.
