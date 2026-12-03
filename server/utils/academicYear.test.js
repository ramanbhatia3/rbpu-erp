const assert = require('node:assert/strict')
const test = require('node:test')
const {
  getActiveSemesterTerm,
  getActiveTermSemesters,
  getCurrentAcademicYear,
} = require('./academicYear')
const Settings = require('../models/Settings')
const Timetable = require('../models/Timetable')

test('academic year runs 1 Aug – 31 Jul and splits Odd (1 Aug – 10 Jan) / Even (11 Jan – 31 Jul) in IST', () => {
  assert.equal(
    getCurrentAcademicYear(new Date('2026-11-16T20:01:45+05:30')),
    '2026-27',
  )
  assert.equal(
    getCurrentAcademicYear(new Date('2025-03-15T12:00:00+05:30')),
    '2024-25',
  )
  assert.equal(
    getCurrentAcademicYear(new Date('2025-07-31T12:00:00+05:30')),
    '2024-25',
  )
  assert.equal(
    getCurrentAcademicYear(new Date('2025-08-01T00:00:00+05:30')),
    '2025-26',
  )

  assert.equal(getActiveSemesterTerm(new Date('2026-08-01T09:00:00+05:30')), 'odd')
  assert.equal(getActiveSemesterTerm(new Date('2026-12-03T15:00:00+05:30')), 'odd')
  assert.equal(getActiveSemesterTerm(new Date('2027-01-10T23:00:00+05:30')), 'odd')
  assert.equal(getActiveSemesterTerm(new Date('2027-01-11T09:00:00+05:30')), 'even')
  assert.equal(getActiveSemesterTerm(new Date('2027-07-31T18:00:00+05:30')), 'even')
  assert.deepEqual(getActiveTermSemesters('odd'), [1, 3, 5, 7])
  assert.deepEqual(getActiveTermSemesters('even'), [2, 4, 6, 8])
})

test('Mongoose defaults ignore the query context passed during upserts', () => {
  const queryContext = {}
  const currentAcademicYear = getCurrentAcademicYear()

  assert.equal(
    Settings.schema.path('currentAcademicYear').defaultValue.call(queryContext, queryContext),
    currentAcademicYear,
  )
  assert.equal(
    Timetable.schema.path('academicSession').defaultValue.call(queryContext, queryContext),
    currentAcademicYear,
  )
})
