const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'Index.html'),
  'utf8'
);

function createElement(id) {
  const listeners = {};
  const classNames = new Set();
  const element = {
    id,
    textContent: '',
    innerHTML: '',
    value: '',
    placeholder: '',
    href: '',
    target: '',
    rel: '',
    disabled: false,
    dataset: {},
    style: {},
    children: [],
    options: [],
    className: '',
    classList: {
      add: (...names) => names.forEach((name) => classNames.add(name)),
      remove: (...names) => names.forEach((name) => classNames.delete(name)),
      toggle: (name, force) => {
        if (force) {
          classNames.add(name);
        } else {
          classNames.delete(name);
        }
      },
      contains: (name) => classNames.has(name)
    },
    addEventListener: (event, handler) => {
      listeners[event] = listeners[event] || [];
      listeners[event].push(handler);
    },
    dispatch: (event) => {
      (listeners[event] || []).forEach((handler) => handler({
        preventDefault: () => {},
        currentTarget: element
      }));
    },
    appendChild: (child) => {
      element.children.push(child);
    },
    reset: () => {},
    setAttribute: (name, value) => {
      element[name] = value;
    },
    getBoundingClientRect: () => ({ width: 400, height: 170 })
  };
  return element;
}

function createTestPage() {
  const elements = {};
  const ids = [
    'tx-form', 'language', 'btn-income', 'btn-expense', 'party-label', 'party',
    'btn-one-time', 'btn-recurrent', 'income-type-buttons',
    'recurrent-payment-field', 'recurrent-payment',
    'unit-chips', 'amount', 'currency', 'period', 'income-months', 'method', 'notes',
    'reverses_tx_id', 'sig-req-badge', 'save-btn', 'status-box', 'clear-sig',
    'signature-pad', 'building-name', 'sig-hint', 'income-months-title',
    'income-months-message', 'total-due', 'year-loading', 'year-buttons'
  ];
  ids.forEach((id) => {
    elements[id] = createElement(id);
  });

  elements.language.options = [
    { textContent: 'Bulgarian', value: 'bg' },
    { textContent: 'English', value: 'en' }
  ];
  elements.language.value = 'bg';
  elements['btn-income'].classList.add('active');
  elements['btn-one-time'].classList.add('active');
  elements['signature-pad'].getContext = () => ({ scale: () => {} });
  elements['income-months'].querySelectorAll = () => [];

  const i18nElements = [];
  const placeholders = [];
  const ariaElements = [];
  i18nElements.push(
    { dataset: { i18n: 'income' }, textContent: elements['btn-income'].textContent },
    { dataset: { i18n: 'expense' }, textContent: elements['btn-expense'].textContent },
    { dataset: { i18n: 'save' }, textContent: elements['save-btn'].textContent }
  );
  i18nElements[0].textContent = '';
  i18nElements[1].textContent = '';
  i18nElements[2].textContent = '';
  i18nElements[0].element = elements['btn-income'];
  i18nElements[1].element = elements['btn-expense'];
  i18nElements[2].element = elements['save-btn'];
  i18nElements.forEach((item) => {
    item.element.dataset.i18n = item.dataset.i18n;
  });
  i18nElements.forEach((item) => {
    Object.defineProperty(item, 'textContent', {
      get: () => item.element.textContent,
      set: (value) => {
        item.element.textContent = value;
      }
    });
  });
  const documentElement = { lang: 'bg' };
  const document = {
    documentElement,
    title: '',
    createElement: (tag) => createElement(tag),
    getElementById: (id) => elements[id],
    querySelectorAll: (selector) => {
      if (selector === '[data-i18n]') {
        return i18nElements;
      }
      if (selector === '[data-i18n-placeholder]') {
        return placeholders;
      }
      if (selector === '[data-i18n-aria-label]') {
        return ariaElements;
      }
      return [];
    }
  };

  const windowListeners = {};
  const window = {
    devicePixelRatio: 1,
    addEventListener: (event, handler) => {
      windowListeners[event] = handler;
    }
  };

  const signaturePad = {
    clear: () => {},
    isEmpty: () => true,
    toData: () => [],
    fromData: () => {},
    toDataURL: () => 'data:image/png;base64,AAAA'
  };
  function SignaturePadConstructor() {
    return signaturePad;
  }

  const translations = {
    bg: {
      pageTitle: 'Вход',
      buildingTitle: 'Вход',
      subtitle: 'Подзаглавие',
      transactionType: 'Тип',
      income: 'Приход',
      expense: 'Разход',
      partyIncome: 'Апартамент / Платец',
      partyExpense: 'Получател',
      partyPlaceholderIncome: ' напр. Ap 4',
      partyPlaceholderExpense: ' напр. Иван',
      amount: 'Сума',
      currency: 'Валута',
      period: 'Период',
      unpaidMonths: 'Неплатени месеци',
      loadingMonths: 'Зареждане на месеците...',
      loadingYears: 'Зареждане на годините...',
      nothingToPay: 'Няма нищо за плащане.',
      method: 'Метод',
      methodCash: 'Брой',
      methodBank: 'Банка',
      methodRevolut: 'Revolut',
      notes: 'Бележка',
      notesPlaceholder: 'Бележка',
      correction: 'Корекция',
      correctedTransaction: 'Номер',
      correctedTransactionPlaceholder: 'TX',
      signature: 'Подпис',
      signatureRequired: '(задължителен)',
      signatureOptional: '(по избор)',
      signatureHint: 'Подпишете',
      clearSignature: 'Изчисти',
      save: 'Запиши',
      saving: 'Записване',
      openPdf: 'Отвори',
      successful: 'Успешно',
      transactionNumber: 'Номер',
      newRecord: 'Нов',
      language: 'Език',
      languageEnglish: 'Английски',
      languageBulgarian: 'Български',
      errorParty: 'Платец',
      errorAmount: 'Сума',
      errorPeriod: 'Период',
      errorCorrection: 'Корекция',
      errorSignature: 'Подпис',
      errorRuntime: 'Runtime',
      errorConfig: 'Конфигурация',
      errorSave: 'Грешка'
    },
    en: {
      pageTitle: 'Entry',
      buildingTitle: 'Entry',
      subtitle: 'Subtitle',
      transactionType: 'Transaction type',
      income: 'Income',
      expense: 'Expense',
      partyIncome: 'Apartment / Payer',
      partyExpense: 'Receiver',
      partyPlaceholderIncome: 'e.g. Ap 4',
      partyPlaceholderExpense: 'e.g. John',
      amount: 'Amount',
      currency: 'Currency',
      period: 'Period',
      unpaidMonths: 'Unpaid months',
      loadingMonths: 'Loading months...',
      loadingYears: 'Loading years...',
      nothingToPay: 'Nothing to pay.',
      method: 'Method',
      methodCash: 'Cash',
      methodBank: 'Bank',
      methodRevolut: 'Revolut',
      notes: 'Notes',
      notesPlaceholder: 'Notes',
      correction: 'Correction',
      correctedTransaction: 'Transaction number',
      correctedTransactionPlaceholder: 'TX',
      signature: 'Signature',
      signatureRequired: '(required)',
      signatureOptional: '(optional)',
      signatureHint: 'Sign',
      clearSignature: 'Clear',
      save: 'Save',
      saving: 'Saving',
      openPdf: 'Open',
      successful: 'Saved',
      transactionNumber: 'Number',
      newRecord: 'New',
      language: 'Language',
      languageEnglish: 'English',
      languageBulgarian: 'Bulgarian',
      errorParty: 'Payer',
      errorAmount: 'Amount',
      errorPeriod: 'Period',
      errorCorrection: 'Correction',
      errorSignature: 'Signature',
      errorRuntime: 'Runtime',
      errorConfig: 'Configuration',
      errorSave: 'Error'
    }
  };

  const scriptMatch = html.match(/<script>\s([\s\S]*?)<\/script>\s*<\/body>/);
  assert(scriptMatch, 'inline application script should exist');
  const script = scriptMatch[1].replace(
    '<?!= translationsJson ?>',
    JSON.stringify(translations)
  );

  const context = {
    document,
    window,
    localStorage: {
      getItem: () => null,
      setItem: () => {}
    },
    SignaturePad: SignaturePadConstructor,
    console
  };
  vm.createContext(context);
  vm.runInContext(script, context, { filename: 'Index.html' });

  return {
    elements,
    document,
    signaturePad,
    translations
  };
}

test('language dropdown switches English, Bulgarian, then English', () => {
  const page = createTestPage();
  const language = page.elements.language;

  assert.equal(page.document.documentElement.lang, 'bg');
  assert.equal(page.elements['party-label'].textContent, 'Апартамент / Платец');
  assert.equal(page.elements['btn-income'].textContent, 'Приход');
  assert.equal(page.elements['save-btn'].textContent, 'Запиши');

  language.value = 'en';
  language.dispatch('change');

  assert.equal(page.document.documentElement.lang, 'en');
  assert.equal(page.elements['party-label'].textContent, 'Apartment / Payer');
  assert.equal(page.elements.party.placeholder, 'e.g. Ap 4');
  assert.equal(page.elements['btn-income'].textContent, 'Income');
  assert.equal(page.elements['btn-expense'].textContent, 'Expense');
  assert.equal(page.elements['save-btn'].textContent, 'Save');

  language.value = 'bg';
  language.dispatch('change');

  assert.equal(page.document.documentElement.lang, 'bg');
  assert.equal(page.elements['party-label'].textContent, 'Апартамент / Платец');
  assert.equal(page.elements.party.placeholder, ' напр. Ap 4');
  assert.equal(page.elements['btn-income'].textContent, 'Приход');
  assert.equal(page.elements['btn-expense'].textContent, 'Разход');
  assert.equal(page.elements['save-btn'].textContent, 'Запиши');

  language.value = 'en';
  language.dispatch('change');

  assert.equal(page.document.documentElement.lang, 'en');
  assert.equal(page.elements['party-label'].textContent, 'Apartment / Payer');
  assert.equal(page.elements.party.placeholder, 'e.g. Ap 4');
  assert.equal(page.elements['btn-income'].textContent, 'Income');
  assert.equal(page.elements['btn-expense'].textContent, 'Expense');
  assert.equal(page.elements['save-btn'].textContent, 'Save');
});

test('income and expense buttons update party label and unit chips', () => {
  const page = createTestPage();

  page.elements['btn-expense'].dispatch('click');
  assert.equal(page.elements['party-label'].textContent, 'Получател');
  assert.equal(page.elements.party.placeholder, ' напр. Иван');
  assert.equal(page.elements['income-type-buttons'].classList.contains('hidden'), false);

  page.elements['btn-income'].dispatch('click');
  assert.equal(page.elements['party-label'].textContent, 'Апартамент / Платец');
  assert.equal(page.elements.party.placeholder, ' напр. Ap 4');
  assert.equal(page.elements['unit-chips'].classList.contains('hidden'), false);
  assert.equal(page.elements['income-type-buttons'].classList.contains('hidden'), true);
});

test('clear signature button invokes SignaturePad.clear', () => {
  const page = createTestPage();
  let clearCalls = 0;
  page.signaturePad.clear = () => {
    clearCalls += 1;
  };

  page.elements['clear-sig'].dispatch('click');
  assert.equal(clearCalls, 1);
});
