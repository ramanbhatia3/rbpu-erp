const assert = require('node:assert/strict')
const test = require('node:test')
const { getStudentAcademicProgress } = require('./studentAcademic')

test('runs Odd semester 1 Aug – 10 Jan and Even semester 11 Jan – 31 Jul', () => {
  assert.deepEqual(
    getStudentAcademicProgress(2023, new Date(2023, 7, 1)),
    { currentSemester: 1, academicStatus: 'studying', lastCompletedSemester: 0 },
  )
  assert.equal(
    getStudentAcademicProgress(2023, new Date(2024, 0, 10)).currentSemester,
    1,
  )
  assert.equal(
    getStudentAcademicProgress(2023, new Date(2024, 0, 11)).currentSemester,
    2,
  )
  assert.equal(
    getStudentAcademicProgress(2023, new Date(2024, 6, 31)).currentSemester,
    2,
  )
  assert.equal(
    getStudentAcademicProgress(2023, new Date(2024, 7, 1)).currentSemester,
    3,
  )
  assert.equal(
    getStudentAcademicProgress(2023, new Date(2026, 11, 3)).currentSemester,
    7,
  )
})

test('marks a student as alumni after semester eight completes on 31 July', () => {
  assert.deepEqual(
    getStudentAcademicProgress(2023, new Date(2027, 6, 31)),
    { currentSemester: 8, academicStatus: 'studying', lastCompletedSemester: 7 },
  )
  assert.deepEqual(
    getStudentAcademicProgress(2023, new Date(2027, 7, 1)),
    { currentSemester: null, academicStatus: 'alumni', lastCompletedSemester: 8 },
  )
})

test('reports students without a valid start year as unknown', () => {
  assert.equal(
    getStudentAcademicProgress(undefined).academicStatus,
    'unknown',
  )
})
