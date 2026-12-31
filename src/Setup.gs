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

function setupApartmentsTab_(sheet, units, buildingName) {
  const headers = [
    'unit_id', 'apartment_name', 'owner_name', 'owner_phone',
    'contact_person', 'contact_phone', 'size_sqm', 'people_living'
  ];
  sheet.getRange('A1:H1').merge()
    .setValue(buildingName || 'Vhod B (Example)')
    .setFontWeight('bold')
    .setFontSize(14);
  sheet.getRange(2, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(2, 1, 1, headers.length).setFontWeight('bold').setBackground('#e8eef5');
  sheet.setFrozenRows(2);
  if (units.length > 0) {
    const rows = units.map((unitId, index) => [index + 1, unitId, '', '', '', '', '', '']);
    sheet.getRange(3, 1, rows.length, headers.length).setValues(rows);
  }
}

function setupYearTab_(sheet, config) {
  if (sheet.getLastRow() > 0) {
    return;
  }

  const txTab = config.google_workspace.tabs.transactions;
  const units = config.building.units;
  const year = config.accounting.fiscal_year;
  const currency = config.accounting.currency;

  sheet.getRange('A1').setValue(String(year));

  sheet.getRange('A3:B7').setValues([
    ['Summary', 'Amount'],
    ['Takeover from previous years', 0],
    ['Total Collected', `=SUMIF('${txTab}'!C:C, "Income", '${txTab}'!E:E)`],
    ['Total Expenses', `=SUMIF('${txTab}'!C:C, "Expense", '${txTab}'!E:E)`],
    ['Current Balance', '=B4+B5-B6']
  ]);
  sheet.getRange('A3:B3').setFontWeight('bold').setBackground('#e8eef5');
  sheet.getRange('A8:B8').setValues([['Currency', currency]]);
  sheet.getRange('B4:B7').setNumberFormat('0.00');

  const months = [];
  for (let m = 1; m <= 12; m += 1) {
    const padded = String(m).padStart(2, '0');
    months.push(`${year}-${padded}`);
  }

  const matrixHeaderRow = 9;
  sheet.getRange(matrixHeaderRow, 1).setValue('Apartment');
  months.forEach((_, index) => {
    const startCol = 2 + (index * 2);
    sheet.getRange(matrixHeaderRow, startCol, 1, 2).merge()
      .setFormula(`=DATE($A$1,${index + 1},1)`)
      .setFontWeight('bold')
      .setBackground('#e8eef5');
    sheet.getRange(matrixHeaderRow, startCol, 1, 2).setNumberFormat('yyyy-mm');
  });

  const subHeaders = ['Apartment'];
  months.forEach(() => subHeaders.push('Owed', 'Status'));
  sheet.getRange(10, 1, 1, subHeaders.length).setValues([subHeaders]);
  sheet.getRange(10, 1, 1, subHeaders.length).setFontWeight('bold').setBackground('#e8eef5');

  const unitRows = units.map((_, idx) => {
    const rowNum = matrixHeaderRow + 1 + idx;
    const row = [`=Apartments!B${3 + idx}`];
    for (let m = 0; m < months.length; m += 1) {
      const monthCol = String.fromCharCode(66 + (m * 2));
      row.push('', `=IF(COUNTIFS('${txTab}'!$D$2:$D, $A${rowNum}, '${txTab}'!$G$2:$G, TEXT(${monthCol}$${matrixHeaderRow},"yyyy-mm"), '${txTab}'!$C$2:$C, "Income") > 0, "✅ Paid", "❌ Unpaid")`);
    }
    return row;
  });

  if (unitRows.length > 0) {
    sheet.getRange(matrixHeaderRow + 1, 1, unitRows.length, 25).setValues(unitRows);
    sheet.getRange(matrixHeaderRow + 1, 1, unitRows.length, 25)
      .setBackground('#ffffff')
      .setVerticalAlignment('middle');
    sheet.getRange(matrixHeaderRow + 1, 2, unitRows.length, 24)
      .setNumberFormat('0.00');
    sheet.getRange(matrixHeaderRow + 1, 3, unitRows.length, 23)
      .setHorizontalAlignment('center');
  }

  sheet.getRange(23, 1).setValue('Total Owed');
  sheet.getRange(23, 2)
    .setFormula('=SUM(ARRAYFORMULA(IF((MOD(COLUMN(B11:X22),2)=0)*(C11:Y22<>"✅ Paid"),B11:X22,0)))')
    .setNumberFormat('0.00');

  const recurrentTitleRow = 25;
  sheet.getRange(recurrentTitleRow, 1)
    .setValue('Recurrent Payments')
    .setFontWeight('bold');
  sheet.getRange(recurrentTitleRow + 1, 1, 1, 2)
    .setValues([['name', 'amount']])
    .setFontWeight('bold')
    .setBackground('#e8eef5');
  sheet.getRange(recurrentTitleRow + 2, 1, 12, 2)
    .setBackground('#ffffff');

  const auditTitleRow = 40;
  sheet.getRange(auditTitleRow, 1)
    .setValue('Expenses Audit (Latest First)')
    .setFontWeight('bold');
  sheet.getRange(auditTitleRow + 1, 1, 1, 5)
    .setValues([['date', 'party', 'period', 'amount', 'pdf_url']]);
  sheet.getRange(auditTitleRow + 2, 1)
    .setFormula(`=QUERY('${txTab}'!A:K, "SELECT B, D, G, E, K WHERE C = 'Expense' ORDER BY B DESC", 0)`);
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
  config.accounting.fiscal_year = new Date().getFullYear();
  const rootName = 'Etazhna_Sobstvenost_Root';
  const sheetTitle = 'Condominium_Ledger';

  const rootFolder = getOrCreateFolder_(DriveApp.getRootFolder(), rootName);
  const signaturesFolder = getOrCreateFolder_(rootFolder, 'Signatures');
  const receiptsPdfFolder = getOrCreateFolder_(rootFolder, 'Receipts_PDF');
  const exportsFolder = getOrCreateFolder_(rootFolder, 'Exports');

  const ss = getOrCreateSpreadsheet_(rootFolder, sheetTitle);
  const txSheet = getOrCreateSheet_(ss, config.google_workspace.tabs.transactions);
  const aptSheet = getOrCreateSheet_(ss, config.google_workspace.tabs.apartments);
  const yearSheet = getOrCreateSheet_(ss, String(config.accounting.fiscal_year));

  setupTransactionsTab_(txSheet);
  setupApartmentsTab_(aptSheet, config.building.units, config.building.name);
  setupYearTab_(yearSheet, config);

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
