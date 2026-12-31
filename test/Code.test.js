const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const codeSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'Code.gs'),
  'utf8'
);

function createContext(overrides = {}) {
  const context = {
    console,
    getI18nBg: () => ({ languageBulgarian: 'Български' }),
    getI18nEn: () => ({ languageBulgarian: 'Bulgarian' }),
    Utilities: {
      formatDate: () => '20261230',
      getUuid: () => 'abcdef12-3456',
      newBlob: (data, type, name) => ({ data, type, name }),
      base64Decode: (value) => value
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => 'manifest-id'
      })
    },
    DriveApp: {
      getFileById: () => ({
        getBlob: () => ({
          getDataAsString: () => '{}'
        })
      })
    },
    HtmlService: {
      createTemplateFromFile: () => ({
        evaluate: () => ({
          setTitle: () => ({ addMetaTag: () => ({}) })
        })
      }),
      createHtmlOutput: () => ({
        getBlob: () => ({
          getAs: () => ({ setName: () => ({}) })
        })
      }),
      createHtmlOutputFromFile: () => ({
        getContent: () => ''
      })
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {},
        releaseLock: () => {}
      })
    },
    SpreadsheetApp: {},
    ...overrides
  };

  vm.createContext(context);
  vm.runInContext(codeSource, context, { filename: 'Code.gs' });
  return context;
}

test('escapeHtml_ escapes HTML-sensitive characters', () => {
  const context = createContext();
  assert.equal(
    context.escapeHtml_(`<tag attr="x">&'`),
    '&lt;tag attr=&quot;x&quot;&gt;&amp;&#39;'
  );
});

test('sanitizeFilenamePart_ creates a safe bounded filename part', () => {
  const context = createContext();
  assert.equal(context.sanitizeFilenamePart_('  Иван / Apartment 4  '), 'Иван_Apartment_4');
  assert.equal(context.sanitizeFilenamePart_('!!!'), 'unknown');
});

test('parseSignaturePng_ accepts raw and data URL base64 PNG payloads', () => {
  const context = createContext();
  const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.parseSignaturePng_(base64))),
    {
      base64,
      dataUrl: `data:image/png;base64,${base64}`
    }
  );
  assert.equal(context.parseSignaturePng_(null), null);
  assert.throws(() => context.parseSignaturePng_('short'), /Invalid PNG signature payload/);
});

test('validateAndNormalizePayload_ normalizes a valid income transaction', () => {
  const context = createContext();
  const manifest = { accounting: { currency: 'EUR', require_signature_for_cash_expense: true } };
  const payload = context.validateAndNormalizePayload_({
    type: ' Income ',
    party: ' Ap 4 ',
    amount: '12.50',
    period: '2026-12',
    method: 'Bank',
    notes: '  Monthly fee '
  }, manifest);

  assert.deepEqual(JSON.parse(JSON.stringify(payload)), {
    type: 'Income',
    party: 'Ap 4',
    amount: 12.5,
    currency: 'EUR',
    period: '2026-12',
    method: 'Bank',
    reverses_tx_id: '',
    notes: 'Monthly fee',
    signature: null
  });
});

test('validateAndNormalizePayload_ rejects invalid fields and unsigned cash expenses', () => {
  const context = createContext();
  const manifest = { accounting: { require_signature_for_cash_expense: true } };

  assert.throws(
    () => context.validateAndNormalizePayload_({ type: 'Refund' }, manifest),
    /Invalid transaction type/
  );
  assert.throws(
    () => context.validateAndNormalizePayload_({
      type: 'Expense',
      party: 'Cleaner',
      amount: 10,
      currency: 'EUR',
      period: '2026-12',
      method: 'Cash'
    }, manifest),
    /A hand-drawn signature is required/
  );
});

test('buildReceiptHtml_ renders localized receipt labels and escaped values', () => {
  const context = createContext();
  const tx = {
    type: 'Expense',
    party: '<Cleaner>',
    amount: 25,
    currency: 'EUR',
    period: '2026-12',
    method: 'Bank',
    reverses_tx_id: '',
    notes: '',
    signature: null
  };
  const manifest = {
    building: { name: 'Vhod & Entrance' },
    receipt_pdf: { language: 'en' }
  };
  const html = context.buildReceiptHtml_(tx, 'TX-20261230-ABCDEF', '30.12.2026', manifest);

  assert.match(html, /EXPENSE RECEIPT/);
  assert.match(html, /Receiver:/);
  assert.match(html, /Vhod &amp; Entrance/);
  assert.match(html, /&lt;Cleaner&gt;/);
});

test('buildPdfFilename_ applies the configured pattern and sanitizes party', () => {
  const context = createContext();
  const manifest = {
    receipt_pdf: {
      filename_pattern: '{period}_{type}_{party}_{tx_id}.pdf'
    }
  };
  assert.equal(
    context.buildPdfFilename_(manifest, { party: 'Ivan / Petrov', period: '2026-12', type: 'Expense' }, 'TX-1'),
    '2026-12_Expense_Ivan_Petrov_TX-1.pdf'
  );
});

test('getAppConfig returns locale dictionaries and manifest-derived defaults', () => {
  const context = createContext();
  context.getManifest_ = () => ({
    building: { name: 'Vhod B', units: ['Ap 1'] },
    accounting: { currency: 'BGN', require_signature_for_cash_expense: false },
    google_workspace: {
      spreadsheet_id: 'sheet-id',
      tabs: { apartments: 'Apartments' }
    },
    receipt_pdf: {}
  });
  context.SpreadsheetApp.openById = () => ({
    getSheetByName: () => ({
      getLastRow: () => 2,
      getRange: () => ({
        getDisplayValue: () => 'Vhod B'
      })
    }),
    getSheets: () => [{ getName: () => '2026' }]
  });

  const config = context.getAppConfig();
  assert.equal(config.buildingName, 'Vhod B');
  assert.equal(config.currency, 'BGN');
  assert.deepEqual(config.units, ['Ap 1']);
  assert.equal(config.requireSignatureForCashExpense, false);
  assert.equal(config.translations.bg.languageBulgarian, 'Български');
  assert.equal(config.translations.en.languageBulgarian, 'Bulgarian');
});

test('getUnpaidPeriods excludes months already paid by the selected party', () => {
  const rows = [
    ['TX-1', '', 'Income', 'Ap 1', 10, 'EUR', '2026-01', '', '', '', '', ''],
    ['TX-2', '', 'Income', 'Ap 2', 10, 'EUR', '2026-02', '', '', '', '', ''],
    ['TX-3', '', 'Expense', 'Cleaner', 10, 'EUR', '2026-03', '', '', '', '', '']
  ];
  const context = createContext({
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: () => ({
          getLastRow: () => rows.length + 1,
          getRange: () => ({
            getDisplayValues: () => rows
          })
        })
      })
    }
  });
  context.getManifest_ = () => ({
    accounting: { fiscal_year: 2026 },
    google_workspace: {
      spreadsheet_id: 'sheet-id',
      tabs: { transactions: 'Transactions' }
    }
  });

  const periods = context.getUnpaidPeriods('Ap 1');
  assert.equal(periods.length, 11);
  assert.equal(periods.includes('2026-01'), false);
  assert.equal(periods.includes('2026-02'), true);
  assert.equal(periods.includes('2026-03'), true);
});

test('getPaymentOptions combines unpaid periods with the apartment monthly amount', () => {
  const context = createContext({
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: (name) => {
          if (name === '2026') {
            return {
              getLastRow: () => 11,
              getRange: (row, col) => ({
                getDisplayValues: () => col === 1
                  ? [['Ap 1'], ['Ap 2'], ['']]
                  : [],
                getValue: () => col === 2 ? 45.5 : null,
                getDisplayValue: () => col === 3 ? '❌ Unpaid' : ''
              })
            };
          }
          if (name === 'Apartments') {
            return {
              getLastRow: () => 3,
              getRange: () => ({
                getDisplayValues: () => [['Ap 1'], ['Ap 2']]
              })
            };
          }
          return {
            getLastRow: () => 1,
            getRange: () => ({ getDisplayValues: () => [] })
          };
        }
      })
    }
  });
  context.getManifest_ = () => ({
    accounting: { fiscal_year: 2026 },
    google_workspace: {
      spreadsheet_id: 'sheet-id',
      tabs: { apartments: 'Apartments', transactions: 'Transactions' }
    }
  });

  const options = context.getPaymentOptions('Ap 1', '2026');
  assert.equal(options.length, 1);
  assert.equal(options[0].period, '2026-01');
  assert.equal(options[0].amount, 45.5);
});

test('getPaymentOptions scans year-tab column A until the first empty apartment', () => {
  const context = createContext({
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: (name) => {
          if (name === '2026') {
            return {
              getRange: (row, col) => ({
                getDisplayValues: () => col === 1
                  ? [['Ap 1'], ['Ap 2'], ['']]
                  : [],
                getValue: () => col === 2 ? 45.5 : null,
                getDisplayValue: () => col === 3 ? '❌ Unpaid' : ''
              })
            };
          }
          if (name === 'Apartments') {
            return {
              getLastRow: () => 5,
              getRange: () => ({
                getDisplayValues: () => [['Ap 1'], [''], ['Ap 3']]
              })
            };
          }
          return {
            getLastRow: () => 1,
            getRange: () => ({ getDisplayValues: () => [] })
          };
        }
      })
    }
  });
  context.getManifest_ = () => ({
    accounting: { fiscal_year: 2026 },
    google_workspace: {
      spreadsheet_id: 'sheet-id',
      tabs: { apartments: 'Apartments', transactions: 'Transactions' }
    }
  });

  assert.throws(
    () => context.getPaymentOptions('Ap 3', '2026'),
    /was not found/
  );
});

test('getRecurrentPayments reads recurrent name and amount entries', () => {
  const context = createContext({
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: () => ({
          getRange: () => ({
            getDisplayValues: () => [
              ['Cleaning', '120,50'],
              ['', ''],
              ['Internet', '25']
            ]
          })
        })
      })
    }
  });
  context.getManifest_ = () => ({
    google_workspace: {
      spreadsheet_id: 'sheet-id',
      tabs: { transactions: 'Transactions' }
    }
  });

  const payments = context.getRecurrentPayments('2026');
  assert.deepEqual(JSON.parse(JSON.stringify(payments)), [
    { name: 'Cleaning', amount: 120.5 },
    { name: 'Internet', amount: 25 }
  ]);
});

test('getRecurrentPaymentOptions excludes paid periods', () => {
  const context = createContext({
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: (name) => {
          if (name === '2026') {
            return {
              getRange: () => ({
                getDisplayValues: () => [['Cleaning', '120,50']]
              })
            };
          }
          return {
            getLastRow: () => 2,
            getRange: () => ({
              getDisplayValues: () => [
                ['TX-1', '', 'Income', 'Cleaning', 120.5, 'EUR', '2026-01', '', '', '', '', '']
              ]
            })
          };
        }
      })
    }
  });
  context.getManifest_ = () => ({
    google_workspace: {
      spreadsheet_id: 'sheet-id',
      tabs: { transactions: 'Transactions' }
    }
  });

  const options = context.getRecurrentPaymentOptions('Cleaning', '2026');
  assert.equal(options.length, 11);
  assert.equal(options[0].period, '2026-02');
  assert.equal(options[0].amount, 120.5);
});

test('saveTransaction appends a normalized transaction and returns file references', () => {
  const rows = [];
  const context = createContext({
    Utilities: {
      formatDate: () => '20261230',
      getUuid: () => 'abcdef12-3456',
      newBlob: (data, type, name) => ({ data, type, name }),
      base64Decode: (value) => value
    },
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: () => ({
          appendRow: (row) => rows.push(row)
        })
      })
    }
  });

  context.getManifest_ = () => ({
    building: { name: 'Vhod B' },
    accounting: { currency: 'EUR', require_signature_for_cash_expense: true },
    google_workspace: {
      spreadsheet_id: 'sheet-id',
      tabs: { transactions: 'Transactions' },
      folders: { signatures: 'sig-folder', receipts_pdf: 'pdf-folder' }
    },
    receipt_pdf: { enabled: false }
  });

  const result = context.saveTransaction({
    type: 'Income',
    party: 'Ap 4',
    amount: 25,
    currency: 'EUR',
    period: '2026-12',
    method: 'Bank'
  });

  assert.match(result.txId, /^TX-20261230-[A-Z0-9]{6}$/);
  assert.equal(rows.length, 1);
  assert.equal(rows[0][2], 'Income');
  assert.equal(rows[0][3], 'Ap 4');
  assert.equal(rows[0][4], 25);
  assert.equal(rows[0][11], '');
});
