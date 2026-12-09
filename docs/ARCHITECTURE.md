# System Architecture & Technical Design: RBPU Hub

RBPU Hub is an enterprise university management portal architected as a decoupled React + Express + Socket.IO + MongoDB application serving **Super Admins**, **HODs**, **Teachers**, and **Students**.

---

## 1. High-Level Architecture

1. **Presentation Layer (Client):** React 19 SPA compiled by Vite 8, styled with Tailwind CSS v4 (light & dark themes), animated with `motion/react`, and kept synchronized over WebSockets (`socket.io-client`).
2. **Application & Real-Time Layer (Server):** Express v5 REST API paired with Socket.IO v4 (`server/socket.js`), JWT stateless auth, 4-role RBAC middleware, `express-validator` validation, Multer uploads (CSV & Syllabus PDFs), and modular academic engines.
3. **Persistence Layer (MongoDB):** 19 Mongoose v9 schemas enforcing uniqueness and referential integrity at both database index and controller levels.

```mermaid
flowchart TB
    subgraph ClientLayer["Frontend Client Layer"]
        UI["Tailwind CSS v4 UI and Widgets"]
        Router["React Router v7 Protected Routes"]
        Context["AuthContext and SocketContext"]
        Axios["Axios REST Client and Socket Hooks"]
        UI --> Router
        Router --> Context
        Context --> Axios
    end

    subgraph APILayer["Backend API and Realtime Layer"]
        Middleware["JWT protect and authorizeRoles RBAC"]
        Controllers["16 Domain Controllers"]
        Engines["Calendar, Marks, Fees and Scheduler Engines"]
        Realtime["Socket.IO Room Dispatcher"]
        Middleware --> Controllers
        Controllers --> Engines
        Controllers --> Realtime
    end

    subgraph DataLayer["Persistence Layer in MongoDB Atlas"]
        CoreDB[("Users, Departments, Classes, Subjects")]
        AcademicDB[("Attendance, Marks, Syllabus, LecturePlans")]
        ScheduleDB[("Timetable, Config, Versions, Rooms, Leaves")]
        FinanceDB[("FeeReceipts, Reports, Announcements, Events, Notifications, Settings")]
    end

    Axios -->|HTTPS JSON and Bearer JWT| Middleware
    Controllers --> CoreDB
    Controllers --> AcademicDB
    Controllers --> ScheduleDB
    Controllers --> FinanceDB
```

---

## 2. Entity-Relationship Model & Collections

```mermaid
erDiagram
    Department ||--o{ Class : "offers"
    Department ||--o{ Subject : "hosts"
    Department ||--o{ User : "employs and enrolls"
    Department ||--o| User : "headed by HOD"
    Department ||--o{ Room : "owns"

    Class ||--o{ Subject : "curriculum"
    Class ||--o{ User : "enrolled students"
    Class ||--o| User : "Class Advisor"
    Class ||--o{ Attendance : "tracks"
    Class ||--o{ Timetable : "scheduled in"
    Class ||--o{ TimetableVersion : "snapshots"

    User ||--o{ Marks : "scored and entered"
    User ||--o{ FeeReceipt : "student and verifier"
    User ||--o{ TeacherLeave : "leave and substitute"
    User ||--o{ StudentReport : "raises and resolves"
    User ||--o{ Notification : "receives"

    Subject ||--o{ Syllabus : "units and topics"
    Subject ||--o{ SubjectLecturePlan : "monthly pacing"
    Subject ||--o{ Marks : "evaluated for"
    Room ||--o{ Timetable : "assigned to"
```

### All 19 Database Collections
| Collection | Purpose | Key Indexes & Notes |
| :--- | :--- | :--- |
| **User** | Superadmin, HOD, Teacher, and Student accounts + `studentServices` (feeCategory, feeDiscountPercent, hostel, transport, `semesterFees`) | Unique `email`; `select: false` password; placement sync |
| **FeeReceipt** | Offline fee submission receipts & student receipt claim/complaint requests | Partial unique `{ receiptNo: 1 }` (`status` in `pending`, `approved`) |
| **StudentReport** | Student problems with `advisor -> hod -> admin` escalation (`raised`, `fixed`, `cancelled`), priority & timeline audit log | Unique `reportCode`; indexed on `student`, `department`, `class`, `status`, `currentLevel` |
| **Department** | Departments (`AS`, `CSE`, `IT`, `ME`, `CE`) & HOD reference | Unique uppercase `code` |
| **Class** | Semester cohorts (1–8), section & academic year | Compound lookup & `advisor` ref |
| **Subject** | Curriculum courses (`Theory` / `Lab`, `credits`, `weeklyPeriods`, `roomType`) | `sharedGroupId` for AS foundation courses |
| **Attendance** | Lecture-wise student attendance | Unique `{ class, subject, date, lectureNo }` |
| **Marks** | Multi-component Theory (`100`) & Lab (`50`) marks | Unique `{ student, subject, semester, academicYear }` |
| **Syllabus** | Approved unit/topic blueprints extracted or defined per subject | Links `department`, `class`, `subject` |
| **SubjectLecturePlan** | Monthly lecture targets & completed topic tracking | Evaluates behind-schedule lecture pacing |
| **Timetable** | Weekly scheduled class/subject/teacher/room slots (`draft` / `published`) | Indexed on `classId`, `teacherId`, `roomId` |
| **TimetableConfiguration** | Working days, 8-period timeline (`09:00–16:30`), `12:21–13:10` break, `autoFillLibraryGaps` | Immutable singleton `key: "university"` |
| **TimetableVersion** | Pre-overwrite & published timetable history snapshots | Supports comparison diff & restore |
| **Room** | Physical rooms across 8 canonical `roomTypes` with capacity & sharing | Unique `name` |
| **TeacherLeave** | Faculty leave dates, status, affected slots & substitute assignments | Linked to `User` (`teacher`, `substituteTeacher`) |
| **Settings** | Passing %, attendance threshold, grading components, weekly Theory/Lab defaults | Immutable singleton `key: "university"` |
| **Announcement** | Scoped notices (`university` / `department` / `class`) & `targetRoles` | Real-time broadcast filtering |
| **Event** | Academic calendar events & holidays | Compound `{ date, endDate }` |
| **Notification** | In-app notifications pushed to `NotificationBell` via Socket.IO | `{ recipient, isRead, createdAt }` |

---

## 3. 4-Role Access Control (`superadmin > hod > teacher > student`)

```mermaid
flowchart LR
    Request["Incoming HTTP Request"] --> Protect["Middleware: protect JWT check"]
    Protect --> RBAC["Middleware: authorizeRoles guard"]
    RBAC --> Scope["Department or Class Isolation Check"]
    Scope --> Validate["express-validator checkValidation"]
    Validate --> Action["Controller Handler"]
```

| Resource / Action | Super Admin | HOD | Teacher | Student |
| :--- | :---: | :---: | :---: | :---: |
| **Role Priority Level (`roles.js`)** | `4` | `3` | `2` | `1` |
| **Overview Analytics (`GET /dashboard/overview`)** | Campus-wide | Own Department + Teaching | Personal Teaching | Student Dashboard |
| **Departments, Classes, Subjects, Rooms, Settings** | Full CRUD | Own Dept Read (Classes/Subjects) | Read Assigned Scope | Read Assigned Class |
| **Faculty & Student Directory (`GET /users`)** | Full Directory & CRUD | Own Dept Read-Only + Profile View | ❌ | ❌ |
| **Fees, Discounts & Offline Receipt Review** | Full Management & Verify | View Student Profile Fees (Own Dept) | ❌ | View Own + Submit Claims/Complaints |
| **Attendance Marking & Editing** | Read Overview | Assigned Classes / Advisees | Assigned Subjects / Advisor | Personal Log Only |
| **Marks Entry (Theory 100 / Lab 50)** | All Students | Assigned Subjects | Assigned Subjects | Personal Report Card & CGPA |
| **Syllabus & Lecture Progress** | Approve & Manage | Dept Read + Complete Own | Complete Assigned | Read Class Syllabus |
| **Timetables & Faculty Leaves** | Generate, Publish, Leave Approval | Dept Read + Submit Own Leave | View Personal + Submit Leave | View Published Class Timetable |
| **Announcements** | Any Scope / Role Preset | Own Dept / Classes (`teacher`, `student`) | Assigned / Advised Classes (`student`) | Read Scoped Only |
| **Problem Reports** | Fix / Cancel Any Reached Admin | Fix / Cancel / Promote to Admin (Headed Dept) | Fix / Cancel / Promote to HOD (Advised Class) | Raise, View & Cancel Own Open Report |

---

## 4. Real-Time WebSocket Architecture (`server/socket.js`)

Upon connecting with a valid Bearer JWT, each Socket.IO client is placed automatically into server-verified isolation rooms:
- `user:<id>` — Personal notifications (`notification:new`, `notification:read`) & account updates
- `role:<role>` — Role-level updates (`role:superadmin`, `role:hod`, `role:teacher`, `role:student`)
- `department:<deptId>`, `department-teacher:<deptId>`, `department-hod:<deptId>` — Department announcements and HOD report updates
- `class:<classId>`, `teacher-class:<classId>`, `advisor:<id>` — Class announcements, live timetable updates (`timetable:updated`), and report updates (`report:updated`)
