# RBPU Hub

**RBPU Hub** is a full-stack university ERP portal built for academic operations, live attendance tracking, theory & lab grading, automated timetable scheduling, syllabus lecture planning, fee & receipt management, multi-tier student problem reporting, and real-time institutional communication.

Pairing a **React 19** Single-Page Application with an **Express v5 + Socket.IO + MongoDB** REST & real-time API, RBPU Hub enforces a strict 4-tier role hierarchy (`superadmin > hod > teacher > student`) with tailored workspaces for **Super Admins**, **Heads of Department (HODs)**, **Teachers**, and **Students**.

---

## 1. System Architecture

```mermaid
flowchart TD
    Client["React 19 SPA with Vite and Tailwind CSS v4"]
    API["Express v5 REST API and Socket.IO Server"]
    DB[("MongoDB Atlas with Mongoose v9")]

    Client -->|REST API and WebSockets| API
    API -->|Mongoose ODM Queries| DB

    subgraph CoreEngines["Core University Domain Engines"]
        AY["1 Aug to 31 Jul Academic Year"]
        Prog["Student Semester Progression Math"]
        Grade["Theory 100 and Lab 50 Grading"]
        Fees["Fee Plans and Unique Offline Receipts"]
        Time["RBPU Heuristic Timetable Scheduler"]
        Syl["Syllabus Blueprint and Lecture Planner"]
        Place["Applied Sciences and Branch Placement"]
    end

    API -->|Invokes| AY
    API -->|Invokes| Prog
    API -->|Invokes| Grade
    API -->|Invokes| Fees
    API -->|Invokes| Time
    API -->|Invokes| Syl
    API -->|Invokes| Place
```

For full technical specifications, see [Architecture Documentation](docs/ARCHITECTURE.md).

---

## 2. Core Capabilities by Role (`superadmin > hod > teacher > student`)

### Super Admin Workspace
- **Overview & Governance Hub:** Academic Year (`1 Aug–31 Jul`), live IST date/time, department strength & attendance analytics, behind-schedule syllabus plans, upcoming events, and featured announcements (`GET /api/dashboard/overview`).
- **Departments, Classes & Subjects:** Manage university departments, assign HODs, administer Odd/Even active-term classes (Semesters 1–8) with Class Advisors (Incharges), and configure subjects with Applied Sciences shared groups.
- **Faculty & Student Directories:** Role/Department/Class/Status filtering for Teachers & HODs (`TeacherUsersPage`), search-first student directory (`StudentUsersPage`) with unified **View Profile** (Paid Fees, CGPA/Results, Hostel & Transport), account suspension, password resets, and 500-row CSV bulk onboarding.
- **Fees, Concessions & Offline Receipt Verification:** Manage **Standard (₹50,000)**, **No Father (₹25,000)**, and **No Parent (₹10,000)** tuition plans plus **10% / 20%** discounts alongside Hostel (`₹20,000`), Transport (`₹15,000`), and Exam (`₹1,500`) fees; assign unique offline receipt numbers; and verify or reject student-submitted offline receipt claims and fee complaints (`FeesHostelPage`).
- **Marks, Syllabus & Timetables:** Configure evaluation weights, enter/override marks, upload/extract syllabus PDFs and approve lecture plans, manage department rooms (`8 canonical room types` + domain labs), handle faculty leave substitutions, and generate/publish/restore draft & published timetables.
- **Problem Reporting & Resolution Desk:** Review escalated student problem reports promoted by Class Advisors and HODs, mark issues `Fixed` or `Cancelled` with resolution remarks, and filter reports by department, priority, and category.
- **Scoped Announcements & Events:** Post university-, department-, or class-wide announcements with granular `targetRoles` visibility (`HODs only`, `HODs & Teachers`, `All`) and manage institutional events.

### Head of Department (HOD) Workspace
- **HOD Overview & Own-Department Isolation:** Combines faculty teaching tools with departmental governance strictly scoped to the HOD's own/headed department(s) (`GET /api/dashboard/overview`).
- **Departmental Oversight & Escalated Reports:** View department faculty workloads, classes, student profiles (`View Profile` including paid fees, results, hostel), department timetables, attendance alerts, syllabus completion tracking, and handle student reports promoted from Class Advisors (`Fix`, `Cancel`, or `Promote` to Admin).
- **Scoped Announcements & Teaching:** Publish department- or class-scoped announcements targeted to Teachers and/or Students, plus mark attendance, enter marks, view weekly schedule, and submit leaves.

### Teacher Workspace
- **Teaching Dashboard:** Live view of today's classes, taught subjects, behind-schedule lecture alerts, leave status, open Class Advisor report counts, and weekly timetable.
- **Lecture Attendance, Marks & Class Advisor Reports:** Record lecture-by-lecture attendance (editable by marker or class advisor), enter multi-component Theory (100) / Practical Lab (50) marks for assigned classes, and act as first-tier reviewer (`Fix`, `Cancel`, or `Promote` to HOD) for reports in advised classes.
- **Syllabus & Class Announcements:** Track unit/topic lecture completion against monthly targets and post announcements restricted to assigned/advised classes.

### Student Workspace
- **Student Profile & Progress:** View calculated current semester, batch matriculation year, roll number, digital ID card, and update editable personal/guardian/school profile fields.
- **Unified Semester Results:** Inspect Semester 1–8 combined results with internal + external marks, unified total/percentage across Theory (`100`) and Lab (`50`) subjects, CGPA (`percentage ÷ 10`), earned credits, and `Pass` / `Reappear` status.
- **Attendance, Timetable & Syllabus:** Real-time attendance percentages with shortage alerts (< 75%), class weekly timetable, and subject syllabus unit/topic progress.
- **My Fees, Offline Receipts & Problem Reporting:** View active fee plan/discount, up-to-current-semester dues vs. paid totals, printable verified receipt slips, submit unique offline receipt claims/fee complaints (`POST /api/users/me/fee-claims`), and raise problem reports tracked live across `Class Advisor -> HOD -> Admin` escalation stages (`Raised`, `Fixed`, `Cancelled`).

---

## 3. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend Client** | React 19, Vite 8, React Router v7, Tailwind CSS v4, Motion, Recharts, Axios, Socket.IO Client, React Hot Toast |
| **Backend API & Realtime** | Node.js, Express v5, Socket.IO v4, Mongoose v9, JSON Web Tokens (JWT), bcryptjs, express-validator, Multer |
| **Database** | MongoDB / MongoDB Atlas with compound & partial unique indexes |
| **Testing & Quality** | Native Node.js Test Runner (`node --test`), Oxlint |

---

## 4. Repository Layout

```text
├── client/                     # React 19 Single Page Application
│   ├── src/
│   │   ├── components/         # UI primitives, dashboard widgets, NotificationBell, timetable tabs
│   │   ├── context/            # AuthContext & SocketContext real-time state
│   │   ├── hooks/              # useSocketEvent, useReportCounts, useLiveDateTimeLabel
│   │   ├── pages/              # 20+ workspace pages & role dashboards (SuperAdmin, HOD, Teacher, Student)
│   │   ├── services/           # Axios API client with Bearer JWT & timeout config
│   │   └── utils/              # Client formatters, classDisplay, roomTypes & fee structure helpers
│   ├── README.md
│   └── package.json
├── server/                     # Express v5 REST API + Socket.IO server
│   ├── config/                 # MongoDB connection setup
│   ├── controllers/            # 16 domain controllers
│   ├── middleware/             # JWT protect & role RBAC middleware
│   ├── models/                 # 19 Mongoose schemas
│   ├── routes/                 # 17 route modules + unit/E2E integration tests
│   ├── scripts/                # Seed, syllabus backfill, and student fee/receipt backfill scripts
│   ├── utils/                  # Academic calendar, grading, fees, placement, syllabus & scheduler engines
│   ├── socket.js               # Socket.IO JWT auth, room isolation & event dispatchers
│   ├── README.md
│   └── package.json
├── docs/                       # In-depth project documentation
│   ├── ACADEMIC_DOMAIN_LOGIC.md
│   ├── API_REFERENCE.md
│   ├── ARCHITECTURE.md
│   └── SECURITY_AND_DEPLOYMENT.md
└── README.md
```

---

## 5. Quickstart Guide

### Prerequisites
- Node.js v18+ (tested on Node v24)
- MongoDB instance or MongoDB Atlas connection string

### 1. Server Setup & Database Scripts
```bash
cd server
cp .env.example .env
npm install
npm run seed
npm run dev
```
Optional maintenance scripts in `server/scripts/`:
- `node scripts/populateSyllabiAndResetTimetable.js` — configures lecture plans & syllabus catalogs
- `node scripts/backfillStudentFees.js` — populates semester fee records (`~90%` paid through current semester, `~10%` current semester due) and unique `FeeReceipt` documents

### 2. Client Setup & Development
```bash
cd client
cp .env.example .env
npm install
npm run dev
```

---

## 6. Available Scripts

| Directory | Command | Description |
| :--- | :--- | :--- |
| `server` | `npm run dev` | Start backend Express + Socket.IO API with Nodemon (`http://localhost:5000`) |
| `server` | `npm start` | Start backend in production mode |
| `server` | `npm test` | Run backend unit/RBAC test suite (`node --test`, 77 tests) |
| `server` | `npm run seed` | Create initial `superadmin` account from `.env` |
| `client` | `npm run dev` | Start Vite dev server (`http://localhost:5173`) |
| `client` | `npm run build` | Bundle client production build into `client/dist/` |
| `client` | `npm run preview` | Preview production client build |
| `client` | `npm run lint` | Run static checks with Oxlint |

---

## 7. Academic Business Rules Summary

- **Academic Year & Terms (`Asia/Kolkata`):** Academic year runs **1 August – 31 July** (`YYYY-YY+1`). **Odd semesters (1, 3, 5, 7)** run **1 Aug – 10 Jan**; **Even semesters (2, 4, 6, 8)** run **11 Jan – 31 Jul**. Active classes, subjects, syllabi, timetables, and dashboard views automatically scope to the current term.
- **First-Year Foundation & Branch Placement:** Semester 1–2 students belong administratively to **Applied Sciences (`AS`)** with auto-shared curriculum (`sharedGroupId`), transitioning to `CSE`, `IT`, `ME`, or `CE` from Semester 3 through Semester 8 (`alumni` after Semester 8 ends on 31 July).
- **Theory (100) + Practical/Lab (50) Evaluation:**
  - Theory (`100`): $\lceil(\text{MST}_1+\text{MST}_2)/2\rceil (\le 24) + \lceil(\text{A}_1+\text{A}_2+\text{A}_3)/3\rceil (\le 10) + \lceil\text{Attendance}\rceil (\le 6) + \lceil\text{Final}\rceil (\le 60)$.
  - Lab / Practical (`50`): Practical (`10`) + Viva 1 (`10`) + Viva 2 (`10`) [Internal `30`] + Final Exam (`20`) [External `20`].
  - Combined across all subjects per semester for overall percentage and CGPA (`percentage ÷ 10`).
- **Fees, Concessions & Unique Receipts:** Default per-semester rates are **₹50,000 Academic** (**₹25,000** for No Father, **₹10,000** for No Parent; eligible for **10%** or **20%** academic discount), **₹20,000 Hostel**, **₹15,000 Transport**, and **₹1,500 Exam**. Offline submissions generate unique `FeeReceipt` numbers; students may submit offline receipt claims or fee queries for Super Admin verification.

For detailed mathematical specifications, see [Academic Domain Logic Guide](docs/ACADEMIC_DOMAIN_LOGIC.md).

---

## 8. In-Depth Documentation

- **[System Architecture & Design](docs/ARCHITECTURE.md)** — Tiers, 19-collection data model, 4-role RBAC matrix, Socket.IO architecture, and scheduling engine
- **[REST API Reference](docs/API_REFERENCE.md)** — Complete endpoint reference across all 17 mounted `/api/*` modules
- **[Academic Domain Logic](docs/ACADEMIC_DOMAIN_LOGIC.md)** — Calendar math, placement, Theory/Lab evaluation formulas, timetable heuristics, syllabus planning, and fee accounting
- **[Security & Deployment Guide](docs/SECURITY_AND_DEPLOYMENT.md)** — Hardening guidance, Nginx/WebSocket reverse proxy config, PM2 setup, and index checks
- **[Server Guide](server/README.md)** & **[Client Guide](client/README.md)**
