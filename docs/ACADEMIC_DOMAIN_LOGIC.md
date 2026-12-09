# Academic Operations & Domain Business Logic

RBPU Hub encodes university statutory rules directly into pure, unit-tested domain modules. This guide documents the academic calendar, student progression & placement, dual Theory/Lab grading formulas, syllabus planning, timetable heuristics, and fee accounting rules.

---

## 1. Academic Year & Active Semester Calendar

Evaluated in Indian Standard Time (`Asia/Kolkata`), the institutional academic year runs from **1 August to 31 July**, split into two active terms:

- **Odd Term (Semesters 1, 3, 5, 7):** **1 August – 10 January**
- **Even Term (Semesters 2, 4, 6, 8):** **11 January – 31 July**

### Algorithm (`server/utils/academicYear.js`)
```text
Given IST Date (year, month [1..12], day [1..31]):

AcademicYear:
  startYear = (month >= 8) ? year : (year - 1)
  AcademicYear = startYear + "-" + String(startYear + 1).slice(-2)

ActiveSemesterTerm:
  if (month == 1 and day >= 11) OR (month >= 2 and month <= 7) -> "even" (Sem 2, 4, 6, 8)
  else -> "odd" (Sem 1, 3, 5, 7)
```

### Calendar Examples
| IST Date | Academic Year | Active Term | Active Semesters |
| :--- | :---: | :---: | :---: |
| **15 August 2026** | `2026-27` | Odd | 1, 3, 5, 7 |
| **3 December 2026** | `2026-27` | Odd | 1, 3, 5, 7 |
| **15 January 2027** | `2026-27` | Even | 2, 4, 6, 8 |
| **20 July 2027** | `2026-27` | Even | 2, 4, 6, 8 |
| **1 August 2027** | `2027-28` | Odd | 1, 3, 5, 7 |

Classes, subjects, syllabi, timetables, and dashboard widgets filter automatically to the active term's semesters.

---

## 2. Student Progression & Semester Math

A student's live semester is derived from their matriculation year (`startingYear`) and does not rely on manual semester promotions (`server/utils/studentAcademic.js`):

- **Cohort Start:** Semester 1 begins **1 August** of `startingYear`.
- **Formula:**
  $$\text{isEven} = (\text{month} = 1 \land \text{day} \ge 11) \lor (2 \le \text{month} \le 7)$$
  $$\text{cycleStartYear} = \begin{cases} \text{year} & \text{if } \text{month} \ge 8 \\ \text{year} - 1 & \text{otherwise} \end{cases}$$
  $$\text{Term} = 2 \times (\text{cycleStartYear} - \text{startingYear}) + (\text{isEven} \; ? \; 2 : 1)$$
- **Alumni Transition:** When $\text{Term} > 8$ (after 31 July following Semester 8), `academicStatus` transitions to `alumni` with `currentSemester = null` and `lastCompletedSemester = 8`.

### Progression Snapshot (as of December 2026, Odd Term)
| Batch (`startingYear`) | Calculation | Current Semester | Status |
| :---: | :---: | :---: | :---: |
| **2026** | $2 \times 0 + 1 = 1$ | Semester 1 | Studying |
| **2025** | $2 \times 1 + 1 = 3$ | Semester 3 | Studying |
| **2024** | $2 \times 2 + 1 = 5$ | Semester 5 | Studying |
| **2023** | $2 \times 3 + 1 = 7$ | Semester 7 | Studying |
| **2022** | $2 \times 4 + 1 = 9$ | — | **Alumni** |

---

## 3. Department Placement & Foundation Years

Students follow a foundation-to-branch placement pipeline (`server/utils/studentPlacement.js`):

```mermaid
flowchart TD
    Admit["Student Admitted to CSE, IT, ME, or CE"] --> Year1["First Year: Semesters 1 and 2"]
    Year1 --> AS["Department: Applied Sciences AS"]
    AS --> Shared["Shared Foundation Subjects via sharedGroupId"]
    Shared --> Year2["Second Year Onward: Semesters 3 to 8"]
    Year2 --> Branch["Branch Department: CSE, IT, ME, or CE"]
    Branch --> Alumni["Graduated Alumni Status after Sem 8"]
```

- **Semesters 1–2:** Administratively placed in **Applied Sciences (`AS`)** under their program cohort name. Foundation subjects created in `AS` synchronize across peer branch classes via `sharedGroupId`.
- **Semesters 3–8:** Placed in their target degree department (`CSE`, `IT`, `ME`, `CE`).
- **Sync Safety:** Automated startup and daily placement sync skips students explicitly unassigned from a class unless manually re-enrolled (`removedFromClassAt` guard).

---

## 4. Dual Theory (100) + Practical/Lab (50) Evaluation Scheme

Evaluated via `server/utils/markingScheme.js` and `server/utils/calculations.js`, RBPU Hub supports both Theory subjects and Practical/Lab courses and aggregates them proportionally per semester and overall.

### A. Theory Subjects (`100` Marks Total)
| Category | Components | Component Max | Group Max | Group Key |
| :--- | :--- | :---: | :---: | :--- |
| **Mid-Semester Tests** | MST 1, MST 2 | 24 each | **24** (Internal) | `mst` |
| **Assignments** | Assignment 1, 2, 3 | 10 each | **10** (Internal) | `assignment` |
| **Attendance** | Attendance | 6 | **6** (Internal) | `attendance` |
| **End-Semester Exam** | Final Exam | 60 | **60** (External) | `final` |

$$\text{Theory Total} = \lceil (\text{MST}_1 + \text{MST}_2) / 2 \rceil + \lceil (A_1 + A_2 + A_3) / 3 \rceil + \lceil \text{Att} \rceil + \lceil \text{Final} \rceil \le 100$$

### B. Practical / Lab Subjects (`50` Marks Total)
Detected automatically when `subject.isLab`, `subject.type` is `Lab` / `Practical`, or subject name/code matches lab/practical/workshop (`defaultLabMarksComponents`):

| Category | Component Name | Max Marks | Group Key |
| :--- | :--- | :---: | :--- |
| **Internal Lab Assessment (30)** | Practical, Viva 1, Viva 2 | 10 + 10 + 10 = **30** | `lab_internal` |
| **External Evaluation (20)** | Final Exam | **20** | `lab_external` |

Historical `Lab Record` and `External Practical Exam` entries remain supported seamlessly.

### C. Combined Result & CGPA Calculation (`marksController.js`, `StudentMarksPage.jsx`)
- Marks across Theory (`100`) and Lab (`50`) subjects are summed directly into a unified **Semester Result** (`totalObtained / totalMax`), combined **Percentage**, and **CGPA** (`percentage ÷ 10`), along with **Credits** earned vs. registered.
- Student result status evaluates to `pass`, `fail`, or `incomplete` against the university passing threshold in `Settings` (default `40%`).

---

## 5. Student Fee Structure, Concessions & Unique Offline Receipts

Managed by `server/utils/studentServices.js` and `server/models/FeeReceipt.js`:

### Standard Fee Package & Academic Concessions (Per Semester)
| Fee Head | Plan / Condition | Amount / Semester |
| :--- | :--- | :---: |
| **Academic Tuition (Standard)** | Default student plan (`standard`) | **₹50,000** |
| **Academic Tuition (No Father)** | Single parent concession (`no_father`) | **₹25,000** |
| **Academic Tuition (No Parent)** | Full concession (`no_parent`) | **₹10,000** |
| **Discount Eligibility** | `0%`, `10%`, or `20%` applied to academic tuition (`feeDiscountPercent`) | Applied to Academic Base |
| **Hostel Fee** | Applicable when assigned to any of 4 campus hostels | **₹20,000** |
| **Transportation Fee** | Applicable when `usesTransport == true` | **₹15,000** |
| **Examination Fee** | Standard per-semester exam fee | **₹1,500** |

$$\text{Computed Academic Fee} = \text{round}\big(\text{Base}(\text{feeCategory}) \times (1 - \text{feeDiscountPercent} / 100)\big)$$

### Offline Receipts & Student Verification Workflow
1. **Unique Receipt Index:** Active (`pending` or `approved`) `FeeReceipt` records enforce a globally unique `receiptNo` (trimmed & uppercased) across all students and semesters via MongoDB partial unique indexing (`status: { $in: ['pending', 'approved'] }`).
2. **Admin Fee Submission:** When Super Admin records offline fee payments (`PATCH /api/users/:id/fees/:semester`), attaching a unique `receiptNo` creates an `approved` receipt document alongside updating `studentServices.semesterFees`.
3. **Student Receipt Claim / Complaint:** Students paying offline can submit their unique `receiptNo` and amount breakdown (`receipt_claim`) or raise a fee discrepancy query (`fee_complaint`) via `POST /api/users/me/fee-claims`, creating a `pending` `FeeReceipt` request.
4. **Admin Verification Queue:** Super Admin reviews pending claims (`PATCH /api/users/fee-receipts/:receiptId/review`), either verifying & marking paid (crediting `semesterFees` and notifying the student) or rejecting with remarks.
5. **Unpaid Assessment Sync vs. Historical Snapshots:** Updating a student's fee plan or facility updates unpaid head assessments (`paid === 0`) automatically while leaving settled/partially paid semester snapshots untouched.

---

## 6. Timetable Scheduling & Syllabus Pacing Engines

- **Heuristic Timetable Engine (`server/utils/timetableScheduler.js`):**
  - Default RBPU timeline supports **8 lectures/day (`09:00–16:30`)** with a single **12:21–13:10** lunch break.
  - Enforces teacher availability & `maxConsecutivePeriods`, exact room matching across **8 canonical room types** (`server/utils/roomTypes.js`), consecutive lab blocks that never cross lunch/breaks, balanced daily loads, optional `LIBRARY` internal gap filling, and **draft / published** publishing with diff/restore snapshots (`TimetableVersion`).
- **Syllabus Lecture Planner (`server/utils/syllabusPlanner.js`):**
  - Parses compressed `.pdf`, `.txt`, `.md`, or `.csv` syllabi into structured units/topics and allocates monthly lecture targets proportionally across working days excluding holiday events (`4/wk` Theory, `2/wk` Practical defaults).

---

## 7. Multi-Tier Student Problem Reporting & Escalation

Managed by `server/models/StudentReport.js` and `server/controllers/reportController.js`:

1. **Three-Tier Routing (`advisor` → `hod` → `admin`):**
   - When a student submits a problem (`status: 'raised'`), the system inspects their `Class.advisor` and `Department.hod`.
   - If the class has an active Class Advisor, the report starts at `currentLevel = 'advisor'`.
   - If no active advisor exists, it auto-routes to `hod` (or directly to `admin` if no active HOD is appointed), logging a `System` audit entry.
2. **Escalation, Resolution & Cancellation:**
   - Only the authorized actor at `currentLevel` can `promote` or `fix` the report.
   - `promote` moves `advisor -> hod` (or `admin` when no active HOD) and `hod -> admin`, appending the promoted stage to `reachedLevels` so each tier retains audit visibility.
   - `fix` transitions `status` to `'fixed'` with `resolvedBy`, `resolvedAt`, and `resolutionNote`.
   - `cancel` transitions open (`'raised'`) reports to `'cancelled'` by the owning student or authorized reviewer at the active tier.
3. **Advisor Sync & Multi-Department HOD Governance:**
   - Assigning a new Class Advisor via `PUT /api/users/classes/:classId/advisor` synchronizes existing open `advisor`-stage reports on that class.
   - An HOD appointed across multiple departments (`Department.hod`) can view and act on reports across all headed departments while cross-department HOD access remains denied (`403`).
