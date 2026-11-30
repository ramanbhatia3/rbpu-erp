const assert = require('node:assert/strict')
const test = require('node:test')
const zlib = require('zlib')
const {
  calculateSemesterLecturePlan,
  extractTextFromPdfBuffer,
  getSemesterDateWindow,
  parseSyllabusTextHeuristically,
} = require('./syllabusPlanner')

test('calculates exact semester lectures from teaching hours, duration, and working days minus holidays', () => {
  // 2026-08-03 (Mon) to 2026-08-14 (Fri) = 10 Mon-Fri days, minus 1 holiday = 9 teaching days.
  const plan = calculateSemesterLecturePlan({
    semesterStartDate: '2026-08-03',
    semesterEndDate: '2026-08-14',
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    nonTeachingEvents: [{ date: '2026-08-10', endDate: '2026-08-10' }],
    requiredHours: 45,
    lectureDurationMinutes: 45,
    today: new Date('2026-08-08T12:00:00Z'),
  })

  assert.equal(plan.availableTeachingDays, 9)
  assert.equal(plan.availableTeachingWeeks, 1.8)
  // 45 hours * 60 / 45 min = 60 lectures
  assert.equal(plan.minimumLectures, 60)
  assert.equal(plan.weeklyTarget, Math.ceil(60 / 1.8))
  assert.equal(plan.monthlyTargets.reduce((sum, item) => sum + item.targetLectures, 0), 60)
  assert.ok(plan.expectedCompletedByToday > 0)
})

test('distributes lectures across multiple months proportional to working days', () => {
  const plan = calculateSemesterLecturePlan({
    semesterStartDate: '2026-08-01',
    semesterEndDate: '2026-11-30',
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    nonTeachingEvents: [],
    requiredHours: 45,
    lectureDurationMinutes: 50,
    today: new Date('2026-09-15T12:00:00Z'),
  })

  assert.equal(plan.minimumLectures, 54)
  assert.equal(plan.monthlyTargets.length, 4)
  assert.equal(plan.monthlyTargets.reduce((sum, item) => sum + item.targetLectures, 0), 54)
})

test('parses syllabus subjects, units, hours, and lab flags cleanly without inventing missing hours', () => {
  const sampleText = `
    BTCS501 - Database Management Systems (45 Hours)
    Unit 1: ER Model & Relational Algebra (12 Hours)
    Keys, normalization, relational calculus
    BTCS502 - DBMS Lab
    Unit 1: SQL Queries
  `
  const result = parseSyllabusTextHeuristically(sampleText)
  assert.equal(result.subjects.length, 2)
  assert.equal(result.subjects[0].code, 'BTCS501')
  assert.equal(result.subjects[0].requiredHours, 45)
  assert.equal(result.subjects[0].needsManualReview, false)
  assert.equal(result.subjects[1].type, 'Lab')
  assert.equal(result.subjects[1].requiredHours, 0)
  assert.equal(result.subjects[1].needsManualReview, true)
})

test('extracts selectable text from FlateDecode-compressed PDF streams', () => {
  const streamContent = 'BT (BTCS501 - Operating Systems 40 Hours) Tj ET'
  const compressed = zlib.deflateSync(Buffer.from(streamContent, 'latin1'))
  const pdfBuffer = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length 99 >>\nstream\n', 'latin1'),
    compressed,
    Buffer.from('\nendstream\nendobj', 'latin1'),
  ])

  const text = extractTextFromPdfBuffer(pdfBuffer)
  assert.ok(text.includes('BTCS501 - Operating Systems 40 Hours'))
})

test('uses custom semester dates from Settings when available', () => {
  const custom = getSemesterDateWindow(5, '2026-27', {
    oddSemesterStart: '2026-07-20',
    oddSemesterEnd: '2026-12-10',
  })
  assert.deepEqual(custom, {
    semesterStartDate: '2026-07-20',
    semesterEndDate: '2026-12-10',
  })
})

test('supports direct minimumLecturesOverride from admin settings across semester months', () => {
  const plan = calculateSemesterLecturePlan({
    semesterStartDate: '2026-08-01',
    semesterEndDate: '2026-11-30',
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    nonTeachingEvents: [],
    requiredHours: 0,
    minimumLecturesOverride: 45,
    lectureDurationMinutes: 50,
    today: new Date('2026-09-15T12:00:00Z'),
  })

  assert.equal(plan.minimumLectures, 45)
  assert.equal(plan.requiredHours, 37.5)
  assert.equal(plan.monthlyTargets.reduce((sum, item) => sum + item.targetLectures, 0), 45)
})
