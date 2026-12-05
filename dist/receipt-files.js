'use strict';

let receiptDatabase;
function openReceiptDatabase() {
  receiptDatabase ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('homeledger-receipts', 2);
    request.onupgradeneeded = () => {
      const stores = request.result.objectStoreNames;
      if (!stores.contains('pdfs')) request.result.createObjectStore('pdfs');
      if (!stores.contains('maintenance-photos')) request.result.createObjectStore('maintenance-photos');
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        receiptDatabase = undefined;
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  }).catch(error => {
    receiptDatabase = undefined;
    throw error;
  });
  return receiptDatabase;
}

async function receiptStorage(mode, operation, storeName = 'pdfs') {
  const database = await openReceiptDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    const request = operation(transaction.objectStore(storeName));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? new Error('Receipt storage failed'));
  });
}

function readReceipt(id) {
  return receiptStorage('readonly', store => store.get(id));
}

function saveReceipt(id, pdf) {
  return receiptStorage('readwrite', store => store.add(pdf, id));
}

function deleteReceipt(id) {
  return receiptStorage('readwrite', store => store.delete(id));
}

let receiptPdfLibrary;
async function receiptPdfDocument() {
  receiptPdfLibrary ??= loadReceiptScript('pdf/pdf-lib.min.js').catch(error => {
    receiptPdfLibrary = undefined;
    throw error;
  });
  await receiptPdfLibrary;
  return window.PDFLib.PDFDocument;
}

function isPdfReceipt(file) {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

async function appendReceiptPages(document, blob, PDFDocument) {
  const source = await PDFDocument.load(await blob.arrayBuffer());
  const pages = await document.copyPages(source, source.getPageIndices());
  for (const page of pages) document.addPage(page);
}

async function receiptFilesPdf(files, previousReceipt) {
  const PDFDocument = await receiptPdfDocument();
  const pdf = await PDFDocument.create();
  if (previousReceipt) {
    const previous = await readReceipt(previousReceipt);
    if (!previous) throw new Error('Saved receipt could not be loaded');
    await appendReceiptPages(pdf, previous, PDFDocument);
  }
  for (const file of files) {
    try {
      if (isPdfReceipt(file)) {
        await appendReceiptPages(pdf, file, PDFDocument);
      } else {
        const image = await receiptImage(file, 'image/jpeg');
        const photograph = await pdf.embedJpg(await image.arrayBuffer());
        const page = pdf.addPage(photograph.width > photograph.height ? [842, 595] : [595, 842]);
        const width = page.getWidth();
        const height = page.getHeight();
        const size = photograph.scaleToFit(width - 36, height - 36);
        page.drawImage(photograph, { ...size, x: (width - size.width) / 2, y: (height - size.height) / 2 });
      }
    } catch (error) {
      throw new Error('Receipt file could not be opened', { cause: error });
    }
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

async function monthlyPdfWithReceipts(report) {
  const summary = await monthlyPdf(report);
  const receipts = report.rows.filter(row => row.receipt);
  if (!receipts.length) return summary;
  const PDFDocument = await receiptPdfDocument();
  const pdf = await PDFDocument.load(await summary.arrayBuffer());
  for (const row of receipts) {
    const receipt = await readReceipt(row.receipt);
    if (!receipt) throw new Error('Saved receipt could not be loaded');
    await appendReceiptPages(pdf, receipt, PDFDocument);
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}
