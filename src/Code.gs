/**
 * Backend Web App and append-only ledger writer for vhod-drive-ledger.
 * Aligns strictly with transaction.schema.json and the 12-column Transactions tab.
 */

/* global getI18nBg, getI18nEn */

const TIME_ZONE_ = 'Europe/Sofia';
const PERIOD_REGEX_ = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const TX_ID_REGEX_ = /^TX-[0-9]{8}-[A-Z0-9]{4,8}$/;
const PNG_DATA_URL_REGEX_ = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/;
const RAW_BASE64_REGEX_ = /^[A-Za-z0-9+/=\s]+$/;

function getManifest_() {
  const props = PropertiesService.getScriptProperties();
  const manifestFileId = props.getProperty('MANIFEST_FILE_ID');
  if (!manifestFileId) {
    throw new Error('Missing MANIFEST_FILE_ID in Script Properties. Run bootstrapBuilding() first.');
  }
  const raw = DriveApp.getFileById(manifestFileId).getBlob().getDataAsString('UTF-8');
  return JSON.parse(raw);
}

function escapeHtml_(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeFilenamePart_(value) {
  const cleaned = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.substring(0, 60) || 'unknown';
}

function generateTxId_(now) {
  const stamp = Utilities.formatDate(now, TIME_ZONE_, 'yyyyMMdd');
  const suffix = Utilities.getUuid().replace(/-/g, '').substring(0, 6).toUpperCase();
  return `TX-${stamp}-${suffix}`;
}

function parseSignaturePng_(rawInput) {
  if (!rawInput) {
    return null;
  }
  const trimmed = String(rawInput).trim();
  if (!trimmed) {
    return null;
  }
  const match = trimmed.match(PNG_DATA_URL_REGEX_);
  const base64 = match ? match[1].replace(/\s+/g, '') : trimmed.replace(/\s+/g, '');
  if (!RAW_BASE64_REGEX_.test(base64) || base64.length < 32) {
    throw new Error('Invalid PNG signature payload.');
  }
  return {
    base64,
    dataUrl: `data:image/png;base64,${base64}`
  };
}

function validateAndNormalizePayload_(data, manifest) {
  if (!data || typeof data !== 'object') {
    throw new Error('Transaction payload must be an object.');
  }

  const type = String(data.type || '').trim();
  if (type !== 'Income' && type !== 'Expense') {
    throw new Error('Invalid transaction type. Expected "Income" or "Expense".');
  }

  const party = String(data.party || '').trim();
  if (party.length < 1 || party.length > 120) {
    throw new Error('Party is required and must be at most 120 characters.');
  }

  const amount = Number(data.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Amount must be a number strictly greater than 0.');
  }

  const defaultCurrency = (manifest.accounting && manifest.accounting.currency) || 'EUR';
  const currency = String(data.currency || defaultCurrency).trim();
  if (currency !== 'EUR' && currency !== 'BGN') {
    throw new Error('Invalid currency. Expected "EUR" or "BGN".');
  }

  const period = String(data.period || '').trim();
  if (!PERIOD_REGEX_.test(period)) {
    throw new Error('Invalid period format. Expected YYYY-MM.');
  }

  const method = String(data.method || 'Cash').trim();
  if (method !== 'Cash' && method !== 'Bank' && method !== 'Revolut') {
    throw new Error('Invalid payment method. Expected "Cash", "Bank", or "Revolut".');
  }

  const reversesTxId = String(data.reverses_tx_id || '').trim();
  if (reversesTxId && !TX_ID_REGEX_.test(reversesTxId)) {
    throw new Error('Invalid reverses_tx_id format. Expected TX-YYYYMMDD-XXXX.');
  }

  const notes = String(data.notes || '').trim();
  if (notes.length > 300) {
    throw new Error('Notes must be at most 300 characters.');
  }

  const signature = parseSignaturePng_(data.signature_base64);
  const requireSigForCashExpense = manifest.accounting
    ? manifest.accounting.require_signature_for_cash_expense !== false
    : true;

  if (requireSigForCashExpense && type === 'Expense' && method === 'Cash' && !signature) {
    throw new Error('A hand-drawn signature is required for cash expenses.');
  }

  return {
    type,
    party,
    amount,
    currency,
    period,
    method,
    reverses_tx_id: reversesTxId,
    notes,
    signature
  };
}

function buildReceiptHtml_(tx, txId, formattedDate, manifest) {
  const buildingName = escapeHtml_((manifest.building && manifest.building.name) || 'Етажна собственост');
  const isBg = !manifest.receipt_pdf || manifest.receipt_pdf.language !== 'en';

  const title = isBg
    ? (tx.type === 'Expense' ? 'РАЗПИСКА / РАЗХОД' : 'БЕЛЕЖКА / ПРИХОД')
    : (tx.type === 'Expense' ? 'EXPENSE RECEIPT' : 'INCOME RECEIPT');
  const partyLabel = isBg
    ? (tx.type === 'Expense' ? 'Получател' : 'Апартамент / Платец')
    : (tx.type === 'Expense' ? 'Receiver' : 'Unit / Payer');
  const periodLabel = isBg ? 'Период' : 'Period';
  const methodLabel = isBg ? 'Метод' : 'Method';
  const amountLabel = isBg ? 'Сума' : 'Amount';
  const notesLabel = isBg ? 'Бележка' : 'Notes';
  const reversesLabel = isBg ? 'Корекция на' : 'Reverses';
  const sigLabel = isBg ? 'Подпис' : 'Signature';
  const noSigText = isBg
    ? 'Без подпис (банков / дигитален превод)'
    : 'No signature required (bank / digital transfer)';

  const reversesRow = tx.reverses_tx_id
    ? `<tr><td class="lbl">${reversesLabel}:</td><td>${escapeHtml_(tx.reverses_tx_id)}</td></tr>`
    : '';
  const notesRow = tx.notes
    ? `<tr><td class="lbl">${notesLabel}:</td><td>${escapeHtml_(tx.notes)}</td></tr>`
    : '';
  const signatureBlock = tx.signature
    ? `<img class="sig" src="${tx.signature.dataUrl}" alt="${sigLabel}"/>`
    : `<div class="nosig">${noSigText}</div>`;

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="UTF-8">
        <style>
          body { font-family: Arial, sans-serif; padding: 28px; color: #1f2937; }
          .box { border: 2px solid #1f2937; padding: 24px; max-width: 600px; margin: 0 auto; }
          .building { text-align: center; font-size: 13px; color: #4b5563; margin-bottom: 4px; }
          h2 { margin: 0 0 6px; text-align: center; font-size: 20px; }
          .meta { text-align: center; font-size: 12px; color: #6b7280; margin-bottom: 20px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
          td { padding: 9px 6px; border-bottom: 1px solid #d1d5db; vertical-align: top; }
          .lbl { font-weight: bold; width: 38%; }
          .sig { max-width: 260px; max-height: 110px; border: 1px solid #cbd5e1; padding: 4px; background: #fff; }
          .nosig { font-style: italic; color: #4b5563; font-size: 13px; margin-top: 6px; }
        </style>
      </head>
      <body>
        <div class="box">
          <div class="building">${buildingName}</div>
          <h2>${title}</h2>
          <div class="meta">${escapeHtml_(txId)} &bull; ${escapeHtml_(formattedDate)}</div>
          <table>
            <tr><td class="lbl">${partyLabel}:</td><td>${escapeHtml_(tx.party)}</td></tr>
            <tr><td class="lbl">${periodLabel}:</td><td>${escapeHtml_(tx.period)}</td></tr>
            <tr><td class="lbl">${methodLabel}:</td><td>${escapeHtml_(tx.method)}</td></tr>
            <tr><td class="lbl">${amountLabel}:</td><td><strong>${tx.amount.toFixed(2)} ${escapeHtml_(tx.currency)}</strong></td></tr>
            ${reversesRow}
            ${notesRow}
          </table>
          <div>
            <strong>${sigLabel}:</strong><br>
            ${signatureBlock}
          </div>
        </div>
      </body>
    </html>
  `;
}

function buildPdfFilename_(manifest, tx, txId) {
  const pattern = (manifest.receipt_pdf && manifest.receipt_pdf.filename_pattern)
    || '{period}_{type}_{party}_{tx_id}.pdf';
  const safeParty = sanitizeFilenamePart_(tx.party);
  const name = pattern
    .replace('{period}', tx.period)
    .replace('{type}', tx.type)
    .replace('{party}', safeParty)
    .replace('{tx_id}', txId);
  return name.endsWith('.pdf') ? name : `${name}.pdf`;
}

function doGet() {
  const template = HtmlService.createTemplateFromFile('Index');
  template.translationsJson = JSON.stringify({
    bg: getI18nBg(),
    en: getI18nEn()
  });
  return template.evaluate()
    .setTitle('Вход — Разписки')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getAppConfig() {
  const manifest = getManifest_();
  const defaultPeriod = Utilities.formatDate(new Date(), TIME_ZONE_, 'yyyy-MM');
  return {
    buildingName: (manifest.building && manifest.building.name) || 'Вход',
    currency: (manifest.accounting && manifest.accounting.currency) || 'EUR',
    units: (manifest.building && manifest.building.units) || [],
    defaultPeriod,
    requireSignatureForCashExpense: manifest.accounting
      ? manifest.accounting.require_signature_for_cash_expense !== false
      : true,
    fiscalYear: (manifest.accounting && manifest.accounting.fiscal_year) || new Date().getFullYear(),
    translations: {
      bg: getI18nBg(),
      en: getI18nEn()
    }
  };
}

function getUnpaidPeriods(party) {
  const normalizedParty = String(party || '').trim();
  if (!normalizedParty) {
    return [];
  }

  const manifest = getManifest_();
  const ss = SpreadsheetApp.openById(manifest.google_workspace.spreadsheet_id);
  const sheet = ss.getSheetByName(manifest.google_workspace.tabs.transactions);
  if (!sheet) {
    throw new Error(`Missing tab "${manifest.google_workspace.tabs.transactions}".`);
  }

  const lastRow = sheet.getLastRow();
  const paidPeriods = {};
  if (lastRow > 1) {
    const rows = sheet.getRange(2, 1, lastRow - 1, 12).getDisplayValues();
    rows.forEach((row) => {
      if (row[2] === 'Income' && String(row[3]).trim() === normalizedParty) {
        paidPeriods[String(row[6]).trim()] = true;
      }
    });
  }

  const fiscalYear = (manifest.accounting && manifest.accounting.fiscal_year)
    || new Date().getFullYear();
  const periods = [];
  for (let month = 1; month <= 12; month += 1) {
    const period = `${fiscalYear}-${String(month).padStart(2, '0')}`;
    if (!paidPeriods[period]) {
      periods.push(period);
    }
  }
  return periods;
}

function getPaymentOptions(party) {
  const manifest = getManifest_();
  const ss = SpreadsheetApp.openById(manifest.google_workspace.spreadsheet_id);
  const apartmentsSheet = ss.getSheetByName(manifest.google_workspace.tabs.apartments);
  if (!apartmentsSheet) {
    throw new Error(`Missing tab "${manifest.google_workspace.tabs.apartments}".`);
  }

  const apartmentRows = apartmentsSheet.getLastRow() > 1
    ? apartmentsSheet.getRange(2, 1, apartmentsSheet.getLastRow() - 1, 5).getDisplayValues()
    : [];
  const apartment = apartmentRows.find((row) => String(row[0]).trim() === String(party || '').trim());
  const monthlyAmount = apartment ? Number(String(apartment[4]).replace(',', '.').trim()) : 0;
  if (!Number.isFinite(monthlyAmount) || monthlyAmount <= 0) {
    throw new Error(`No monthly amount configured for "${party}".`);
  }

  return getUnpaidPeriods(party).map((period) => ({
    period,
    amount: monthlyAmount
  }));
}

function saveTransaction(data) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    const manifest = getManifest_();
    const tx = validateAndNormalizePayload_(data, manifest);

    const ss = SpreadsheetApp.openById(manifest.google_workspace.spreadsheet_id);
    const sheet = ss.getSheetByName(manifest.google_workspace.tabs.transactions);
    if (!sheet) {
      throw new Error(`Missing tab "${manifest.google_workspace.tabs.transactions}".`);
    }

    const now = new Date();
    const txId = generateTxId_(now);
    const formattedDate = Utilities.formatDate(now, TIME_ZONE_, 'dd.MM.yyyy HH:mm');

    let sigFileId = '';
    if (tx.signature) {
      const sigFolder = DriveApp.getFolderById(manifest.google_workspace.folders.signatures);
      const sigBlob = Utilities.newBlob(
        Utilities.base64Decode(tx.signature.base64),
        'image/png',
        `${txId}_sig.png`
      );
      sigFileId = sigFolder.createFile(sigBlob).getId();
    }

    let pdfFileId = '';
    let pdfUrl = '';
    const pdfEnabled = !manifest.receipt_pdf || manifest.receipt_pdf.enabled !== false;
    if (pdfEnabled) {
      const pdfFolder = DriveApp.getFolderById(manifest.google_workspace.folders.receipts_pdf);
      const html = buildReceiptHtml_(tx, txId, formattedDate, manifest);
      const pdfName = buildPdfFilename_(manifest, tx, txId);
      const pdfBlob = HtmlService.createHtmlOutput(html)
        .getBlob()
        .getAs('application/pdf')
        .setName(pdfName);
      const pdfFile = pdfFolder.createFile(pdfBlob);
      pdfFileId = pdfFile.getId();
      pdfUrl = pdfFile.getUrl();
    }

    const noteParts = [];
    if (tx.reverses_tx_id) {
      noteParts.push(`Reverses: ${tx.reverses_tx_id}`);
    }
    if (tx.notes) {
      noteParts.push(tx.notes);
    }

    // Strict 12-column append-only order matching PROJECT_SPEC.md Section 4
    sheet.appendRow([
      txId,
      now,
      tx.type,
      tx.party,
      tx.amount,
      tx.currency,
      tx.period,
      tx.method,
      sigFileId,
      pdfFileId,
      pdfUrl,
      noteParts.join(' | ')
    ]);

    return {
      txId,
      pdfUrl,
      sigFileId,
      pdfFileId
    };
  } finally {
    lock.releaseLock();
  }
}
