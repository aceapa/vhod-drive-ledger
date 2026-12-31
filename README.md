# `vhod-drive-ledger`

An open-source, zero-cost, Google-only boilerplate for managing small Bulgarian condominiums (*etazhna sobstvenost*, ≤12 apartments) with built-in digital receipts (*бележки / разписки*), touch-drawn signatures, automated PDF generation, and AI-agent safety contracts.

## Repository Structure

```text
vhod-drive-ledger/
├── PROJECT_SPEC.md                # Full project specification
├── AGENT_RULES.md                 # Hard invariants, read order, prompt-injection hygiene
├── manifest.json                  # Building config template (units, currency, tab/folder IDs)
├── manifest.schema.json           # JSON Schema (draft 2020-12) for manifest.json
├── transaction.schema.json        # JSON Schema (draft 2020-12) for transaction payloads
├── package.json                   # Dev dependencies: @google/clasp, ajv-cli, eslint
├── .eslintrc.json                 # ESLint config (HTML plugin + Apps Script globals)
├── .clasp.json.example            # Template for clasp project ID (gitignored: .clasp.json)
├── .gitignore                     # Ignores .clasp.json, .clasprc.json, node_modules/
├── README.md                      # Setup, bootstrap, and deployment guide
├── .github/
│   └── workflows/
│       └── ci-deploy.yml          # Schema validation, ESLint, and clasp deploy on push to main
└── src/
    ├── appsscript.json            # Apps Script manifest (Europe/Sofia, V8, Web App access: MYSELF)
    ├── Setup.gs                   # Idempotent bootstrapBuilding() to create Drive dirs/Sheet/manifest
    ├── Code.gs                    # Backend: getManifest_(), doGet(), getAppConfig(), saveTransaction()
    └── Index.html                 # Mobile-friendly form using signature_pad v4.1.7
```

## 1. Manual Google Account Setup

Consumer `@gmail.com` accounts must be created manually by the building manager (*domoupravitel* / treasurer):

1. Create a dedicated `@gmail.com` account for the entrance.
2. Enter the manager's **real birth date** and immediately set its visibility to **Only you** under Google Account → Personal info → Birthday.
3. Enable **2-Step Verification** and print/store the **offline backup codes** securely with the condominium documents (never store passwords or codes in Google Drive).

## 2. Local Development & Validation

Install dependencies:

```bash
npm install
```

Run schema validation and ESLint:

```bash
npm test
npm run validate
npm run lint
```

The Node test suite covers `Code.gs`, `Setup.gs`, and the browser behavior in `Index.html` using Apps Script and DOM stubs.

Or run the exact CI checks individually:

```bash
npx ajv --spec=draft2020 -s manifest.schema.json -d manifest.json
npx ajv --spec=draft2020 compile -s transaction.schema.json
node -e "JSON.parse(require('fs').readFileSync('src/appsscript.json', 'utf8'));"
npm run lint
```

## 3. Initial Apps Script Setup & Bootstrap

1. Create a new standalone Apps Script project while signed into the building's Gmail account.
2. Copy its **Script ID** from Project Settings.
3. Copy `.clasp.json.example` to `.clasp.json` and replace `REPLACE_WITH_APPS_SCRIPT_ID`.
4. Authenticate and push the source files:

   ```bash
   npx @google/clasp login
   npx @google/clasp push
   ```

5. Open the Apps Script editor, select **`bootstrapBuilding`** in `Setup.gs`, and click **Run** once (approve the Google Drive & Sheets permissions prompt). This idempotently creates:
   - `Etazhna_Sobstvenost_Root/`
     - `manifest.json` (live IDs populated automatically)
     - `Condominium_Ledger_2026` (tabs: `Transactions`, `Apartments`, `Status`)
     - `Signatures/`
     - `Receipts_PDF/`
     - `Exports/`
   - Script Property `MANIFEST_FILE_ID` pointing to the live `manifest.json`.
6. Upload `AGENT_RULES.md` from this repo into `Etazhna_Sobstvenost_Root/` if connecting Drive-aware AI tools.

## 4. Deploy the Mobile Receipt Web App

1. In Apps Script editor: **Deploy → New deployment → Web app**.
2. Keep **Execute as:** `Me` and **Who has access:** `Only myself` (configured in `src/appsscript.json`).
3. Open the generated Web App URL on your phone and add it to the home screen.
4. For every cash expense or neighbor payment, capture the signature, click **Запиши и генерирай PDF**, and share the **Open PDF Receipt** link via Viber.

For Income entries, enter each apartment's monthly fee in the `Owed` columns of the selected year tab. The Web App reads that year's `Owed`/`Status` grid and offers only unpaid months. Selecting multiple months calculates the total due and creates one transaction per selected month.

Income entries can be **One-time** or **Recurrent**. Recurrent payment names and amounts are configured in the selected year tab before the Expenses Audit section. Recurrent payments use the selected name as the transaction party, offer unpaid months from `Transactions`, and calculate their total from the configured amount × selected months.

One-time Income entries use a month picker constrained to the selected year and a manually entered amount. Recurrent Income entries use the configured recurrent-payment dropdown and calculate the amount from selected unpaid months.

The sheet bootstrap follows `condominium_ledger_template.md`: `Transactions`, `Apartments`, and a numeric year tab such as `2026`. The app title comes from `Apartments!A1`, year buttons come from numeric year tabs, and Income options come from that year's `Owed`/`Status` grid.

Year-tab apartment names are formula-linked from `Apartments!B3` downward. Owed and Status values remain in the year tab, while paid months are also checked against `Transactions`.

Apartment `unit_id` values start at `1`. Year-tab apartment rows are not highlighted, and the expenses audit has one header row followed by a headerless QUERY result.

The web app interface can be switched between Bulgarian and English from the language dropdown. The selected language is stored in the browser; receipt PDF language continues to follow `receipt_pdf.language` in `manifest.json`.

## 5. Safe Sharing with Apartment Owners

Never share the master `Condominium_Ledger_2026` Sheet directly (it contains owner contacts in `Apartments`). Instead:

1. Create a separate view-only Google Sheet.
2. Use `=IMPORTRANGE("MASTER_SHEET_URL", "Status!A1:Z50")` (or publish only the `Status` tab to the web).
3. Share that read-only Sheet link with the owners.

## 6. Automated CI/CD (GitHub Actions)

`.github/workflows/ci-deploy.yml` validates schemas and lints `src/` on every PR and push to `main`. On pushes to `main`, it deploys to Apps Script using these repository secrets:

- `CLASPRC_JSON`: contents of your authenticated `~/.clasprc.json`
- `CLASP_SCRIPT_ID`: Apps Script project ID
- `CLASP_DEPLOYMENT_ID` *(optional)*: existing Web App deployment ID to update in place so the phone bookmark URL stays stable

## 7. AI Agent Guardrails

See [AGENT_RULES.md](AGENT_RULES.md) for the read order, append-only invariants, duplicate checks, and prompt-injection hygiene. `manifest.json` in Git always retains `REPLACE_WITH_*` placeholders; live IDs live strictly inside Google Drive.
