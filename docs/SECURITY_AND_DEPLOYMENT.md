# Security Posture & Production Deployment Guide

This guide outlines authentication controls, RBAC isolation, production hardening recommendations, Nginx/WebSocket reverse proxying, PM2 deployment, and required database indexes for **RBPU Hub**.

---

## 1. Current Security Controls

- **Password Hashing:** `bcryptjs` with work factor `12` (`User.js` pre-save hook); plaintext inputs capped at `72` bytes to prevent bcrypt truncation/DoS (`authRoutes.js` & `userRoutes.js`).
- **Sensitive Field Exclusion:** `User.password` uses `select: false` and is stripped in `toJSON`.
- **Stateless JWT Verification:** Bearer tokens signed with HMAC (`expiresIn: '7d'`), verified on both HTTP routes (`authMiddleware.js`) and WebSocket handshakes (`socket.js`). Suspended users (`isActive: false`) are blocked immediately on next request/handshake.
- **4-Role Priority & Resource Isolation:** Enforces `superadmin > hod > teacher > student` across Express routes (`authorizeRoles`) and controller-level own-department / class-advisor / subject-teacher ownership checks, verified by E2E negative isolation suites (`securityIsolation.e2e.test.js`, `reportRoutes.test.js`) covering unauthenticated `401` and cross-role/cross-department `403` denials across marks, attendance, faculty, subjects, timetable, rooms, events, and student problem reports.
- **Input Validation & File Limits:** All routes enforce `express-validator` sanitization/regex escaping (`escapeSearchRegex`), Multer limits CSV imports to `1 MB` and syllabus PDFs to `5 MB` (`memoryStorage`), and `FeeReceipt` validates format + database-level uniqueness.

---

## 2. Recommended Production Hardening

> [!CAUTION]
> **1. Add Authentication Rate Limiting**
> `/api/auth/login` should be protected against brute-force attempts in production using `express-rate-limit`:
> ```javascript
> const rateLimit = require('express-rate-limit')
> const loginLimiter = rateLimit({
>   windowMs: 15 * 60 * 1000,
>   max: 15,
>   message: { message: 'Too many login attempts. Please try again later.' },
> })
> router.post('/login', loginLimiter, ...)
> ```

> [!WARNING]
> **2. Token Storage & XSS Defense**
> Client JWT tokens are currently stored in browser `localStorage` for SPA/WebSocket convenience. For strict environments, pair strict Content Security Policy (CSP) headers with an `HttpOnly`, `SameSite=Strict`, `Secure` cookie flow.

> [!NOTE]
> **3. HTTP Security Headers (`helmet`)**
> Register `helmet()` early in `server/index.js` before API routes to harden CORS/CSP/HSTS/Clickjacking defaults.

---

## 3. Production Deployment Architecture

```mermaid
flowchart TD
    Client["Client Browser"] -->|HTTPS and WSS Port 443| Nginx["Nginx Reverse Proxy and TLS Termination"]

    subgraph ServerHost["Application Host"]
        Dist["React Vite Build in client dist"]
        NodeApp["PM2 Managed Node.js Server Port 5000"]
    end

    Nginx -->|Static SPA Assets| Dist
    Nginx -->|REST API and WebSocket Proxy| NodeApp
    NodeApp -->|TLS MongoDB Wire Protocol| Atlas[("MongoDB Atlas Cluster")]
```

---

## 4. Deployment Checklist

### Step 1: Configure Production `.env` Files
**`server/.env`:**
```ini
PORT=5000
NODE_ENV=production
CLIENT_URL=https://portal.example.com
MONGO_URI=mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/<db>?retryWrites=true&w=majority
JWT_SECRET=<64-char-random-secret>
SUPERADMIN_NAME=Admin RBPU
SUPERADMIN_EMAIL=admin@example.com
SUPERADMIN_PASSWORD=<strong-password>
```

**`client/.env`:**
```ini
VITE_API_URL=https://portal.example.com/api
```

### Step 2: Build Client & Verify Quality
```bash
cd client
npm ci
npm run lint
npm run build
```

### Step 3: Start API Server (`server/`)
> [!IMPORTANT]
> Because Socket.IO keeps in-memory room state per worker by default, run a single worker instance unless you attach a Socket.IO Redis adapter (`@socket.io/redis-adapter`).

```bash
cd server
npm ci --omit=dev
npm run seed
pm2 start index.js --name rbpu-api
pm2 save
```

### Step 4: Nginx Reverse Proxy (REST + Socket.IO WebSockets)
```nginx
server {
    listen 80;
    server_name portal.rbpu.in;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name portal.rbpu.in;

    ssl_certificate /etc/letsencrypt/live/portal.rbpu.in/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/portal.rbpu.in/privkey.pem;

    root /var/www/rbpu-hub/client/dist;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:5000/api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /socket.io/ {
        proxy_pass http://127.0.0.1:5000/socket.io/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_cache_bypass $http_upgrade;
    }
}
```

---

## 5. Production Database Backup & Index Verification

1. **Automated Snapshots:** Enable continuous cloud backups in MongoDB Atlas or periodic `mongodump --uri="$MONGO_URI" --gzip`.
2. **Critical Unique & Query Indexes:**
   ```javascript
   db.users.createIndex({ email: 1 }, { unique: true })
   db.users.createIndex({ role: 1, department: 1, class: 1 })
   db.attendances.createIndex({ class: 1, subject: 1, date: 1, lectureNo: 1 }, { unique: true })
   db.marks.createIndex({ student: 1, subject: 1, semester: 1, academicYear: 1 }, { unique: true })
   db.feereceipts.createIndex(
     { receiptNo: 1 },
     {
       unique: true,
       partialFilterExpression: {
         receiptNo: { $exists: true, $gt: "" },
         status: { $in: ["pending", "approved"] },
       },
     }
   )
   db.notifications.createIndex({ recipient: 1, isRead: 1, createdAt: -1 })
   db.studentreports.createIndex({ reportCode: 1 }, { unique: true })
   db.studentreports.createIndex({ department: 1, status: 1, currentLevel: 1 })
   ```
