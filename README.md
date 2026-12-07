# 🧾 Billify PRO - Smart Monthly Billing & Revenue Management

> A state-of-the-art, glassmorphic web application built for daily quantity tracking, real-time revenue calculations, catalog management, and instant invoice generation.

![Billify PRO Interface](https://img.shields.io/badge/UI/UX-Glassmorphism_Dark-6366f1) ![Backend](https://img.shields.io/badge/Backend-Node.js_ Express-10b981) ![Database](https://img.shields.io/badge/Database-MongoDB_Mongoose-06b6d4) ![Deployment](https://img.shields.io/badge/Deployment-Vercel_Serverless-black)

---

## ✨ Features

- 🎨 **Modern Glassmorphic UI/UX**: Crafted with modern typography (`Plus Jakarta Sans` & `JetBrains Mono`), ambient glow lighting, translucent glass surfaces (`backdrop-filter`), and smooth micro-animations.
- ⚡ **Zero-Drift Real-Time Calculations**: Precise mathematical formula isolates historical quantities from active inputs, updating row subtotals and Grand Revenue instantly without double-counting.
- ➕ **Quantity Steppers & Controls**: Direct `-` and `+` touch/mouse steppers alongside manual numeric input per catalog item.
- 🔍 **Instant Catalog Search**: Live instant filter to search and manage items dynamically.
- 📴 **Local Templates & Catalog**: Catalog items, templates, and day-by-day quantities are saved in this browser's local storage. Export/import a JSON backup to move them between local browsers or devices. No catalog seed is committed to the repository.
- 🖨️ **Print Invoice & CSV Export**: Export complete formatted `.csv` reports or trigger a clean black-and-white physical/PDF billing invoice (`@media print`).
- ⚡ **Vercel Serverless Ready**: Native `api/index.js` Express serverless integration for zero-config one-click Vercel deployments.

---

## 🛠️ Tech Stack

- **Frontend**: HTML5, Vanilla CSS3 (Custom Design System, Glassmorphism, CSS Grid & Flexbox), Vanilla JS (ES6+ Event Delegation)
- **Typography**: Google Fonts (`Plus Jakarta Sans` & `JetBrains Mono`)
- **Backend API**: Node.js, Express.js (Vercel Serverless Functions & Standalone Server)
- **Database**: MongoDB & Mongoose ORM (MongoDB Atlas Cloud compatible)
- **Deployment**: Vercel

---

## 🚀 Getting Started Locally

### Prerequisites

- [Node.js](https://nodejs.org/) (v16 or higher)
- [MongoDB](https://www.mongodb.com/) (Local service running at `mongodb://127.0.0.1:27017` or a MongoDB Atlas cloud URI)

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

3. **Start the backend server:**
   ```bash
   npm start
   ```
   *(Server starts on `http://localhost:3000`. New installs start with no catalog seed.)*

4. **Launch the web application:**
   Open `index.html` in your favorite web browser, or serve it via Live Server.

---

## 📷 OCR Bill Scanning Setup

Billify supports scanning printed or handwritten paper bills and PDFs (up to 10 MB; compressed in the browser before upload) using the Google Gemini API.

### Local Setup (`.env`)
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Add your Google AI Studio / Gemini API key:
   ```env
   OCR_PROVIDER=gemini
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```
   *(For offline/no-key development, set `OCR_PROVIDER=mock`.)*

### Vercel Deployment
1. Go to your Vercel project → **Project Settings → Environment Variables**.
2. Add `OCR_PROVIDER` (`gemini`) and `GEMINI_API_KEY` (and `MONGODB_URI` if using MongoDB).
3. Redeploy the project.

### Running Tests
```bash
npm test
```


---

## 📄 License

This project is open source and available under the [ISC License](LICENSE).
