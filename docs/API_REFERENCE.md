# RBPU Hub: Complete REST API Reference

All REST endpoints are served under `/api` (JSON unless uploading CSV/syllabus files). Protected routes require:
```http
Authorization: Bearer <jwt-token>
```
RBPU Hub enforces 4 roles in strict priority order: `superadmin > hod > teacher > student`.

---

## 1. Health & Overview Dashboards

### `GET /api/health`
Check API readiness (`Public`). Returns `{ "status": "ok" }`.

### `GET /api/dashboard/overview`
Return role-tailored ERP overview metrics, active Academic Year (`1 Aug–31 Jul`), Odd/Even active term, live IST date metadata, department stats, syllabus progress, leaves, upcoming events, and recent announcements.
- **Access:** `superadmin`, `hod`, `teacher` (`hod` and `teacher` data are strictly scoped to their department/assigned classes).

---

## 2. Authentication & Student Profile (`/api/auth`)

| Method | Path | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | Verify credentials and issue 7-day JWT + user profile |
| `GET` | `/api/auth/me` | All signed-in roles | Fetch signed-in user profile, `isClassAdvisor`, and live academic placement |
| `PATCH` | `/api/auth/profile` | `student` | Update personal info (phone, DOB, addresses, parents/guardian, Class 10/12 marks, hobbies) |
| `PUT` | `/api/auth/change-password` | All signed-in roles | Update current account password (`superadmin` clears `isFirstLogin`) |

---

## 3. Departments (`/api/departments`)

| Method | Path | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/departments` | `superadmin`, `hod`, `teacher` | List departments (`superadmin` all; `hod`/`teacher` own department) |
| `GET` | `/api/departments/teachers` | `superadmin` | List active faculty candidates for HOD assignment |
| `POST` | `/api/departments` | `superadmin` | Create department (`name`, `code`, optional `hod`) |
| `PUT` | `/api/departments/:id` | `superadmin` | Update department title, code, or HOD |
| `DELETE` | `/api/departments/:id` | `superadmin` | Delete department when free of classes/subjects/users |

---

## 4. Classes & Subjects (`/api/classes`, `/api/subjects`)

| Method | Path | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/classes` | All signed-in roles | List active-term classes (optional `?department`, `?semester`; supports `?includeAllTerms=true` for historical lookup) |
| `GET` | `/api/classes/:id/subjects` | All signed-in roles | List subjects belonging to a class |
| `GET` | `/api/classes/:id/faculty` | All signed-in roles | List faculty members teaching in a class |
| `POST` | `/api/classes` | `superadmin` | Create class (`name`, `department`, `semester`, `section`) |
| `PUT` | `/api/classes/:id` | `superadmin` | Update class details |
| `DELETE` | `/api/classes/:id` | `superadmin` | Delete empty class |
| `GET` | `/api/subjects` | `superadmin`, `hod`, `teacher`, `student` | List subjects scoped by role & active term |
| `GET` | `/api/subjects/teachers` | `superadmin` | List teachers assignable to subjects |
| `POST` | `/api/subjects` | `superadmin` | Create subject (Applied Sciences Sem 1–2 shared groups auto-sync via `sharedGroupId`) |
| `PUT` | `/api/subjects/:id` | `superadmin` | Update subject name, code, credits, weekly periods, roomType, or teacher |
| `DELETE` | `/api/subjects/:id` | `superadmin` | Delete subject if no marks or attendance exist |

---

## 5. Users, Directory, Student Services & Offline Fee Receipts (`/api/users`)

| Method | Path | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/users` | `superadmin`, `hod` | List users filtered by `role` (`faculty`/`hod`/`teacher`/`student`), `department` (HOD restricted to own dept), `class` (resolves Subject teachers + Class advisor for faculty), `active`, and `search` |
| `GET` | `/api/users/teachers` | `superadmin`, `hod` | List active faculty (`hod` scoped to own department) |
| `GET` | `/api/users/:id/profile-summary` | `superadmin`, `hod` | Complete student profile with Paid Fees (`feeCategory`/`feeDiscountPercent`), `receipts`, unified `performance` & `semesterResults`, and Hostel/Transport (`hod` own-dept only) |
| `POST` | `/api/users` | `superadmin` | Create `hod`, `teacher`, or `student` account |
| `PUT` | `/api/users/:id` | `superadmin` | Update account details (including toggling role between `teacher` and `hod`) |
| `PATCH` | `/api/users/:id/status` | `superadmin` | Activate or suspend an account |
| `PATCH` | `/api/users/:id/password` | `superadmin` | Admin password reset |
| `PATCH` | `/api/users/:id/remove-from-class` | `superadmin` | Unassign student from class (`removedFromClassAt`) |
| `POST` | `/api/users/students/upload` | `superadmin` | Bulk onboard up to 500 students from `.csv` |
| `PUT` | `/api/users/classes/:classId/advisor` | `superadmin` | Assign/clear department faculty or HOD as Class Advisor (Incharge), syncing open `advisor`-stage student reports |

### Fees, Concessions & Receipt Endpoints
- **`GET /api/users/me/services` (`student`):** Returns 8-semester fee ledger (Standard `₹50,000`, No Father `₹25,000`, No Parent `₹10,000`, `0%`/`10%`/`20%` discount, Hostel `₹20,000`, Transport `₹15,000`, Exam `₹1,500`), active semester progress, hostel/room, and student's `receipts`.
- **`POST /api/users/me/fee-claims` (`student`):** Submit an offline receipt claim (`requestType: "receipt_claim"`, unique `receiptNo`, `amounts`, `paymentMode`, `paidDate`, `remarks`) or a discrepancy complaint (`requestType: "fee_complaint"`). Enforces uniqueness (`409` on duplicate active `receiptNo`) and notifies active superadmins.
- **`PATCH /api/users/:id/services` (`superadmin`):** Update student `hostel`, `hostelRoom`, `usesTransport`, `feeCategory` (`standard` | `no_father` | `no_parent`), and `feeDiscountPercent` (`0` | `10` | `20`), resyncing unpaid head assessments.
- **`PATCH /api/users/:id/fees/:semester` (`superadmin`):** Record semester `paid` amounts (`{ academic, hostel, transportation, exam }`) with optional/recommended unique `receiptNo`, `paymentMode`, `paidDate`, and `remarks`; creates an `approved` `FeeReceipt` record atomically (`409` if duplicate `receiptNo`).
- **`GET /api/users/fee-receipts` (`superadmin`):** List receipts & student claims filtered by `status` (`pending` | `approved` | `rejected` | `all`), `source` (`admin` | `student_claim` | `all`), `semester`, `studentId`, and `search`, returning `{ receipts, pendingCount }`.
- **`PATCH /api/users/fee-receipts/:receiptId/review` (`superadmin`):** Approve or reject a pending student fee request (`{ action: "approve" | "reject", receiptNo, amounts, adminRemarks }`). Approving credits `semesterFees`, marks the unique receipt `approved`, and notifies the student.

---

## 6. Attendance (`/api/attendance`) & Marks (`/api/marks`)

| Method | Path | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/attendance` | `teacher`, `hod` | Record lecture-by-lecture attendance |
| `PUT` | `/api/attendance/:id` | `teacher`, `hod` | Edit attendance (marker or class advisor) |
| `GET` | `/api/attendance/class/:classId/students` | `superadmin`, `hod`, `teacher` | Fetch student roster for a class |
| `GET` | `/api/attendance/class/:classId` | `superadmin`, `hod`, `teacher` | View lecture attendance logs for a class |
| `GET` | `/api/attendance/student/me` | `student` | View subject percentages, shortage alerts, and attendance log |
| `POST` | `/api/marks` | `superadmin`, `hod`, `teacher` | Create marks entry (Theory `100`-mark scheme or Lab `50`-mark scheme) |
| `PUT` | `/api/marks/:id` | `superadmin`, `hod`, `teacher` | Update component marks (`allowPartial` / historical validation preserved) |
| `GET` | `/api/marks/class/:classId/subject/:subjectId` | `superadmin`, `hod`, `teacher` | Fetch class subject mark entries & totals |
| `GET` | `/api/marks/student/me` | `student` | Fetch student's semester-grouped Theory + Lab results, unified percentages, CGPA (`percentage ÷ 10`), and credits |

---

## 7. Timetable, Rooms & Faculty Leaves (`/api/timetable`, `/api/faculty`)

### Timetable (`/api/timetable`)
- `GET /config` (`superadmin`, `hod`, `teacher`) & `PUT /config` (`superadmin`): Manage RBPU 8-lecture timeline, lunch break, working days, and `autoFillLibraryGaps`.
- `GET /rooms` (`superadmin`, `hod`, `teacher`) & `POST / PUT / DELETE /rooms` (`superadmin`): Manage rooms across the 8 canonical room types.
- `GET /classes/:classId/data` & `GET /classes/:classId` (All roles, scoped): Retrieve class schedule & readiness data.
- `PATCH /classes/:classId/status` (`superadmin`): Publish or revert schedule between `draft` and `published` (emits live WebSocket updates).
- `POST /validate` (`superadmin`, `hod`, `teacher`) & `POST /generate` (`superadmin`): Pre-validate constraints and run heuristic generator.
- `PUT /entries/:id` (`superadmin`): Manual slot edit with room/teacher clash validation (`LIBRARY` support).
- `GET /faculty/:facultyId` (`superadmin`, `hod`, own `teacher`): Weekly faculty teaching schedule.
- `GET /conflicts` & `POST /revalidate` (`superadmin`): Detect overlaps or recheck published timetables after room/leave changes.
- `GET /classes/:classId/versions`, `GET /classes/:classId/versions/compare`, `POST /classes/:classId/versions/:versionId/restore`: Snapshot history, diffs, and rollback.

### Faculty Availability & Leaves (`/api/faculty`)
- `GET /availability` & `PUT /:id/availability` (`superadmin`, `hod`, `teacher`): Preferred slots & daily/weekly/consecutive caps.
- `GET /leaves`, `GET /:id/leave-analysis`, `POST /leaves` (`superadmin`, `hod`, `teacher`): Submit leave requests and compute affected timetable slots + conflict-free substitutes.
- `PATCH /leaves/:leaveId` (`superadmin`) & `DELETE /leaves/:leaveId` (`superadmin`, `hod`, `teacher`): Approve/reject leave with substitute assignment or withdraw own pending leave.

---

## 8. Syllabus Planner (`/api/syllabus`)

| Method | Path | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/syllabus/extract` | `superadmin` | Upload `.pdf` / `.txt` / `.md` / `.csv` syllabus to extract subjects, units, and hours |
| `POST` | `/api/syllabus/calculate` | `superadmin`, `hod`, `teacher` | Compute exact semester lecture plan from weekly teaching hours & holiday calendar |
| `GET` | `/api/syllabus` | All signed-in roles | List approved syllabi scoped to active term/role |
| `POST` | `/api/syllabus/approve` | `superadmin` | Approve syllabus units and monthly lecture targets |
| `GET` | `/api/syllabus/progress` | All signed-in roles | Track topic completion and behind-schedule flags |
| `PATCH` | `/api/syllabus/plans/:planId` | `superadmin` | Update `SubjectLecturePlan` unit/target overrides |
| `POST` | `/api/syllabus/plans/:planId/complete` | `superadmin`, `hod`, `teacher` | Toggle unit/topic completion |
| `POST` | `/api/syllabus/notify-behind` | Signed-in role | Alert faculty on behind-schedule lecture plans |

---

## 9. Announcements, Events, Notifications & Settings

- **`GET /api/announcements`** (`superadmin`, `hod`, `teacher`, `student`): Returns notices scoped by visibility & `targetRoles`.
- **`POST /api/announcements`** (`superadmin`, `hod`, `teacher`): Create university/dept/class announcement with role targeting (`superadmin` can target any scope/roles; `hod` own dept/classes targeting teachers & students; `teacher` own assigned/advised classes targeting students), emitting live `announcement:created` Socket.IO events.
- **`GET / PUT / POST / DELETE /api/events`**: Event & holiday calendar (`superadmin` / scoped `hod` / `teacher` management, student read).
- **`GET /api/notifications`, `PATCH /read-all`, `PATCH /:id/read`**: Personal persisted notifications synced in real time with `NotificationBell`.
- **`GET / PUT /api/settings`**: University passing percentage, attendance threshold, Theory marks components, default weekly Theory (`4`) / Lab (`2`) lectures, and current Odd/Even term settings.

---

## 10. Student Problem Reporting & Escalation (`/api/reports`)

| Method | Path | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/reports` | All signed-in roles | List reports scoped by role (`student` own + populated `studentClass`; `teacher` advised classes; `hod` advised classes + headed departments; `superadmin` reports reaching `admin`), plus counts & action permissions |
| `POST` | `/api/reports` | `student` | Raise a problem (`title`, `category`, `priority`, `description`); routes first to assigned Class Advisor, or auto-routes to HOD / Admin if unassigned |
| `GET` | `/api/reports/:id` | Scoped signed-in roles | Retrieve full report audit `timeline` and current role `permissions` (`canPromote`, `canFix`, `canCancel`) |
| `PATCH` | `/api/reports/:id/promote` | `teacher`, `hod` | Promote an open (`raised`) report from `advisor` to `hod` (or `admin` if no active HOD), or from `hod` to `admin`, with optional `note` |
| `PATCH` | `/api/reports/:id/fix` | `teacher`, `hod`, `superadmin` | Mark an open report `fixed` at its current escalation level with resolution remark |
| `PATCH` | `/api/reports/:id/cancel` | `student`, `teacher`, `hod`, `superadmin` | Cancel an open report (`student` own report; Advisor/HOD/Admin when authorized at current stage) |
