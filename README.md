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

## 🌐 Deploying to Vercel

1. Push your repository to GitHub (`codenerd2500/Billify`).
2. Import the project in **[Vercel](https://vercel.com/)**.
3. Under **Settings $\rightarrow$ Environment Variables**, add your MongoDB Atlas connection string:
   - **Key**: `MONGODB_URI`
   - **Value**: `mongodb+srv://<username>:<password>@cluster.mongodb.net/billify_db?authSource=admin&retryWrites=true&w=majority`
4. Click **Deploy**. Vercel will automatically host both the frontend and the serverless database API!

---

## 📄 License

This project is open source and available under the [ISC License](LICENSE).
