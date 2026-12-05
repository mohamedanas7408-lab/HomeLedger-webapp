'use strict';

function receiptDetails(text) {
  const lines = text.split(/\r?\n/);
  const totals = lines.flatMap((line, index) => {
    const label = line.match(/^\s*(grand\s+total|net\s+(?:total|amount|payable)|(?:total\s+)?(?:amount\s+)?(?:due|payable)|(?:bill\s+)?total(?:\s+amount)?|மொத்தம்|செலுத்த வேண்டிய தொகை)\s*(?:\(\s*(?:₹|Rs\.?|INR)\s*\))?\s*[:=–-]?\s*(.*)$/iu);
    if (!label) return [];
    const match = (label[2] || lines[index + 1] || '').match(/^\s*(?:₹|Rs\.?|INR)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(?:₹|Rs\.?|INR|\/-)?\s*$/iu);
    if (!match) return [];
    const amount = Number(match[1].replaceAll(',', ''));
    return amount > 0 && amount <= 999999999.99
      ? [{ amount, priority: /^(?:(?:bill\s+)?total(?:\s+amount)?|மொத்தம்)$/iu.test(label[1]) ? 0 : 1 }]
      : [];
  });
  totals.sort((a, b) => b.priority - a.priority);
  const bestTotals = totals.filter(total => total.priority === totals[0].priority);
  const amount = bestTotals.every(total => total.amount === bestTotals[0]?.amount) ? bestTotals[0]?.amount : undefined;

  const datedLines = lines.filter(line => /\bdate\b|தேதி/iu.test(line));
  let date;
  for (const line of datedLines.length ? datedLines : lines) {
    const iso = line.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    const local = line.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/);
    if (!iso && !local) continue;
    const [year, month, day] = iso ? iso.slice(1) : [local[3].padStart(4, '20'), local[2], local[1]];
    if (Number(year) < 1900) continue;
    const candidate = [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-');
    const parsed = new Date(candidate + 'T00:00:00Z');
    if (!Number.isNaN(+parsed) && parsed.toISOString().slice(0, 10) === candidate) {
      date = candidate;
      break;
    }
  }
  return { amount, date };
}

function loadReceiptScript(path) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL(path, document.baseURI).href;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error('Could not load receipt scanner'));
    };
    document.head.append(script);
  });
}

let receiptLibrary;
function loadReceiptLibrary() {
  receiptLibrary ??= Promise.all([
    window.Tesseract || loadReceiptScript('ocr/tesseract.min.js'),
    window.homeLedgerOcrAssets || loadReceiptScript('ocr/assets.js'),
  ]).catch(error => {
    receiptLibrary = undefined;
    throw error;
  });
  return receiptLibrary;
}

async function receiptImage(file, type = 'image/png') {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not decode photo')), type, 0.90);
    });
  } finally {
    bitmap.close();
  }
}

async function scanReceipt(file) {
  let image;
  try {
    image = await receiptImage(file);
  } catch (error) {
    throw new Error('Unsupported receipt image', { cause: error });
  }
  await loadReceiptLibrary();
  const assets = window.homeLedgerOcrAssets;
  const decode = asset => Uint8Array.from(atob(asset), character => character.charCodeAt(0));
  // Serve the models inside the worker so even file:// pages can scan offline.
  const modelPath = 'https://homeledger.invalid/ocr';
  const models = {
    [modelPath + '/eng.traineddata.gz']: assets.eng,
    [modelPath + '/tam.traineddata.gz']: assets.tam,
  };
  const bundledModels = `
    self.fetch = async url => {
      const model = (${JSON.stringify(models)})[url];
      if (!model) throw new Error('Unknown OCR resource');
      return new Response(Uint8Array.from(atob(model), character => character.charCodeAt(0)));
    };
  `;
  const workerSource = new Blob(
    [bundledModels, decode(assets.core), '\n', decode(assets.worker)],
    { type: 'text/javascript' }
  );
  const workerPath = URL.createObjectURL(workerSource);
  let worker;
  try {
    worker = await window.Tesseract.createWorker('eng+tam', window.Tesseract.OEM.LSTM_ONLY, {
      workerPath,
      langPath: modelPath,
      workerBlobURL: false,
      cacheMethod: 'none',
      errorHandler: () => {},
    });
    const { data: { text } } = await worker.recognize(image);
    return receiptDetails(text);
  } finally {
    try {
      await worker?.terminate();
    } finally {
      URL.revokeObjectURL(workerPath);
    }
  }
}
