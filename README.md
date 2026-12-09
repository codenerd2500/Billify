# 🧾 Billify PRO - Smart Monthly Billing & OCR Receipt Scanner

> A clean dark-ledger web application for reusable manual bill templates, daily quantity tracking, and AI-powered OCR receipt/bill scanning.

![Billify PRO Interface](https://img.shields.io/badge/UI/UX-Dark_Ledger-2563eb) ![Backend](https://img.shields.io/badge/Backend-Node.js_Express_5-10b981) ![Database](https://img.shields.io/badge/Database-MongoDB_Mongoose-06b6d4) ![OCR](https://img.shields.io/badge/OCR-Gemini_+_Tesseract_Fallback-8b5cf6) ![Deployment](https://img.shields.io/badge/Deployment-Vercel_Serverless-black)

---

## ✨ Features

- 🎨 **Clean Dark Ledger UI**: Built with `Plus Jakarta Sans`, `JetBrains Mono` (`tabular-nums`), crisp hairline borders, and a live Dashboard showing confirmed scanned totals, saved templates, catalog count, and recent activity.
- 📷 **OCR Bill Scanning (Printed, Handwritten & PDF)**:
  - Take a photo (mobile camera or desktop webcam) or upload images/PDFs up to **4 MB total** (automatically compressed/rendered in the browser before upload).
  - Extracts vendor, date, line items, tax/GST, and totals via **Google Gemini API** (`gemini-2.5-flash-lite`), with **automatic local Tesseract.js fallback** if Gemini is unavailable (plus `mock` and `ocrspace` stub in `lib/ocr/`).
  - **Unified Daily & Multi-Month Review Editor**: Works just like Manual Templates—supports multi-month/daily entry navigation, flags handwritten bills and math mismatches, and fuzzy-matches items against `billify_catalog` with one-click **+ Save to catalog**.
  - **Scanned Bills View**: Save scans as **Draft** or **Confirmed** bills in `localStorage` (`billify_scanned_bills`), reopen/edit drafts, and print or export CSV.
- ⚡ **Zero-Drift Monthly Billing**: Step through days of the month with `-`/`+` steppers and live subtotal/revenue updates.
- 📴 **Offline-First Storage & JSON Backup**: Catalog, templates, daily records, and scanned bills are saved locally in the browser with backward-compatible JSON export/import.
- 🖨️ **Print Invoice & CSV Export**: Formatted `.csv` downloads and clean `@media print` invoices across Daily Billing, Templates, and Scanned Bills.
- ⚡ **Vercel Serverless Ready**: Shared Express backend (`lib/`) powering both local `server.js` and Vercel `api/index.js`.

---

## 🛠️ Tech Stack

- **Frontend**: HTML5, Vanilla CSS3, Vanilla JS, [pdf.js](https://mozilla.github.io/pdf.js/) (client-side PDF rendering)
- **Backend API**: Node.js, Express 5, `multer` (in-memory multipart upload)
- **OCR**: Google Gemini REST API (`gemini-2.5-flash-lite`) + automatic `tesseract.js` fallback in `lib/ocr/`
- **Database**: MongoDB & Mongoose ORM (optional; frontend runs offline-first in `localStorage`)
- **Testing**: Built-in `node --test` runner
- **Deployment**: Vercel

---

## 📁 Project Structure

```text
Billify/
├── api/index.js          # Vercel serverless Express entry point
├── lib/
│   ├── app.js            # Shared Express app factory
│   ├── db.js             # MongoDB connection helper
│   ├── models.js         # Mongoose schemas (Item, DailyRecord)
│   ├── ocr/              # OCR adapters (gemini, mock, ocrspace stub) & validator
│   └── routes/           # Express routers (billing, ocr)
├── tests/                # Unit & route tests + sample JSON fixtures
├── index.html            # Single-page UI (Dashboard, Templates, Scanned Bills)
├── matcher.js            # UMD fuzzy catalog matcher (browser + Node tests)
├── script.js             # Frontend state, compression, PDF rendering, UI logic
├── style.css             # Dark glassmorphic styles & @media print rules
├── server.js             # Standalone local Express server
├── vercel.json           # Vercel /api/* rewrite config
└── .env.example          # Environment variable template
```

---

## 🚀 Getting Started Locally

### Prerequisites

- [Node.js](https://nodejs.org/) (**v20.12+ or v24/v26** recommended for built-in `.env` loading and `node --test`)
- [MongoDB](https://www.mongodb.com/) *(optional — only needed if using the `/api/items` or `/api/record` endpoints)*

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/codenerd2500/Billify.git
   cd Billify
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables (`.env`):**
   ```bash
   cp .env.example .env
   ```
   Add your Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey) (if omitted or unavailable, Billify automatically falls back to local `tesseract.js`):
   ```env
   OCR_PROVIDER=gemini
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-2.5-flash-lite
   ```
   *(You can also set `OCR_PROVIDER=tesseract` for local-only OCR, or `OCR_PROVIDER=mock` for testing.)*

4. **Start the backend server:**
   ```bash
   npm start
   ```
   *(Server starts on `http://localhost:3000`.)*

5. **Launch the web application:**
   Open `index.html` in your browser or serve it via Live Server.

---

## ☁️ Vercel Deployment

1. Push the repository to GitHub (`.env` is ignored by `.gitignore`).
2. In your Vercel project, go to **Project Settings → Environment Variables** and add:
   - `OCR_PROVIDER` = `gemini`
   - `GEMINI_API_KEY` = your Gemini API key
   - `GEMINI_MODEL` = `gemini-2.5-flash-lite` *(optional)*
   - `MONGODB_URI` = your MongoDB Atlas URI *(if using MongoDB)*
3. **Redeploy** the project.

---

## 🧪 Running Tests

```bash
npm test
```

---

## 📄 License

This project is open source and available under the [ISC License](LICENSE).
