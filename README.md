<div align="center">

# 🌱 FoodShare

**Connecting surplus food with communities that need it — safely and in real time.**

A full-stack food rescue platform connecting **Donors**, **Receivers (NGOs)**, **Volunteers**, and **Admins**.

[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![PWA](https://img.shields.io/badge/PWA-Installable-2E7D32?style=flat-square&logo=pwa&logoColor=white)](https://web.dev/progressive-web-apps/)

[Live Demo](https://food-waste-management-eight-tau.vercel.app) · [Report a Bug](https://github.com/PiyushKumarDewangan/food-waste-management/issues)

</div>

---

## About

**FoodShare** reduces food waste by streamlining how surplus food moves from donors to shelters and community organizations. It runs as both a responsive web app and an installable PWA, supporting verified onboarding, live delivery tracking, OTP-verified handovers, and automated expiry management.

---

## Core Features

- **Donor:** Post surplus food with photos and expiry times, manage requests, verify handovers via OTP, and track impact.
- **Receiver (NGO):** Browse/filter listings, request food via basket drawer, track live deliveries on a map, confirm receipt, view receipts, and manage capacity preferences.
- **Volunteer:** Accept delivery tasks, switch transport mode, share live location, verify pickup/delivery OTPs, and track rescue impact.
- **Admin:** Approve/reject Receiver and Volunteer verifications, manage users and inventory, broadcast urgent Food SOS alerts, assign volunteers, and view reports.
- **Platform:** Multi-step Email OTP signup, Google OAuth, password reset, in-app notifications, Leaflet live maps, and installable PWA with offline fallback.

---

## How It Works

```mermaid
flowchart LR
    A["User Registers<br/>(Email OTP)"] --> B{"Role"}
    B -->|Donor| C["Auto-Activated<br/>Posts Food Listing"]
    B -->|Receiver / Volunteer| D["Admin Reviews<br/>& Approves Account"]
    D -->|Receiver| E["Browses & Requests<br/>Surplus Food"]
    C --> E
    E --> F["Donor Approves Request"]
    F -->|Self-Pickup| G["Receiver Collects<br/>(6-Digit OTP Verified)"]
    F -->|Volunteer Delivery| H["Volunteer Assigned<br/>Live Map Tracking"]
    D -->|Volunteer| H
    H --> I["Two-Stage OTP Handover<br/>(Pickup → Delivery)"]
    G --> J["Completed Exchange<br/>Impact & Reviews Updated"]
    I --> J
```

---

## Tech Stack

- **Frontend:** React 19, Vite 8, Tailwind CSS 4, React Router 7, Axios, Leaflet, Lucide React, React Icons, `vite-plugin-pwa`
- **Backend:** Node.js, Express 4, MongoDB, Mongoose 8, Multer, Express Validator, Morgan
- **Auth & Security:** JWT, bcryptjs, Helmet, CORS, Express Rate Limit, Google OAuth
- **Maps & Email:** Google Maps API, OpenStreetMap Nominatim, Resend, Brevo, Nodemailer
- **Deployment:** Vercel, Render, MongoDB Atlas

---

## Security & Food Safety

- **OTP Handovers:** 6-digit codes secured with HMAC-SHA256, constant-time verification, AES-256-GCM encryption at rest, and a 5-attempt lockout.
- **Access & Auth:** Short-lived JWT access tokens, HTTP-only refresh cookies, bcrypt password hashing, RBAC, and route rate limiting.
- **Auto-Expiry Engine:** Automatically expires overdue listings, cancels active exchanges, clears OTPs, and notifies all parties.
- **Safe Uploads & PWA:** MIME/size-validated uploads via Multer; Workbox uses `NetworkOnly` for `/api` and `/uploads`.

---

## Getting Started

### Prerequisites
- Node.js `v18+`, npm, and MongoDB (local or Atlas)

### 1. Clone

```bash
git clone https://github.com/PiyushKumarDewangan/food-waste-management.git
cd food-waste-management
```

### 2. Backend Setup

```bash
cd food-share-backend
npm install
cp .env.example .env
```

Required variables in `food-share-backend/.env`:
```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/foodbridge
JWT_ACCESS_SECRET=your_access_secret
JWT_REFRESH_SECRET=your_refresh_secret
CORS_ORIGIN=http://localhost:5173
FRONTEND_URL=http://localhost:5173
```

Optional: `GOOGLE_CLIENT_ID`, `GOOGLE_MAPS_API_KEY`, `RESEND_API_KEY`, `BREVO_API_KEY`, or `SMTP_*`.

### 3. Seed Data (Optional)

```bash
# Create an Admin user
npm run seed:admin -- "Jane Admin" admin@foodshare.org StrongPass123! "+1234567890" "YourCity"

# Seed demo Receiver (contact@hopeharbor.org / HopeHarbor123!)
npm run seed:receiver
```

### 4. Frontend Setup

```bash
cd ../merged_frontend
npm install
cp .env.example .env
```

Set `VITE_API_BASE_URL=http://localhost:5000/api` (and optional `VITE_GOOGLE_CLIENT_ID`) in `merged_frontend/.env`.

### 5. Run

```bash
# Terminal 1 — Backend (http://localhost:5000)
cd food-share-backend && npm run dev

# Terminal 2 — Frontend (http://localhost:5173)
cd merged_frontend && npm run dev
```

---

## Deployment

- **Frontend (Vercel):** Root `merged_frontend`, build `npm run build`, output `dist`, set `VITE_API_BASE_URL`.
- **Backend (Render):** Root `food-share-backend`, start `npm start`, configure env variables and `RESEND_API_KEY` / `BREVO_API_KEY` for email.

---

## License

No `LICENSE` file is currently included. Add one (e.g., MIT) before public reuse.

---

<div align="center">

Built by **[Piyush Kumar Dewangan](https://github.com/PiyushKumarDewangan)** · ⭐ Star the repo if you find it useful!

</div>
