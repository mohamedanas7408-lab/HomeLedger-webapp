'use strict';

const reportColumns = ['Date', 'Type', 'Category', 'Description', 'Amount (INR)', 'Time', 'Quantity', 'Unit'];
const reportEncoder = new TextEncoder();
const reportMoney = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function reportTotals(report) {
  const { income, expense } = report.totals;
  return [[t('Total income'), income], [t('Total expenses'), expense], [t('Net balance'), income - expense]];
}

function reportEntry(row, report) {
  const type = report.types?.[row.type] ?? (row.type === 'income' ? 'Income' : 'Expense');
  return [row.date, row.section || t(type), t(row.category), row.note, row.amount / 100, row.time ?? '',
    row.weight ?? '', row.weight == null ? '' : entryQuantityUnit(row)];
}

function csvCell(value, index) {
  if (typeof value === 'number') return index === 6 ? String(value) : value.toFixed(2);
  const safe = /^[\s\uFEFF]*[=+@-]/.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function monthlyCsv(report) {
  const lines = [
    reportColumns.map(label => t(label)),
    ...report.rows.map(row => reportEntry(row, report)),
    [],
    ...reportTotals(report).map(([label, value]) => ['', label, '', '', value / 100]),
    [],
    ['', t('Expense category'), '', '', t('Amount (INR)')],
    ...report.spending.map(([label, value]) => ['', t(label), '', '', value / 100]),
  ];
  return new Blob(['\uFEFF', lines.map(line => line.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

function xmlText(value) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\r', '&#13;');
}

const spreadsheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationshipNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xmlDeclaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function spreadsheetSheet(rows, widths, headings, { dateColumn = false, filter = false } = {}) {
  const columns = widths.map((width, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + width + '" customWidth="1"/>').join('');
  const contents = rows.map((row, i) => {
    const cells = row.map((value, j) => {
      const ref = String.fromCharCode(65 + j) + (i + 1);
      if (typeof value === 'number') return '<c r="' + ref + '"' + (dateColumn && j === 6 ? '' : ' s="2"') + '><v>' + value + '</v></c>';
      if (dateColumn && i > 0 && j === 0) {
        const serial = Date.parse(value + 'T00:00:00Z') / 86400000 + 25569;
        const corrected = serial < 61 ? serial - 1 : serial;
        return '<c r="' + ref + '" s="3"><v>' + corrected + '</v></c>';
      }
      const style = headings.includes(i) ? ' s="1"' : '';
      return '<c r="' + ref + '" t="inlineStr"' + style + '><is><t xml:space="preserve">' + xmlText(value) + '</t></is></c>';
    }).join('');
    return '<row r="' + (i + 1) + '">' + cells + '</row>';
  }).join('');
  const views = filter ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
  const autoFilter = filter && rows.length > 1 ? '<autoFilter ref="A1:' + String.fromCharCode(64 + widths.length) + rows.length + '"/>' : '';
  return '<worksheet xmlns="' + spreadsheetNS + '">' + views + '<cols>' + columns + '</cols><sheetData>' + contents + '</sheetData>' + autoFilter + '</worksheet>';
}

// XLSX is a ZIP of XML parts. Store the small parts without compression.
function storedZip(files) {
  const local = [];
  const directory = [];
  let position = 0;
  let directorySize = 0;
  for (const [path, contents] of Object.entries(files)) {
    const name = reportEncoder.encode(path);
    const data = reportEncoder.encode(xmlDeclaration + contents);
    const checksum = zipCrc32(data);
    const file = zipHeader(30, 0x04034b50);
    file.setUint16(4, 20, true);
    file.setUint16(12, 33, true);
    file.setUint32(14, checksum, true);
    file.setUint32(18, data.length, true);
    file.setUint32(22, data.length, true);
    file.setUint16(26, name.length, true);
    local.push(file.buffer, name, data);

    const record = zipHeader(46, 0x02014b50);
    record.setUint16(4, 20, true);
    record.setUint16(6, 20, true);
    record.setUint16(14, 33, true);
    record.setUint32(16, checksum, true);
    record.setUint32(20, data.length, true);
    record.setUint32(24, data.length, true);
    record.setUint16(28, name.length, true);
    record.setUint32(42, position, true);
    directory.push(record.buffer, name);

    position += file.byteLength + name.length + data.length;
    directorySize += record.byteLength + name.length;
  }
  const end = zipHeader(22, 0x06054b50);
  const count = directory.length / 2;
  end.setUint16(8, count, true);
  end.setUint16(10, count, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, position, true);
  return new Blob([...local, ...directory, end.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function zipHeader(length, signature) {
  const header = new DataView(new ArrayBuffer(length));
  header.setUint32(0, signature, true);
  return header;
}

function zipCrc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function monthlyExcel(report) {
  const packageNS = 'http://schemas.openxmlformats.org/package/2006';
  const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const parts = {
    '/xl/workbook.xml': workbookType + '.sheet.main+xml',
    '/xl/styles.xml': workbookType + '.styles+xml',
    '/xl/worksheets/sheet1.xml': workbookType + '.worksheet+xml',
    '/xl/worksheets/sheet2.xml': workbookType + '.worksheet+xml',
  };
  const types = Object.entries(parts).map(([name, type]) => '<Override PartName="' + name + '" ContentType="' + type + '"/>').join('');
  const relationships = [
    ['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', 'worksheets/sheet2.xml'], ['rId3', 'styles', 'styles.xml'],
  ].map(([id, type, target]) => '<Relationship Id="' + id + '" Type="' + relationshipNS + '/' + type + '" Target="' + target + '"/>').join('');
  const summary = [
    [t('HomeLedger monthly report'), report.title],
    [],
    [t('Summary'), t('Amount (INR)')],
    ...reportTotals(report).map(([label, value]) => [label, value / 100]),
    [],
    [t('Expense category'), t('Amount (INR)')],
    ...report.spending.map(([label, value]) => [t(label), value / 100]),
  ];

  return storedZip({
    '[Content_Types].xml': '<Types xmlns="' + packageNS + '/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' + types + '</Types>',
    '_rels/.rels': '<Relationships xmlns="' + packageNS + '/relationships"><Relationship Id="rId1" Type="' + relationshipNS + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<workbook xmlns="' + spreadsheetNS + '" xmlns:r="' + relationshipNS + '"><bookViews><workbookView/></bookViews><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/><sheet name="Transactions" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="' + packageNS + '/relationships">' + relationships + '</Relationships>',
    'xl/styles.xml': '<styleSheet xmlns="' + spreadsheetNS + '"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0EAFB"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml': spreadsheetSheet(summary, [36, 24], [0, 2, 7]),
    'xl/worksheets/sheet2.xml': spreadsheetSheet([reportColumns.map(label => t(label)), ...report.rows.map(row => reportEntry(row, report))], [14, 19, 28, 58, 19, 12, 17, 12], [0], { dateColumn: true, filter: true }),
  });
}

const pdfSize = { width: 595, height: 842, margin: 38 };
const pdfColors = { ink: '#211a35', muted: '#655d78', purple: '#5939c4', pale: '#f3eefc', line: '#e9e4f3' };

function canvasText(ctx, value, x, y, { size = 10, bold = false, color = pdfColors.ink, align = 'left' } = {}) {
  ctx.font = (bold ? '700 ' : '400 ') + size + 'px system-ui, sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(value, x, y);
}

function wrapPdfText(ctx, value, maxWidth, size = 9) {
  ctx.font = '400 ' + size + 'px system-ui, sans-serif';
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
  return value.split(/\r\n|\n|\r/).flatMap(paragraph => {
    const units = segmenter ? Array.from(segmenter.segment(paragraph), item => item.segment) : Array.from(paragraph);
    const lines = [];
    let current = '';
    for (const unit of units) {
      if (current && ctx.measureText(current + unit).width > maxWidth) {
        lines.push(current);
        current = '';
      }
      current += unit;
    }
    return [...lines, current];
  });
}

function pdfPageImage(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PDF page could not be rendered')), 'image/jpeg', 0.94);
  });
}

async function maintenancePdf(reports) {
  const { width, height, margin } = pdfSize;
  const contentWidth = width - 2 * margin;
  const bottom = height - margin - 20;
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  const images = [];
  let cursor;

  function startPage() {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = pdfColors.purple;
    ctx.fillRect(0, 0, width, 5);
    canvasText(ctx, 'HomeLedger', margin, 44, { size: 12, bold: true, color: pdfColors.purple });
    canvasText(ctx, t('Maintenance Report'), margin, 75, { size: 24, bold: true });
    canvasText(ctx, t('Page') + ' ' + (images.length + 1), width - margin, height - 26, { align: 'right' });
    cursor = 108;
  }

  async function makeRoom(space) {
    if (cursor + space <= bottom) return;
    images.push(await pdfPageImage(canvas));
    startPage();
  }

  for await (const { fields, photo } of reports) {
    startPage();
    for (const [label, value] of fields) {
      await makeRoom(32);
      canvasText(ctx, t(label), margin, cursor, { size: 11, bold: true, color: pdfColors.purple });
      cursor += 16;
      for (const line of wrapPdfText(ctx, value, contentWidth, 11)) {
        await makeRoom(15);
        canvasText(ctx, line, margin, cursor, { size: 11 });
        cursor += 15;
      }
      cursor += 12;
    }
    if (photo) {
      const bitmap = await createImageBitmap(photo);
      try {
        const scale = Math.min(contentWidth / bitmap.width, (bottom - 128) / bitmap.height, 1);
        const photoHeight = bitmap.height * scale;
        await makeRoom(photoHeight + 20);
        canvasText(ctx, t('Maintenance photo'), margin, cursor, { size: 11, bold: true, color: pdfColors.purple });
        ctx.drawImage(bitmap, margin, cursor + 14, bitmap.width * scale, photoHeight);
      } finally {
        bitmap.close();
      }
    }
    images.push(await pdfPageImage(canvas));
  }
  return imagePdf(images, canvas.width, canvas.height);
}

async function monthlyPdf(report) {
  const { width, height, margin } = pdfSize;
  const right = width - margin;
  const contentWidth = width - 2 * margin;
  const canvas = document.createElement('canvas');
  const scale = 2;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.textBaseline = 'alphabetic';
  const images = [];
  let cursor;

  function pageHeader() {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = pdfColors.purple;
    ctx.fillRect(0, 0, width, 5);
    canvasText(ctx, 'HomeLedger', margin, 44, { size: 12, bold: true, color: pdfColors.purple });
    canvasText(ctx, t('Monthly report'), margin, 75, { size: 26, bold: true });
    canvasText(ctx, report.title + '  ·  ' + t('Indian rupees (INR)'), margin, 95, { color: pdfColors.muted });
    cursor = 119;
  }

  async function finishPage() {
    ctx.fillStyle = pdfColors.line;
    ctx.fillRect(margin, height - 42, contentWidth, 1);
    canvasText(ctx, 'HomeLedger  ·  ' + report.title, margin, height - 26, { size: 9, color: pdfColors.muted });
    canvasText(ctx, t('Page') + ' ' + (images.length + 1), right, height - 26, { size: 9, align: 'right', color: pdfColors.muted });
    images.push(await pdfPageImage(canvas));
  }

  function ledgerHeader() {
    canvasText(ctx, t('Transactions'), margin, cursor + 12, { size: 13, bold: true });
    cursor += 21;
    ctx.fillStyle = pdfColors.pale;
    ctx.fillRect(margin, cursor, contentWidth, 24);
    const positions = [margin + 8, margin + 79, margin + 139, margin + 234, right - 8];
    reportColumns.slice(0, 5).map(label => t(label)).forEach((label, index) => {
      canvasText(ctx, label, positions[index], cursor + 15, { size: 9, bold: true, align: index === 4 ? 'right' : 'left' });
    });
    cursor += 24;
    return positions;
  }

  pageHeader();
  const cardWidth = (contentWidth - 16) / 3;
  reportTotals(report).forEach(([label, value], index) => {
    const x = margin + index * (cardWidth + 8);
    ctx.fillStyle = pdfColors.pale;
    ctx.fillRect(x, cursor, cardWidth, 54);
    canvasText(ctx, label, x + 9, cursor + 17, { color: pdfColors.muted });
    canvasText(ctx, reportMoney.format(value / 100), x + 9, cursor + 39, { size: 16, bold: true });
  });
  cursor += 76;
  canvasText(ctx, t('Spending by category'), margin, cursor + 12, { size: 13, bold: true });
  cursor += 23;

  if (!report.spending.length) {
    canvasText(ctx, t('No expenses this month'), margin, cursor + 11, { color: pdfColors.muted });
    cursor += 21;
  }
  for (const [label, value] of report.spending) {
    if (cursor + 22 > height - 52) {
      await finishPage();
      pageHeader();
      canvasText(ctx, t('Spending by category'), margin, cursor + 12, { size: 13, bold: true });
      cursor += 23;
    }
    canvasText(ctx, t(label), margin + 8, cursor + 14);
    canvasText(ctx, reportMoney.format(value / 100), right - 8, cursor + 14, { align: 'right' });
    cursor += 20;
  }
  cursor += 12;
  if (cursor + 70 > height - 52) {
    await finishPage();
    pageHeader();
  }
  let positions = ledgerHeader();
  if (!report.rows.length) canvasText(ctx, t('No transactions this month'), margin + 8, cursor + 17, { color: pdfColors.muted });

  for (const row of report.rows) {
    const [date, type, category, note, amount, time, quantity, unit] = reportEntry(row, report);
    const dateLines = time ? [date, time] : [date];
    const typeLines = wrapPdfText(ctx, type, positions[2] - positions[1] - 5);
    const categoryLines = wrapPdfText(ctx, category, positions[3] - positions[2] - 5);
    const noteLines = wrapPdfText(ctx, note, contentWidth - 346);
    if (quantity !== '') noteLines.push(quantity + ' ' + t(unit));
    const textColumns = [dateLines, typeLines, categoryLines, noteLines];
    const rowHeight = Math.max(22, ...textColumns.map(lines => lines.length * 13 + 8));
    if (cursor + rowHeight > height - 52) {
      await finishPage();
      pageHeader();
      positions = ledgerHeader();
    }
    textColumns.forEach((lines, column) => {
      lines.forEach((line, index) => canvasText(ctx, line, positions[column], cursor + 14 + index * 13, { size: 9 }));
    });
    canvasText(ctx, reportMoney.format(amount), positions[4], cursor + 14, { size: 9, align: 'right' });
    ctx.fillStyle = pdfColors.line;
    ctx.fillRect(margin, cursor + rowHeight, contentWidth, 1);
    cursor += rowHeight;
  }
  await finishPage();
  return imagePdf(images, canvas.width, canvas.height);
}

// Wrap the canvas pages in a PDF using JPEG image streams and byte-accurate offsets.
function imagePdf(images, imageWidth, imageHeight) {
  const { width, height } = pdfSize;
  const parts = [];
  const offsets = [0];
  let length = 0;
  function add(value) {
    const data = typeof value === 'string' ? reportEncoder.encode(value) : value;
    parts.push(data);
    length += data instanceof Blob ? data.size : data.byteLength;
  }
  function object(partsOfObject) {
    const id = offsets.length;
    offsets.push(length);
    add(id + ' 0 obj\n');
    for (const part of partsOfObject) add(part);
    add('\nendobj\n');
  }

  add('%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n');
  object(['<< /Type /Catalog /Pages 2 0 R >>']);
  const kids = images.map((_, index) => (3 + index * 3) + ' 0 R').join(' ');
  object(['<< /Type /Pages /Kids [' + kids + '] /Count ' + images.length + ' >>']);
  for (const image of images) {
    const pageId = offsets.length;
    object(['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + width + ' ' + height + '] /Resources << /XObject << /PageImage ' + (pageId + 1) + ' 0 R >> >> /Contents ' + (pageId + 2) + ' 0 R >>']);
    object(['<< /Type /XObject /Subtype /Image /Width ' + imageWidth + ' /Height ' + imageHeight + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + image.size + ' >>\nstream\n', image, '\nendstream']);
    const stream = 'q\n' + width + ' 0 0 ' + height + ' 0 0 cm\n/PageImage Do\nQ\n';
    object(['<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream']);
  }
  const xref = length;
  add('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
  for (const offset of offsets.slice(1)) add(String(offset).padStart(10, '0') + ' 00000 n \n');
  add('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return new Blob(parts, { type: 'application/pdf' });
}

async function downloadMonthlyReport(type, report) {
  const formats = { csv: monthlyCsv, pdf: monthlyPdfWithReceipts, xlsx: monthlyExcel };
  const blob = await formats[type](report);
  const ledger = { office: 'office', rental: 'property' }[report.ledger];
  const account = report.subcategory?.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  const filename = ['homeledger', ledger, account, report.month].filter(Boolean).join('-');
  downloadBlob(blob, filename + '.' + type);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const download = document.createElement('a');
  download.href = url;
  download.download = filename;
  document.body.append(download);
  download.click();
  download.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
