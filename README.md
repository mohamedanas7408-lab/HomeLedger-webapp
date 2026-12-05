# HomeLedger

HomeLedger tracks income and expenses in rupees. Use **தமிழ்** or **English** on the sign-in page or in the app header to change the display language.

## Run locally

From the HomeLedger project folder, run the following commands in PowerShell.

```powershell
Set-Location dist
python -m http.server 8000 --bind 127.0.0.1
```

Open `http://127.0.0.1:8000/` in your browser and create an account or sign in. HomeLedger stores accounts, transactions, and receipts in the browser for that app address.

## Choose a ledger

- **Home** keeps the household ledger and includes optional quantities. It supports one income entry per month.
- **Office** uses Office Income and Office Expense categories.
- **Property** uses Rental Income and Property Expense categories.

For Office or Property, select **Add subcategory** to create a named account. Use the **Subcategory** dropdown to switch between accounts. Each account has its own transactions, custom categories, and reports. Entries from before subcategories were added are available under **Default account**.

## Record a transaction

1. Choose the ledger and, for Office or Property, the subcategory.
2. Open the add-transaction form. Choose the type and category, then enter the amount and date. New entries fill in the current local time, which you can edit.
3. In Home, enter a quantity and select its unit if needed. See [Categories and quantity units](CATEGORIES-AND-UNITS.md).
4. Optionally attach one or more receipt images or PDFs. The scanner checks the first selected image for a total and date. Review the results and fill in any missing fields before saving. The attachments are saved together as a receipt PDF.

After deleting a transaction, select **Undo** within 15 seconds to restore it along with its receipt.

## Maintenance reports

1. Select **Property → Maintenance Reports** and choose **House 1**, **House 2**, or **House 3**.
2. Select **New Maintenance Report**. Enter the issue, what to do next, and the status. You can attach a photo and add a repair cost once you know it.
3. Select **Open report** from that house's list to edit the details or change the status.

Use **Link existing paid expense** to associate a saved Property expense with a report. To enter a new payment, choose **Record paid expense** from the report list, enter the actual amount paid, then save it under **Repairs & Maintenance**. The payment goes into that house's Property subcategory. Reports and repair estimates stay separate from monthly expense totals.

## Reports and today's spending

- Open **Monthly reports** and select a month to review the active account. Download the report as PDF, CSV, or Excel.
- Select **Receipt PDF** in a report row to download its receipt. The monthly PDF download also includes the saved receipt pages.
- Open **Today's spending** to see today's expenses for the active account. When HomeLedger is installed from an HTTPS site, its phone home-screen icon opens this view.
