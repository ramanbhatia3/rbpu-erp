# RBPU Hub Web Client

The frontend application for RBPU Hub, built with **React 19**, **Vite 8**, **Tailwind CSS v4**, **Motion**, **Recharts**, and **Socket.IO Client**. It delivers real-time, dark-mode-native workspaces tailored to **Super Admins**, **Heads of Department (HODs)**, **Teachers**, and **Students**.

---

## 1. Directory Structure

```text
client/
├── public/                         # Static favicon and assets
├── src/
│   ├── assets/                     # University logo & campus artwork
│   ├── components/
│   │   ├── dashboard/              # Navigation, live header, overview widgets, notifications, student cards
│   │   │   ├── DashboardLayout.jsx
│   │   │   ├── DashboardWelcome.jsx
│   │   │   ├── DashboardWidgets.jsx
│   │   │   ├── NotificationBell.jsx
│   │   │   ├── StudentIdCard.jsx
│   │   │   └── StudentProfileCard.jsx
│   │   ├── timetable/              # Faculty availability & version diff/restore tabs
│   │   │   ├── AvailabilityGrid.jsx
│   │   │   ├── FacultyAvailabilityTab.jsx
│   │   │   └── TimetableVersionsTab.jsx
│   │   ├── ui/                     # Reusable UI primitives
│   │   │   ├── Badge.jsx
│   │   │   ├── Button.jsx
│   │   │   ├── Card.jsx
│   │   │   ├── ConfirmDialog.jsx
│   │   │   ├── EmptyState.jsx
│   │   │   ├── Input.jsx
│   │   │   ├── Loader.jsx
│   │   │   ├── Modal.jsx
│   │   │   ├── Select.jsx
│   │   │   ├── StatCard.jsx
│   │   │   └── Table.jsx
│   │   └── ProtectedRoute.jsx      # Role-based route guard
│   ├── context/
│   │   ├── AuthContext.jsx         # Authentication state & session bootstrap
│   │   ├── authContextValue.js
│   │   ├── SocketContext.jsx       # Live Socket.IO connection manager
│   │   ├── socketContextValue.js
│   │   ├── useAuth.js
│   │   └── useSocket.js
│   ├── hooks/
│   │   ├── useLiveDateTimeLabel.js # Real-time IST date & clock hook
│   │   ├── useReportCounts.js      # Live open student-report badge counts & Socket.IO sync
│   │   └── useSocketEvent.js       # Subscribes UI views cleanly to WebSocket events
│   ├── pages/                      # Workspace pages & role dashboards
│   │   ├── dashboards/
│   │   │   ├── HodDashboard.jsx
│   │   │   ├── StudentDashboard.jsx
│   │   │   ├── SuperAdminDashboard.jsx
│   │   │   └── TeacherDashboard.jsx
│   │   ├── AnnouncementsPage.jsx
│   │   ├── ChangePasswordPage.jsx
│   │   ├── ClassesPage.jsx
│   │   ├── DashboardPage.jsx
│   │   ├── DepartmentsPage.jsx
│   │   ├── EventsPage.jsx
│   │   ├── FeesHostelPage.jsx
│   │   ├── LoginPage.jsx
│   │   ├── ReportsPage.jsx         # Multi-tier problem reporting & escalation workspace
│   │   ├── SettingsPage.jsx
│   │   ├── StudentAttendancePage.jsx
│   │   ├── StudentMarksPage.jsx
│   │   ├── StudentServicePage.jsx
│   │   ├── StudentTimetablePage.jsx
│   │   ├── StudentUsersPage.jsx
│   │   ├── SubjectsPage.jsx
│   │   ├── SyllabusPage.jsx
│   │   ├── TeacherAttendancePage.jsx
│   │   ├── TeacherMarksPage.jsx
│   │   ├── TeacherUsersPage.jsx
│   │   ├── TimetablePage.jsx
│   │   └── UnauthorizedPage.jsx
│   ├── services/
│   │   └── api.js                  # Axios HTTP client with Bearer JWT interceptor
│   ├── utils/
│   │   ├── classDisplay.js         # Active Odd/Even term & cohort display formatters
│   │   ├── dashboardPath.js        # Role-aware dashboard path helpers
│   │   ├── roomTypes.js            # Canonical 8 university room types
│   │   └── studentServices.js      # Fee plans, discounts, currency & hostel formatters
│   ├── App.jsx                     # Root router & motion config
│   └── main.jsx                    # Application entry point
├── .oxlintrc.json                  # Oxlint rules config
├── index.html
├── package.json
└── vite.config.js
```

---

## 2. Technology Highlights

- **React 19 + Oxlint:** Strict hook and React Compiler-ready linting (`0` warnings/errors across source files).
- **Tailwind CSS v4:** Dark/light theme support (`dark:*`) across every dashboard card, modal, and responsive table.
- **Socket.IO Live Updates:** `NotificationBell`, announcements, dashboards, and published timetables refresh automatically over WebSockets (`useSocketEvent`).
- **Role-Based Routing:** Supports `/dashboard/superadmin/*`, `/dashboard/hod/*`, `/dashboard/teacher/*`, and `/dashboard/student/*`.

---

## 3. Environment Setup

Copy `.env.example` to `.env`:
```powershell
Copy-Item .env.example .env
```

| Variable | Description | Default |
| :--- | :--- | :--- |
| `VITE_API_URL` | Base URL for the Express REST API (Socket.IO derives its origin automatically) | `http://localhost:5000/api` |

---

## 4. Available Scripts

Run inside `client/`:

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Vite development server (`http://localhost:5173`) |
| `npm run build` | Compile minified production bundle into `client/dist/` |
| `npm run preview` | Preview production bundle locally |
| `npm run lint` | Run Oxlint across all client source files |

---

## 5. User Workspaces & Dashboards

### Super Admin Workspace (`/dashboard/superadmin/*`)
- **Overview (`SuperAdminDashboard`):** Live Academic Year & IST clock, active-term KPIs, behind-schedule syllabus plans, department strength comparison, pending leave requests, upcoming events, and featured notices.
- **Faculty & Student Directories (`TeacherUsersPage`, `StudentUsersPage`):** Role/Dept/Class/Status filter layout for faculty; search-first student lookup by Roll No / Student ID (`rollno@rbpu.in`) / filters with **View Profile** modal (Paid Fees, Plan, Semester Results, Hostel & Transport).
- **Classes & Subjects (`ClassesPage`, `SubjectsPage`):** Odd/Even term-filtered class table displaying Class, Section, Sem, Class Advisor (Incharge), and Edit/Delete actions.
- **Fees & Hostel (`FeesHostelPage`):** Fee structure KPIs, paginated student management modal (`Standard ₹50,000`, `No Father ₹25,000`, `No Parent ₹10,000`, `10%`/`20%` discount, Hostel, Transport, offline receipt assignment), and **Offline Receipts & Student Claims** verification queue.
- **Timetables, Syllabus & Settings (`TimetablePage`, `SyllabusPage`, `SettingsPage`):** PDF syllabus parsing & monthly planning, RBPU period timeline/room availability/leave substitutions, version history diff & restore, and active term configuration.
- **Escalated Problem Reports (`ReportsPage`):** Resolve or cancel escalated student issues promoted by Advisors/HODs with live quick-action count badges.

### HOD Workspace (`/dashboard/hod/*`)
- **Department Governance Overview (`HodDashboard`):** Own-department faculty workload, class syllabus completion, published timetable status, low-attendance alerts, open report counts, and personal teaching schedule.
- **Read-Only Directory, Academics & Reports (`ReportsPage`):** Read-only `TeacherUsersPage`, `StudentUsersPage` (with `View Profile`), `ClassesPage`, `SubjectsPage`, plus Attendance, Marks, Timetable, Syllabus tracking, department/class announcements, and HOD-level report resolution/promotion to Admin.

### Teacher Workspace (`/dashboard/teacher/*`)
- **Teaching Hub (`TeacherDashboard`):** Today's scheduled periods, taught subjects, advised-class badges, open Class Advisor report counts, and syllabus pacing alerts.
- **Marks, Attendance, Syllabus & Advisor Reports (`ReportsPage`):** Interactive component marks grid for Theory (`100`) & Lab (`50`) subjects, lecture attendance logging, unit/topic completion, class-scoped announcements, and first-line `Fix` / `Cancel` / `Promote to HOD` actions for advised classes.

### Student Workspace (`/dashboard/student/*`)
- **Dashboard & Profile (`StudentDashboard`, `StudentProfileCard`):** Matriculation progress, current semester, digital ID card, and editable personal/guardian/school profile.
- **Semester Results (`StudentMarksPage`):** Course/batch header, `Semester N` tabs, unified obtained/total marks, `CGPA = percentage ÷ 10`, earned credits box, and compact Subject/Type/Credits/Internal/External/Total/Grade/Remarks table.
- **My Fees, Hostel & Problem Reports (`StudentServicePage`, `ReportsPage`):** Assigned fee plan/discount card, due-till-current-semester KPIs, Semester 1–8 ledger, offline receipt & fee complaint submission modal, printable verified receipt slips, and a live escalation tracker showing `Raised`, `Fixed`, or `Cancelled` status across `Advisor -> HOD -> Admin`.
