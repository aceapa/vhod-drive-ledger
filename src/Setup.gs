/**
 * Idempotent bootstrap script for a small Bulgarian condominium ledger.
 * Run bootstrapBuilding() once manually from the Apps Script editor after pushing.
 */

const DEFAULT_BUILDING_CONFIG_ = {
  schema_version: '1.0.0',
  building: {
    name: 'Vhod B (Example)',
    city: 'Sofia',
    country: 'BG',
    unit_count: 12,
    units: [
      'Ap 1', 'Ap 2', 'Ap 3', 'Ap 4', 'Ap 5', 'Ap 6',
      'Ap 7', 'Ap 8', 'Ap 9', 'Ap 10', 'Ap 11', 'Ap 12'
    ]
  },
  accounting: {
    currency: 'EUR',
    fiscal_year: 2026,
    period_format: 'YYYY-MM',
    append_only: true,
    require_signature_for_cash_expense: true,
    allow_partial_payments: true
  },
  google_workspace: {
    spreadsheet_id: '',
    tabs: {
      transactions: 'Transactions',
      apartments: 'Apartments',
      status: 'Status'
    },
    folders: {
      root: '',
      signatures: '',
      receipts_pdf: '',
      exports: ''
    }
  },
  receipt_pdf: {
    enabled: true,
    language: 'bg',
    filename_pattern: '{period}_{type}_{party}_{tx_id}.pdf'
  }
};

function getOrCreateFolder_(parent, name) {
  const existing = parent.getFoldersByName(name);
  if (existing.hasNext()) {
    return existing.next();
  }
  return parent.createFolder(name);
}

function getOrCreateSpreadsheet_(rootFolder, title) {
  const existing = rootFolder.getFilesByName(title);
  while (existing.hasNext()) {
    const file = existing.next();
    if (file.getMimeType() === 'application/vnd.google-apps.spreadsheet') {
      return SpreadsheetApp.openById(file.getId());
    }
  }
  const ss = SpreadsheetApp.create(title);
  DriveApp.getFileById(ss.getId()).moveTo(rootFolder);
  return ss;
}

function getOrCreateSheet_(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

function styleHeaderRow_(sheet, columnCount) {
  const range = sheet.getRange(1, 1, 1, columnCount);
  range.setFontWeight('bold');
  range.setBackground('#e8eef5');
  sheet.setFrozenRows(1);
}

function setupTransactionsTab_(sheet) {
  const headers = [
    'tx_id',
    'date',
    'type',
    'party',
    'amount',
    'currency',
    'period',
    'method',
    'signature_file_id',
    'pdf_file_id',
    'pdf_url',
    'notes'
  ];
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    styleHeaderRow_(sheet, headers.length);
  }
}

function setupApartmentsTab_(sheet, units) {
  const headers = ['unit_id', 'owner_name', 'share_pct', 'contact', 'monthly_amount'];
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    styleHeaderRow_(sheet, headers.length);
  } else {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  if (sheet.getLastRow() === 1 && units.length > 0) {
    const rows = units.map((unitId) => [unitId, '', '', '', '']);
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
}

function setupStatusTab_(sheet, config) {
  if (sheet.getLastRow() > 0) {
    return;
  }

  const txTab = config.google_workspace.tabs.transactions;
  const units = config.building.units;
  const year = config.accounting.fiscal_year;
  const currency = config.accounting.currency;

  sheet.getRange('A1').setValue(`${config.building.name} — Status Dashboard`).setFontWeight('bold').setFontSize(14);

  sheet.getRange('A3:B6').setValues([
    ['Summary', 'Amount'],
    ['Total Collected', `=SUMIF('${txTab}'!C:C, "Income", '${txTab}'!E:E)`],
    ['Total Expenses', `=SUMIF('${txTab}'!C:C, "Expense", '${txTab}'!E:E)`],
    ['Current Balance', '=B4-B5']
  ]);
  sheet.getRange('A3:B3').setFontWeight('bold').setBackground('#e8eef5');
  sheet.getRange('A7:B7').setValues([['Currency', currency]]);
  sheet.getRange('B4:B6').setNumberFormat('0.00');

  const months = [];
  for (let m = 1; m <= 12; m += 1) {
    const padded = String(m).padStart(2, '0');
    months.push(`${year}-${padded}`);
  }

  const matrixHeaderRow = 9;
  const matrixHeader = ['Apartment'].concat(months);
  sheet.getRange(matrixHeaderRow, 1, 1, matrixHeader.length)
    .setValues([matrixHeader])
    .setFontWeight('bold')
    .setBackground('#e8eef5');

  const unitRows = units.map((unitId, idx) => {
    const rowNum = matrixHeaderRow + 1 + idx;
    const row = [unitId];
    for (let m = 0; m < months.length; m += 1) {
      const colLetter = String.fromCharCode(66 + m); // B..M
      const sumExpr = `SUMIFS('${txTab}'!$E:$E, '${txTab}'!$C:$C, "Income", '${txTab}'!$D:$D, $A${rowNum}, '${txTab}'!$G:$G, ${colLetter}$${matrixHeaderRow})`;
      row.push(`=IF(${sumExpr} > 0, "✅ " & TEXT(${sumExpr}, "0.00"), "❌ Unpaid")`);
    }
    return row;
  });

  if (unitRows.length > 0) {
    sheet.getRange(matrixHeaderRow + 1, 1, unitRows.length, matrixHeader.length).setValues(unitRows);
  }

  const auditTitleRow = matrixHeaderRow + unitRows.length + 2;
  sheet.getRange(auditTitleRow, 1)
    .setValue('Expenses Audit (Latest First)')
    .setFontWeight('bold');
  sheet.getRange(auditTitleRow + 1, 1)
    .setFormula(`=QUERY('${txTab}'!A:K, "SELECT B, D, G, E, K WHERE C = 'Expense' ORDER BY B DESC", 1)`);
}

function writeOrUpdateManifest_(rootFolder, config) {
  const jsonText = JSON.stringify(config, null, 2);
  const existing = rootFolder.getFilesByName('manifest.json');
  if (existing.hasNext()) {
    const file = existing.next();
    file.setContent(jsonText);
    return file;
  }
  return rootFolder.createFile('manifest.json', jsonText, 'application/json');
}

function bootstrapBuilding() {
  const config = JSON.parse(JSON.stringify(DEFAULT_BUILDING_CONFIG_));
  const rootName = 'Etazhna_Sobstvenost_Root';
  const sheetTitle = `Condominium_Ledger_${config.accounting.fiscal_year}`;

  const rootFolder = getOrCreateFolder_(DriveApp.getRootFolder(), rootName);
  const signaturesFolder = getOrCreateFolder_(rootFolder, 'Signatures');
  const receiptsPdfFolder = getOrCreateFolder_(rootFolder, 'Receipts_PDF');
  const exportsFolder = getOrCreateFolder_(rootFolder, 'Exports');

  const ss = getOrCreateSpreadsheet_(rootFolder, sheetTitle);
  const txSheet = getOrCreateSheet_(ss, config.google_workspace.tabs.transactions);
  const aptSheet = getOrCreateSheet_(ss, config.google_workspace.tabs.apartments);
  const statusSheet = getOrCreateSheet_(ss, config.google_workspace.tabs.status);

  setupTransactionsTab_(txSheet);
  setupApartmentsTab_(aptSheet, config.building.units);
  setupStatusTab_(statusSheet, config);

  // Remove default blank sheet if created by SpreadsheetApp.create()
  ['Sheet1', 'Лист1'].forEach((defaultName) => {
    const defaultSheet = ss.getSheetByName(defaultName);
    if (defaultSheet && ss.getSheets().length > 1) {
      ss.deleteSheet(defaultSheet);
    }
  });

  config.google_workspace.spreadsheet_id = ss.getId();
  config.google_workspace.folders.root = rootFolder.getId();
  config.google_workspace.folders.signatures = signaturesFolder.getId();
  config.google_workspace.folders.receipts_pdf = receiptsPdfFolder.getId();
  config.google_workspace.folders.exports = exportsFolder.getId();

  const manifestFile = writeOrUpdateManifest_(rootFolder, config);
  PropertiesService.getScriptProperties().setProperty('MANIFEST_FILE_ID', manifestFile.getId());

  const rulesExist = rootFolder.getFilesByName('AGENT_RULES.md').hasNext();
  if (!rulesExist) {
    Logger.log('Reminder: upload AGENT_RULES.md from this repo into %s/', rootName);
  }

  const summary = {
    rootFolderId: rootFolder.getId(),
    rootFolderUrl: rootFolder.getUrl(),
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    manifestFileId: manifestFile.getId()
  };

  Logger.log('Bootstrap complete: %s', JSON.stringify(summary, null, 2));
  return summary;
}
