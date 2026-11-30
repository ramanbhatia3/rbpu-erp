const assert = require('node:assert/strict')
const test = require('node:test')
const settingsRoutes = require('./settingsRoutes')
const syllabusRoutes = require('./syllabusRoutes')
const timetableRoutes = require('./timetableRoutes')
const Timetable = require('../models/Timetable')
const TimetableVersion = require('../models/TimetableVersion')
const { CANONICAL_ROOM_TYPES } = require('../utils/roomTypes')

const runValidationStack = async (router, method, path, body, params = {}) => {
  const layer = router.stack.find(
    (item) => item.route && item.route.path === path && item.route.methods[method],
  )
  assert.ok(layer, `${method.toUpperCase()} ${path} route should exist`)

  const middlewares = layer.route.stack.slice(2, -1).map((item) => item.handle)
  const req = { body: structuredClone(body), params: structuredClone(params), query: {} }
  let statusCode = 200
  let jsonPayload = null
  let ended = false

  const res = {
    status(code) {
      statusCode = code
      return this
    },
    json(payload) {
      jsonPayload = payload
      ended = true
      return this
    },
  }

  for (const middleware of middlewares) {
    if (ended) break
    await new Promise((resolve, reject) => {
      let settled = false
      const done = (err) => {
        if (settled) return
        settled = true
        if (err) reject(err)
        else resolve()
      }

      try {
        const result = middleware(req, res, done)
        if (ended) {
          done()
        } else if (result && typeof result.then === 'function') {
          result.then(() => {
            if (ended) done()
          }, reject)
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  return { req, statusCode, body: jsonPayload }
}

test('settingsRoutes validates minSemesterLectures and theory/lab weekly defaults', async () => {
  const ok = await runValidationStack(settingsRoutes, 'put', '/', {
    attendanceThreshold: 75,
    passingPercentage: 40,
    minSemesterLectures: 45,
    defaultTheoryWeeklyLectures: 3,
    defaultLabWeeklyLectures: 1,
  })
  assert.equal(ok.statusCode, 200)

  const invalid = await runValidationStack(settingsRoutes, 'put', '/', {
    attendanceThreshold: 75,
    passingPercentage: 40,
    defaultTheoryWeeklyLectures: 0,
  })
  assert.equal(invalid.statusCode, 400)
})

test('timetableRoutes accepts all 8 canonical room types and new config options', async () => {
  for (const type of CANONICAL_ROOM_TYPES) {
    const res = await runValidationStack(timetableRoutes, 'post', '/rooms', {
      name: `Test ${type}`,
      capacity: 80,
      type,
    })
    assert.equal(res.statusCode, 200, `Room type ${type} should pass validation`)
  }

  const omittedCapRes = await runValidationStack(timetableRoutes, 'post', '/rooms', {
    name: 'Default Capacity Room',
    type: 'Classroom',
  })
  assert.equal(omittedCapRes.statusCode, 200)

  const configOk = await runValidationStack(timetableRoutes, 'put', '/config', {
    startTime: '09:00',
    endTime: '16:30',
    lectureDuration: 50,
    slotGapMinutes: 1,
    numberOfPeriods: 8,
    minDailyPeriodsPerClass: 4,
    maxDailyPeriodsPerClass: 9,
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    breaks: [{ name: 'Break', startTime: '12:21', endTime: '13:10' }],
    lunch: { startTime: '', endTime: '' },
  })
  assert.equal(configOk.statusCode, 200)
})

test('syllabusRoutes approve allows minimumLectures + unit/topic payload without forcing requiredHours > 0', async () => {
  const validId = '507f1f77bcf86cd799439011'
  const ok = await runValidationStack(syllabusRoutes, 'post', '/approve', {
    classId: validId,
    subjects: [
      {
        subject: validId,
        minimumLectures: 45,
        weeklyTarget: 3,
        requiredHours: 0,
        units: [{ title: 'Unit 1: Basics', topics: ['Intro', 'Overview'], hours: 8 }],
      },
    ],
  })
  assert.equal(ok.statusCode, 200)
})

test('TimetableVersion accepts requires_revalidation snapshot status during pre-overwrite backups', async () => {
  const versionDoc = new TimetableVersion({
    classId: '507f1f77bcf86cd799439011',
    versionNumber: 1,
    action: 'pre_overwrite',
    status: 'requires_revalidation',
    entries: [
      {
        entryType: 'library',
        label: 'LIBRARY',
        subjectId: null,
        teacherId: null,
        roomId: null,
        day: 'Monday',
        period: 3,
        startTime: '10:41',
        endTime: '11:30',
      },
    ],
  })

  await assert.doesNotReject(() => versionDoc.validate())
})

test('timetableRoutes validates autoFillLibraryGaps and LIBRARY slot updates', async () => {
  const validId = '507f1f77bcf86cd799439011'

  const cfgOk = await runValidationStack(timetableRoutes, 'put', '/config', {
    startTime: '09:00',
    endTime: '16:30',
    lectureDuration: 50,
    numberOfPeriods: 8,
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    autoFillLibraryGaps: true,
  })
  assert.equal(cfgOk.statusCode, 200)

  const cfgBad = await runValidationStack(timetableRoutes, 'put', '/config', {
    startTime: '09:00',
    endTime: '16:30',
    lectureDuration: 50,
    numberOfPeriods: 8,
    workingDays: ['Monday'],
    autoFillLibraryGaps: 'not-a-boolean',
  })
  assert.equal(cfgBad.statusCode, 400)

  const libUpdateOk = await runValidationStack(
    timetableRoutes,
    'put',
    '/entries/:id',
    {
      entryType: 'library',
      day: 'Monday',
      period: 3,
      teacherId: '',
      subjectId: '',
      roomId: '',
    },
    { id: validId },
  )
  assert.equal(libUpdateOk.statusCode, 200)

  const libDoc = new Timetable({
    classId: validId,
    academicSession: '2026-27',
    day: 'Monday',
    period: 3,
    startTime: '10:41',
    endTime: '11:30',
    entryType: 'library',
    label: 'LIBRARY',
    subjectId: null,
    teacherId: null,
    roomId: null,
  })
  await assert.doesNotReject(() => libDoc.validate())
})

test('syllabusRoutes allows students and teachers to read syllabus and blocks students from writes', () => {
  const getRoleStatus = (method, path, role) => {
    const layer = syllabusRoutes.stack.find(
      (item) => item.route && item.route.path === path && item.route.methods[method],
    )
    assert.ok(layer, `${method.toUpperCase()} ${path} should exist`)
    const authorizeMiddleware = layer.route.stack[1].handle
    let statusCode = 200
    let passedNext = false
    const req = { user: { role } }
    const res = {
      status(code) {
        statusCode = code
        return this
      },
      json() {
        return this
      },
    }
    authorizeMiddleware(req, res, () => {
      passedNext = true
    })
    return { statusCode, passedNext }
  }

  for (const role of ['superadmin', 'teacher', 'student']) {
    assert.deepEqual(getRoleStatus('get', '/', role), { statusCode: 200, passedNext: true })
    assert.deepEqual(getRoleStatus('get', '/progress', role), { statusCode: 200, passedNext: true })
  }

  assert.equal(getRoleStatus('post', '/approve', 'student').statusCode, 403)
  assert.equal(getRoleStatus('post', '/plans/:planId/complete', 'student').statusCode, 403)
  assert.deepEqual(getRoleStatus('post', '/plans/:planId/complete', 'teacher'), { statusCode: 200, passedNext: true })
})
