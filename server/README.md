# RBPU Hub API Server

The backend service for RBPU Hub, built with **Node.js**, **Express v5**, **Mongoose v9**, and **Socket.IO v4**. It powers REST endpoints and live WebSocket rooms for 4-role academic operations (`superadmin > hod > teacher > student`), attendance, Theory/Lab evaluation, heuristic timetables, syllabus lecture planning, fee/receipt verification, and multi-tier student problem reporting.

---

## 1. Directory Structure

```text
server/
├── config/
│   └── db.js                       # MongoDB connection handler
├── controllers/                    # 16 domain controllers
│   ├── announcementController.js   # Scoped university / dept / class notices + targetRoles
│   ├── attendanceController.js     # Lecture attendance recording, edits, student history
│   ├── authController.js           # Login, JWT, profile, password change
│   ├── classController.js          # Active-term classes, subjects & faculty lookups
│   ├── dashboardController.js      # Role-tailored overview analytics (/api/dashboard/overview)
│   ├── departmentController.js     # Departments & HOD assignment
│   ├── eventController.js          # Institutional & scoped calendar events
│   ├── facultyController.js        # Availability preferences & leave/substitute management
│   ├── marksController.js          # Theory (100) + Lab (50) marks & unified results
│   ├── notificationController.js   # Persisted user notifications & read state
│   ├── reportController.js         # Student problem reporting & Advisor -> HOD -> Admin escalation
│   ├── settingsController.js       # University marks weights, thresholds & term calendar
│   ├── subjectController.js        # Subjects, credits & Applied Sciences shared groups
│   ├── syllabusController.js       # PDF/text extraction, approval & lecture progress
│   ├── timetableController.js      # RBPU scheduler, drafts, publish, versioning & conflicts
│   └── userController.js           # Users, CSV import, student profile summary, fees & FeeReceipt review
├── middleware/
│   └── authMiddleware.js           # JWT bearer verification & authorizeRoles guard
├── models/                         # 19 Mongoose schemas
│   ├── Announcement.js
│   ├── Attendance.js
│   ├── Class.js
│   ├── Department.js
│   ├── Event.js
│   ├── FeeReceipt.js
│   ├── Marks.js
│   ├── Notification.js
│   ├── Room.js
│   ├── Settings.js
│   ├── StudentReport.js
│   ├── Subject.js
│   ├── SubjectLecturePlan.js
│   ├── Syllabus.js
│   ├── TeacherLeave.js
│   ├── Timetable.js
│   ├── TimetableConfiguration.js
│   ├── TimetableVersion.js
│   └── User.js
├── routes/                         # 17 route modules + native node unit & E2E tests
├── scripts/
│   ├── backfillStudentFees.js      # Populate student semester fees (~90% paid) & receipts
│   ├── populateSyllabiAndResetTimetable.js
│   └── seed.js                     # Bootstrap initial superadmin account
├── utils/                          # Core academic & scheduling domain engines
│   ├── academicYear.js             # 1 Aug–31 Jul year; Odd (1 Aug–10 Jan) / Even (11 Jan–31 Jul) IST
│   ├── authValidation.js           # Shared express-validator error formatter
│   ├── calculations.js             # Theory (100) + Lab (50) calculation & performance combiner
│   ├── markingScheme.js            # Theory/Lab component metadata & detection rules
│   ├── marksEligibility.js         # Cross-semester & program marks eligibility checks
│   ├── notifications.js            # Notification persistence + Socket.IO dispatch helpers
│   ├── roles.js                    # 4-role priority helpers (superadmin > hod > teacher > student)
│   ├── roomTypes.js                # 8 canonical university room types & alias normalizer
│   ├── studentAcademic.js          # Current semester progression & alumni status
│   ├── studentPlacement.js         # Automatic Applied Sciences (Sem 1–2) & branch (Sem 3–8) sync
│   ├── studentServices.js          # Fee plans (50k/25k/10k), 10%/20% discounts, 8-sem ledger
│   ├── subjectSyllabusCatalog.js   # Structured default syllabus units/topics & weekly defaults
│   ├── syllabusPlanner.js          # Compressed PDF text extractor, working days & monthly pacing
│   └── timetableScheduler.js       # 8-lecture RBPU timeline, consecutive labs, library gap fill & versions
├── socket.js                       # Socket.IO server, room memberships & targeted event emitters
└── index.js                        # App entrypoint, route mounts, startup migrations & daily sync
```

---

## 2. Prerequisites & Environment Setup

- **Node.js:** v18+ (tested on Node v24)
- **MongoDB:** MongoDB 6.0+ or MongoDB Atlas cluster URI

Copy `.env.example` to `.env`:
```powershell
Copy-Item .env.example .env
```

| Variable | Description | Example |
| :--- | :--- | :--- |
| `PORT` | Backend HTTP + WebSocket port | `5000` |
| `CLIENT_URL` | Comma-separated allowed CORS origins | `http://localhost:5173` |
| `MONGO_URI` | MongoDB connection URI | `mongodb://localhost:27017/rbpu-hub` |
| `JWT_SECRET` | HMAC secret for signing JWTs | `<secure-random-string>` |
| `SUPERADMIN_NAME` | Initial Super Admin display name | `Admin RBPU` |
| `SUPERADMIN_EMAIL` | Initial Super Admin login email | `admin@example.com` |
| `SUPERADMIN_PASSWORD` | Initial password (max 72 bytes) | `<secure-password>` |

---

## 3. Getting Started

1. **Install dependencies:** `npm install`
2. **Seed Super Admin:** `npm run seed`
3. **Run test suite (`node --test`, 77 tests):** `npm test`
4. **Start dev server:** `npm run dev`
5. **Start production server:** `npm start`

---

## 4. Key Server Capabilities

- **4-Role Priority & HOD Isolation (`utils/roles.js`):** Supports `superadmin > hod > teacher > student`, keeping HODs strictly within their assigned department across user directories, overviews, announcements, attendance, and student profiles.
- **Active-Term & Placement Sync (`index.js`, `utils/academicYear.js`):** Aligns academic year to `1 Aug – 31 Jul` and filters active workflows by Odd (`1 Aug – 10 Jan`: Sem 1, 3, 5, 7) vs. Even (`11 Jan – 31 Jul`: Sem 2, 4, 6, 8) terms in IST.
- **Unified Theory + Lab Grading (`utils/calculations.js`):** Combines 100-mark Theory components and 50-mark Lab components proportionally into overall semester percentage and CGPA (`percentage ÷ 10`).
- **Fee Concessions, Discounts & Unique Offline Receipts (`models/FeeReceipt.js`, `utils/studentServices.js`):** Enforces Standard (`₹50,000`), No Father (`₹25,000`), and No Parent (`₹10,000`) fee plans with `10%`/`20%` discount support, partial unique receipt indexing across active `FeeReceipt` records, and full student claim / admin verification workflows.
- **Real-Time Socket.IO Engine (`socket.js`):** Authenticates WebSocket handshakes with JWTs and isolates broadcasts into `user:*`, `role:*`, `department:*`, `department-hod:*`, `class:*`, `advisor:*`, and `teacher-class:*` rooms.
- **Multi-Tier Problem Reporting (`controllers/reportController.js`):** Routes student issues from Class Advisor to Department HOD to Super Admin (with auto-routing fallback when an advisor/HOD is unassigned and multi-department HOD governance).

---

## 5. API Documentation

For full endpoint paths, payload schemas, query parameters, and RBAC rules, see [REST API Reference](../docs/API_REFERENCE.md).
