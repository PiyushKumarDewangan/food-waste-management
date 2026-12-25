<div align="center">

# 🌱 FoodShare

**Connecting surplus food with communities that need it — safely, transparently, and in real time.**

A full-stack food rescue and waste management platform coordinating **Donors**, **Receivers (NGOs & Shelters)**, **Volunteers**, and **Admins** from listing to verified delivery.

[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Node.js](https://img.shields.io/badge/Node.js-ESM-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose_8-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![PWA](https://img.shields.io/badge/PWA-Installable-2E7D32?style=flat-square&logo=pwa&logoColor=white)](https://web.dev/progressive-web-apps/)

[Live Demo](https://food-waste-management-eight-tau.vercel.app) · [Report a Bug](https://github.com/PiyushKumarDewangan/food-waste-management/issues) · [Request a Feature](https://github.com/PiyushKumarDewangan/food-waste-management/issues)

</div>

---

## 📋 Table of Contents

- [About the Project](#about-the-project)
- [Core Features](#core-features)
- [How It Works](#how-it-works)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Security & Food Safety Highlights](#security--food-safety-highlights)
- [API Overview](#api-overview)
- [Getting Started](#getting-started)
- [Frontend Routes](#frontend-routes)
- [Deployment](#deployment)
- [Roadmap / Future Ideas](#roadmap--future-ideas)
- [Contributing](#contributing)
- [License](#license)

---

## About the Project

Every day, safe surplus food from households, restaurants, and events goes to waste while nearby shelters and community organizations struggle to meet demand. **FoodShare** bridges that gap through a unified web and installable Progressive Web App (PWA) that handles:

- **Role-based onboarding & verification** (Email OTP verification + admin review for NGOs and volunteers with document upload).
- **Real-time coordination** between donors, receivers, and volunteer couriers.
- **Accountable handovers** backed by cryptographically secured 6-digit OTP verification codes.
- **Automated food-safety enforcement** that expires overdue listings and cancels active exchanges across all dashboards automatically.

---

## Core Features

### 🍽️ Donor Portal (`/donor`)
- Publish surplus food donations with photos, pickup address, dietary details, quantity, and expiry / best-before windows.
- Manage active listings, edit or remove donations, and view full donation details.
- Review and accept/decline incoming requests from verified receivers.
- Coordinate **self-pickup** and **volunteer-delivered** exchanges using OTP handover verification.
- Track personal contribution metrics, impact stats, and feedback/reviews.

### 🏥 Receiver / NGO Portal (`/receiver`)
- Browse available donations with live search, category/dietary filters, distance info, and a multi-item **Basket Drawer**.
- Submit and track food requests (cancel pending requests anytime).
- Monitor active pickups and deliveries on an **interactive Leaflet tracking map** with live route polylines and ETAs.
- Access authorized handover codes, confirm receipt, rate exchanges, and report order issues.
- Review collection history, impact statistics, and printable/order receipts.
- Manage organization profile, storage capacity, dietary preferences, and notification settings.

### 🚴 Volunteer Portal (`/volunteer`)
- Browse available delivery tasks and receive incoming dispatch requests.
- Accept, switch transport mode, cancel, or report an issue for reassignment.
- Update live location coordinates during active deliveries.
- Complete **two-stage handover verification** (pickup OTP from donor + delivery OTP to receiver).
- View delivery history, ratings/reviews, and personal rescue impact.

### 🛡️ Admin Portal (`/admin`)
- Platform-wide overview dashboard with operational stats and notifications.
- Unified **Verification Queue** to review, approve, or reject Receiver (document-backed) and Volunteer applications.
- User directory with status toggling (activate/suspend) and profile updates.
- Full food inventory management, **food journey tracking**, and **Broadcast Food SOS** alerts for urgent listings.
- Delivery logistics oversight with manual volunteer assignment.
- Platform impact reports and analytics.

### 🌐 Platform-Wide Capabilities
- **Multi-step Authentication Flow:** Account setup → Email OTP verification → Role selection → Role-specific details (with verification document upload for NGOs) → Completion.
- **Google OAuth & Password Reset:** Supports Google login alongside local email/password auth and token-based password reset emails.
- **Installable PWA:** Built with `vite-plugin-pwa` (Workbox), standalone manifest, custom icons, update prompt, and offline fallback page (`/offline.html`). Private `/api` and `/uploads` routes are strictly configured as `NetworkOnly` and never cached.
- **Interactive Maps & Geocoding:** Built on **Leaflet** with backend Google Maps (Geocoding, Places, Routes) support and **OpenStreetMap Nominatim** fallback, Haversine distance calculation, and 1-hour in-memory caching.
- **In-App Notifications:** Dedicated notification center, unread counts, mark-as-read actions, and per-user preferences.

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

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), React Router DOM 7, Axios |
| **UI & Maps** | Leaflet 1.9, Lucide React, React Icons |
| **PWA** | `vite-plugin-pwa` 2 (Workbox, standalone web manifest, offline fallback) |
| **Backend** | Node.js (ES Modules), Express 4, MongoDB, Mongoose 8 |
| **Auth & Security** | JWT (Access Token + HTTP-only Refresh Cookie), `bcryptjs`, `helmet`, `cors`, `cookie-parser`, `express-rate-limit`, `express-validator`, Google OAuth support |
| **File Uploads** | Multer (disk storage for verification docs, food photos, and avatars) |
| **Geolocation & Routing** | Google Geocoding / Places / Routes APIs with OpenStreetMap Nominatim fallback |
| **Email Delivery** | Multi-provider fallback: Resend API → Brevo API → SMTP (Nodemailer) → dev console logger |
| **Dev & Linting** | ESLint 10, Nodemon, Morgan |
| **Hosting** | Vercel (frontend SPA + PWA headers), Render-ready Node API, MongoDB / Atlas |

---

## Project Structure

```text
food-waste-management/
├── food-share-backend/            # Express + MongoDB REST API
│   ├── scripts/                   # Admin & receiver seed scripts and flow test scripts
│   ├── src/
│   │   ├── config/                # Database connection & env validation
│   │   ├── controllers/           # Business logic per module (auth, donor, receiver, volunteer, admin, maps, notifications)
│   │   ├── emails/                # Verification & password-reset email templates
│   │   ├── middleware/            # JWT auth, RBAC authorize, rate limiters, Multer upload, validation, error handler
│   │   ├── models/                # 11 Mongoose models (User, profiles, FoodDonation, FoodRequest, Exchange, etc.)
│   │   ├── routes/                # Express route definitions
│   │   ├── utils/                 # OTP crypto, expiry scheduler, maps service, email sender, tokens, logger
│   │   ├── validators/            # express-validator rules
│   │   ├── app.js                 # Middleware, CORS, static uploads & route mounting
│   │   └── server.js              # Bootstraps DB, expiry scheduler, HTTP server & graceful shutdown
│   ├── .env.example
│   └── package.json
│
├── merged_frontend/               # React + Vite + Tailwind CSS PWA
│   ├── public/                    # PWA icons, favicon & offline fallback page
│   ├── src/
│   │   ├── assets/                # Images & static assets
│   │   ├── components/            # Role-specific, auth, landing, layout, UI & shared map/modal components
│   │   ├── config/                # Navigation configuration
│   │   ├── context/               # AuthContext, PwaContext, RegistrationContext
│   │   ├── pages/                 # Landing, Auth, Donor, Receiver, Volunteer & Admin pages
│   │   ├── routes/                # Role-guarded AppRoutes
│   │   ├── services/              # Axios client & API service layers
│   │   └── utils/                 # Validation, date, unit, image, device & password helpers
│   ├── .env.example
│   ├── vercel.json                # SPA rewrites & PWA cache-control headers
│   ├── vite.config.js             # Vite + Tailwind + VitePWA configuration
│   └── package.json
│
└── README.md
```

---

## Security & Food Safety Highlights

- **Cryptographic Handover OTPs:** Each pickup/delivery stage uses a `crypto.randomInt`-generated **6-digit code**, hashed with **HMAC-SHA256** bound to `(exchangeId, stage)`, verified using constant-time comparison (`crypto.timingSafeEqual`), and encrypted at rest with **AES-256-GCM** so only the authorized participant can view an active code.
- **Brute-Force & Abuse Protection:** Failed OTP attempts are capped at **5 tries** with a **10-minute lockout**, backed by dedicated rate limiters for login, OTP send/verify, and auth routes.
- **Role-Based Access Control (RBAC):** Dedicated middleware enforces `donor`, `receiver`, `volunteer`, and `admin` permissions across every protected API route and frontend layout.
- **Secure Token Handling:** Short-lived JWT access tokens (`15m` default) paired with refresh tokens stored in HTTP-only cookies (`7d` default), hashed passwords via `bcryptjs`, and `toSafeObject()` stripping sensitive fields from user responses.
- **Fail-Fast Configuration:** Boot-time env validation ensures required secrets (`MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`) are set before accepting traffic.
- **File Upload Validation:** Multer restricts MIME types and file sizes (default `5 MB`) separately for verification documents (`PDF`, `JPG`, `JPEG`, `PNG`), food photos, and avatars (`JPG`, `JPEG`, `PNG`, `WebP`).
- **Automated Expiry Engine:** On server startup, the expiry scheduler marks past-due donations as `expired`, cancels linked requests and active exchanges, clears active OTP codes, logs a timeline entry, and notifies all affected parties.
- **PWA Privacy:** Workbox caches static assets only—`/api/*`, `/uploads/*`, and `onrender.com` calls strictly use `NetworkOnly`.

---

## API Overview

Base URL (local): `http://localhost:5000/api`

| Prefix | Purpose | Access |
| :--- | :--- | :--- |
| `/api/health` | Health check endpoint | Public |
| `/api/auth` | Email OTP, role registration, login, Google OAuth, refresh/logout, profile avatar, password change/reset | Public / Authenticated |
| `/api/donors` | Donor profile, stats, impact, reviews, food donations CRUD, request handling, exchanges & OTP verification | `donor` |
| `/api/receivers` | Receiver profile + admin approve/reject review endpoints | `receiver` / `admin` |
| `/api/receiver` | Receiver dashboard, browse listings, requests, pickups, ratings, issue reporting, history, receipts & preferences | `receiver` (status route shared) |
| `/api/volunteers` | Volunteer profile, reviews, available/active deliveries, dispatch polling, location updates, transport switch, OTP verification + admin review endpoints | `volunteer` / `admin` |
| `/api/notifications` | Fetch notifications, unread count, mark read/all-read, update preferences | Authenticated |
| `/api/maps` | Geocode, reverse-geocode, autocomplete, place details, and road route computation | Public |
| `/api/admin` | Admin dashboard, verification queue, user management, food inventory & SOS broadcast, delivery assignment, reports, notifications | `admin` |

---

## Getting Started

### Prerequisites
- **Node.js** `v18+` (recommended) and **npm**
- **MongoDB** (local instance or [MongoDB Atlas](https://www.mongodb.com/atlas) URI)
- *(Optional)* API keys for **Google Maps / OAuth** and **Resend / Brevo / SMTP** email delivery

### 1. Clone the Repository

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

Edit `food-share-backend/.env` with your values:

```env
PORT=5000
NODE_ENV=development

# MongoDB
MONGODB_URI=mongodb://127.0.0.1:27017/foodbridge

# JWT Secrets (use long random strings)
JWT_ACCESS_SECRET=replace_with_a_long_random_string
JWT_REFRESH_SECRET=replace_with_a_different_long_random_string
JWT_ACCESS_EXPIRY=15m
JWT_REFRESH_EXPIRY=7d

# CORS & Cookies
CORS_ORIGIN=http://localhost:5173
FRONTEND_URL=http://localhost:5173
REFRESH_COOKIE_NAME=fb_refresh_token

# Uploads
MAX_UPLOAD_SIZE_MB=5

# Optional: Google OAuth & Maps
GOOGLE_CLIENT_ID=
GOOGLE_MAPS_API_KEY=

# Optional: Email (priority: Resend -> Brevo -> SMTP -> dev console log)
RESEND_API_KEY=
BREVO_API_KEY=
BREVO_SENDER_EMAIL=
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM="FoodShare" <onboarding@resend.dev>
```

> **Note:** In development, leaving email keys blank logs verification and reset emails directly to the terminal console. Without `GOOGLE_MAPS_API_KEY`, geocoding falls back to OpenStreetMap Nominatim and curated regional coordinates.

### 3. Seed Accounts (Optional)

**Create an Admin account** (admins cannot sign up via public registration):

```bash
cd food-share-backend
npm run seed:admin -- "Jane Admin" admin@foodshare.org StrongPass123! "+1234567890" "YourCity"
```

**Seed sample Receiver/NGO demo data** (creates `Hope Harbor Shelter` with sample listings, requests, pickups, and history):

```bash
cd food-share-backend
npm run seed:receiver
```

| Demo Role | Email | Password |
| :--- | :--- | :--- |
| **Receiver (NGO)** | `contact@hopeharbor.org` | `HopeHarbor123!` |

### 4. Frontend Setup

Open a second terminal:

```bash
cd merged_frontend
npm install
cp .env.example .env
```

Edit `merged_frontend/.env`:

```env
VITE_API_BASE_URL=http://localhost:5000/api
VITE_GOOGLE_CLIENT_ID=
```

### 5. Run Locally

```bash
# Terminal 1 — Backend (http://localhost:5000)
cd food-share-backend
npm run dev

# Terminal 2 — Frontend (http://localhost:5173)
cd merged_frontend
npm run dev
```

Verify the API is running at `http://localhost:5000/api/health`.

---

## Frontend Routes

| Area | Routes |
| :--- | :--- |
| **Public & Auth** | `/`, `/login`, `/forgot-password`, `/reset-password`, `/register/account`, `/register/verify-email`, `/register/role`, `/register/details`, `/register/complete` |
| **Donor** | `/donor/dashboard`, `/donor/add-food`, `/donor/my-food`, `/donor/food/:id`, `/donor/requests`, `/donor/exchanges`, `/donor/impact`, `/donor/profile` |
| **Receiver (NGO)** | `/receiver/dashboard`, `/receiver/browse`, `/receiver/requests`, `/receiver/pickups`, `/receiver/history`, `/receiver/profile` |
| **Volunteer** | `/volunteer/dashboard`, `/volunteer/deliveries`, `/volunteer/history`, `/volunteer/impact`, `/volunteer/profile` |
| **Admin** | `/admin/dashboard`, `/admin/verifications`, `/admin/users`, `/admin/food`, `/admin/deliveries`, `/admin/reports` |

---

## Deployment

- **Frontend (Vercel):** Set the root directory to `merged_frontend`, build command `npm run build`, output directory `dist`, and configure `VITE_API_BASE_URL` (and optionally `VITE_GOOGLE_CLIENT_ID`). [vercel.json](merged_frontend/vercel.json) handles SPA rewrites and strict no-cache headers for `/sw.js` and `/registerSW.js`.
- **Backend (Render or similar Node host):** Set the root directory to `food-share-backend`, start command `npm start`, and configure all required environment variables. Set `CORS_ORIGIN` and `FRONTEND_URL` to your deployed frontend URL, and configure `RESEND_API_KEY` or `BREVO_API_KEY` since cloud hosts often restrict outbound SMTP ports.
- **Persistent Uploads Note:** Local disk uploads (`uploads/`) may reset on ephemeral cloud filesystems; consider migrating to cloud object storage (e.g., Cloudinary / S3) for long-term production media persistence.

---

## Roadmap / Future Ideas

- Cloud object storage (S3 / Cloudinary) for food photos and verification documents.
- WebSockets / Server-Sent Events (SSE) for instant live location and dispatch updates.
- Automated push notifications for urgent expiry alerts and incoming delivery requests.
- Exportable CSV/PDF impact reports for donors, NGOs, and admins.

---

## Contributing

Contributions are welcome!

1. Fork the repository.
2. Create a feature branch (`git checkout -b feature/your-feature`).
3. Commit your changes (`git commit -m "Add your feature"`).
4. Push to your branch (`git push origin feature/your-feature`).
5. Open a Pull Request.

---

## License

This project does not currently include a `LICENSE` file. Add a license (e.g., MIT) before distributing or reusing publicly.

---

<div align="center">

Built by **[Piyush Kumar Dewangan](https://github.com/PiyushKumarDewangan)**

If you find FoodShare useful, consider giving the repo a ⭐!

</div>
