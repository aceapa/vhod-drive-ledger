const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const setupSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'Setup.gs'),
  'utf8'
);

function iterator(values) {
  let index = 0;
  return {
    hasNext: () => index < values.length,
    next: () => values[index++]
  };
}

function createSheet(lastRow = 0) {
  const calls = [];
  const range = {
    setValues: (values) => {
      calls.push({ method: 'setValues', values });
      return range;
    },
    setValue: (value) => {
      calls.push({ method: 'setValue', value });
      return range;
    },
    setFormula: (formula) => {
      calls.push({ method: 'setFormula', formula });
      return range;
    },
    setFontWeight: (value) => {
      calls.push({ method: 'setFontWeight', value });
      return range;
    },
    setFontSize: (value) => {
      calls.push({ method: 'setFontSize', value });
      return range;
    },
    setBackground: (value) => {
      calls.push({ method: 'setBackground', value });
      return range;
    },
    setNumberFormat: (value) => {
      calls.push({ method: 'setNumberFormat', value });
      return range;
    },
    setVerticalAlignment: (value) => {
      calls.push({ method: 'setVerticalAlignment', value });
      return range;
    },
    setHorizontalAlignment: (value) => {
      calls.push({ method: 'setHorizontalAlignment', value });
      return range;
    },
    merge: () => {
      calls.push({ method: 'merge' });
      return range;
    }
  };

  return {
    calls,
    getLastRow: () => lastRow,
    getRange: (...args) => {
      calls.push({ method: 'getRange', args });
      return range;
    },
    setFrozenRows: (rows) => calls.push({ method: 'setFrozenRows', rows })
  };
}

function createContext(overrides = {}) {
  const context = {
    console,
    SpreadsheetApp: {
      openById: () => ({}),
      create: () => ({})
    },
    DriveApp: {
      getRootFolder: () => ({})
    },
    PropertiesService: {
      getScriptProperties: () => ({
        setProperty: () => {}
      })
    },
    Logger: {
      log: () => {}
    },
    ...overrides
  };

  vm.createContext(context);
  vm.runInContext(setupSource, context, { filename: 'Setup.gs' });
  return context;
}

test('getOrCreateFolder_ returns an existing folder', () => {
  const existing = { getId: () => 'existing-folder' };
  const parent = {
    getFoldersByName: (name) => {
      assert.equal(name, 'Signatures');
      return iterator([existing]);
    },
    createFolder: () => assert.fail('should not create a duplicate folder')
  };
  const context = createContext();

  assert.equal(context.getOrCreateFolder_(parent, 'Signatures'), existing);
});

test('getOrCreateFolder_ creates a missing folder', () => {
  const created = { getId: () => 'created-folder' };
  const parent = {
    getFoldersByName: () => iterator([]),
    createFolder: (name) => {
      assert.equal(name, 'Exports');
      return created;
    }
  };
  const context = createContext();

  assert.equal(context.getOrCreateFolder_(parent, 'Exports'), created);
});

test('getOrCreateSpreadsheet_ reuses an existing Google spreadsheet', () => {
  const existing = { getId: () => 'sheet-id', getMimeType: () => 'application/vnd.google-apps.spreadsheet' };
  const rootFolder = {
    getFilesByName: () => iterator([existing])
  };
  const context = createContext({
    SpreadsheetApp: {
      openById: (id) => {
        assert.equal(id, 'sheet-id');
        return { id };
      }
    }
  });

  const result = context.getOrCreateSpreadsheet_(rootFolder, 'Ledger');
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { id: 'sheet-id' });
});

test('getOrCreateSheet_ creates a missing tab', () => {
  const created = { name: 'Status' };
  const ss = {
    getSheetByName: () => null,
    insertSheet: (name) => {
      assert.equal(name, 'Status');
      return created;
    }
  };
  const context = createContext();

  assert.equal(context.getOrCreateSheet_(ss, 'Status'), created);
});

test('setupTransactionsTab_ writes the 12-column header to an empty tab', () => {
  const sheet = createSheet(0);
  const context = createContext();
  context.setupTransactionsTab_(sheet);

  const write = sheet.calls.find((call) => call.method === 'setValues');
  assert.equal(write.values[0].length, 12);
  assert.deepEqual(Array.from(write.values[0].slice(0, 3)), ['tx_id', 'date', 'type']);
  assert.deepEqual(Array.from(write.values[0].slice(-3)), ['pdf_file_id', 'pdf_url', 'notes']);
  assert(sheet.calls.some((call) => call.method === 'setFrozenRows' && call.rows === 1));
});

test('setupApartmentsTab_ writes apartment rows from configured units', () => {
  const sheet = createSheet(1);
  const context = createContext();
  context.setupApartmentsTab_(sheet, ['Ap 1', 'Ap 2'], 'Vhod B');

  const write = sheet.calls.find((call) => call.method === 'setValues'
    && call.values[0][1] === 'Ap 1');
  assert.deepEqual(
    JSON.parse(JSON.stringify(write.values)),
    [[1, 'Ap 1', '', '', '', '', '', ''], [2, 'Ap 2', '', '', '', '', '', '']]
  );
});

test('setupStatusTab_ writes formulas and payment matrix', () => {
  const sheet = createSheet(0);
  const context = createContext();
  const config = {
    building: { name: 'Vhod B', units: ['Ap 1'] },
    accounting: { fiscal_year: 2026, currency: 'EUR' },
    google_workspace: { tabs: { transactions: 'Transactions' } }
  };
  context.setupYearTab_(sheet, config);

  const formulaCalls = sheet.calls.filter((call) => call.method === 'setFormula');
  assert(formulaCalls.some((call) => /QUERY/.test(call.formula)));
  assert(formulaCalls.some((call) => call.formula.endsWith(', 0)')));
  assert(sheet.calls.some((call) => call.method === 'setValues'
    && JSON.stringify(call.values).includes('Takeover from previous years')));
  assert(sheet.calls.some((call) => call.method === 'setFormula'
    && call.formula.includes('=DATE($A$1,1,1)')));
  assert(sheet.calls.some((call) => call.method === 'setValue'
    && call.value === 'Recurrent Payments'));
  assert(sheet.calls.some((call) => call.method === 'setValues'
    && call.values[0][0] === '=Apartments!B3'));
  assert(sheet.calls.some((call) => call.method === 'setValues'
    && call.values[0][0] === 'Apartment'
    && call.values[0].length === 25));
  assert(sheet.calls.some((call) => call.method === 'setBackground'
    && call.value === '#ffffff'));
});

test('writeOrUpdateManifest_ updates an existing manifest', () => {
  const manifest = {
    setContent: (content) => {
      manifest.content = content;
      return manifest;
    }
  };
  const rootFolder = {
    getFilesByName: () => iterator([manifest]),
    createFile: () => assert.fail('should not create a duplicate manifest')
  };
  const context = createContext();
  const config = { schema_version: '1.0.0' };

  const result = context.writeOrUpdateManifest_(rootFolder, config);
  assert.equal(result, manifest);
  assert.equal(manifest.content, JSON.stringify(config, null, 2));
});

test('bootstrapBuilding creates folders, tabs, manifest, and returns identifiers', () => {
  const folders = new Map();
  const sheets = new Map();
  const appendedProperties = {};
  const rootFolder = {
    getFoldersByName: (name) => iterator(folders.has(name) ? [folders.get(name)] : []),
    createFolder: (name) => {
      const folder = {
        getId: () => `${name}-id`,
        getUrl: () => `https://folder/${name}`,
        getFoldersByName: () => iterator([]),
        createFolder: () => ({ getId: () => 'child-id' }),
        getFilesByName: () => iterator([]),
        createFile: () => ({ getId: () => 'manifest-id' })
      };
      folders.set(name, folder);
      return folder;
    },
    getFilesByName: () => iterator([]),
    getId: () => 'root-id',
    getUrl: () => 'https://folder/root'
  };

  const ss = {
    getId: () => 'sheet-id',
    getUrl: () => 'https://sheet',
    getSheetByName: (name) => sheets.get(name) || null,
    insertSheet: (name) => {
      const sheet = createSheet(0);
      sheets.set(name, sheet);
      return sheet;
    },
    getSheets: () => Array.from(sheets.values()),
    deleteSheet: () => {}
  };

  const context = createContext({
    DriveApp: {
      getRootFolder: () => rootFolder,
      getFileById: () => ({
        moveTo: () => {}
      })
    },
    SpreadsheetApp: {
      create: () => ss,
      openById: () => ss
    },
    PropertiesService: {
      getScriptProperties: () => ({
        setProperty: (key, value) => {
          appendedProperties[key] = value;
        }
      })
    }
  });

  const result = context.bootstrapBuilding();
  assert.equal(result.rootFolderId, 'Etazhna_Sobstvenost_Root-id');
  assert.equal(result.spreadsheetId, 'sheet-id');
  assert.equal(result.manifestFileId, 'manifest-id');
  assert.equal(appendedProperties.MANIFEST_FILE_ID, 'manifest-id');
  assert(sheets.has('Transactions'));
  assert(sheets.has('Apartments'));
  assert(sheets.has(String(new Date().getFullYear())));
});
