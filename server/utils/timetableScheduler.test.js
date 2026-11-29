const assert = require('node:assert/strict')
const test = require('node:test')
const {
  buildDailyPeriodTemplates,
  buildDayTimeline,
  generateSchedulesForClasses,
  validateManualSlotChange,
} = require('./timetableScheduler')

const baseConfig = {
  startTime: '09:00',
  endTime: '16:00',
  lectureDuration: 50,
  numberOfPeriods: 7,
  workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  breaks: [{ name: 'Morning Break', startTime: '11:30', endTime: '12:00' }],
  lunch: { startTime: '13:40', endTime: '14:20' },
  maxDailyPeriodsPerTeacher: 6,
}

test('dynamically calculates period timings skipping breaks and lunch', () => {
  const periods = buildDailyPeriodTemplates(baseConfig)
  assert.equal(periods.length, 7)
  assert.equal(periods[0].startTime, '09:00')
  assert.equal(periods[0].endTime, '09:50')
  assert.equal(periods[2].endTime, '11:30')
  // Period 4 starts after the 11:30-12:00 break.
  assert.equal(periods[3].startTime, '12:00')
  assert.equal(periods[4].endTime, '13:40')
  // Period 6 starts after the 13:40-14:20 lunch.
  assert.equal(periods[5].startTime, '14:20')
  assert.equal(periods[6].endTime, '16:00')

  const timeline = buildDayTimeline(baseConfig)
  assert.equal(timeline.filter((item) => item.kind === 'break').length, 1)
  assert.equal(timeline.filter((item) => item.kind === 'lunch').length, 1)
  assert.equal(timeline.filter((item) => item.kind === 'period').length, 7)
})

test('coordinates multiple sections without teacher or room double-booking', () => {
  const deptId = 'dept-cse'
  const secA = { _id: 'class-a', name: 'CSE', semester: 5, section: 'A', department: deptId }
  const secB = { _id: 'class-b', name: 'CSE', semester: 5, section: 'B', department: deptId }
  const teacher1 = { _id: 't1', name: 'Prof. Sharma', maxLecturesPerDay: 6, maxLecturesPerWeek: 20 }
  const teacher2 = { _id: 't2', name: 'Prof. Kaur', maxLecturesPerDay: 6, maxLecturesPerWeek: 20 }

  const subjectsByClass = new Map([
    ['class-a', [
      { _id: 'sub-a1', name: 'DBMS', weeklyPeriods: 4, teacher: teacher1._id, roomType: 'Classroom' },
      { _id: 'sub-a2', name: 'OS', weeklyPeriods: 4, teacher: teacher2._id, roomType: 'Classroom' },
    ]],
    ['class-b', [
      { _id: 'sub-b1', name: 'DBMS', weeklyPeriods: 4, teacher: teacher1._id, roomType: 'Classroom' },
      { _id: 'sub-b2', name: 'OS', weeklyPeriods: 4, teacher: teacher2._id, roomType: 'Classroom' },
    ]],
  ])

  const rooms = [
    { _id: 'room-101', name: 'Room 101', type: 'Classroom', capacity: 60, department: deptId, isAvailable: true },
    { _id: 'room-102', name: 'Room 102', type: 'Classroom', capacity: 60, department: deptId, isAvailable: true },
  ]

  const result = generateSchedulesForClasses({
    classes: [secA, secB],
    subjectsByClass,
    rooms,
    existingTimetableEntries: [],
    enrolledCountsByClass: new Map([['class-a', 55], ['class-b', 50]]),
    teachersById: new Map([['t1', teacher1], ['t2', teacher2]]),
    configuration: baseConfig,
    academicSession: '2026-27',
  })

  assert.equal(result.success, true)
  assert.equal(result.entries.length, 16)

  // Verify zero teacher, room, or class collisions.
  const teacherSlots = new Set()
  const roomSlots = new Set()
  const classSlots = new Set()

  for (const entry of result.entries) {
    const tKey = `${entry.teacherId}:${entry.day}:${entry.period}`
    const rKey = `${entry.roomId}:${entry.day}:${entry.period}`
    const cKey = `${entry.classId}:${entry.day}:${entry.period}`
    assert.equal(teacherSlots.has(tKey), false)
    assert.equal(roomSlots.has(rKey), false)
    assert.equal(classSlots.has(cKey), false)
    teacherSlots.add(tKey)
    roomSlots.add(rKey)
    classSlots.add(cKey)
  }
})

test('schedules consecutive lab blocks without spanning across a break or lunch', () => {
  const deptId = 'dept-cse'
  const secA = { _id: 'class-a', name: 'CSE', semester: 5, section: 'A', department: deptId }
  const teacher1 = { _id: 't1', name: 'Prof. Lab', maxLecturesPerDay: 6, maxLecturesPerWeek: 20 }

  const subjectsByClass = new Map([
    ['class-a', [
      {
        _id: 'sub-lab',
        name: 'DBMS Lab',
        type: 'Lab',
        isLab: true,
        roomType: 'Computer Lab',
        weeklyPeriods: 2,
        requiresConsecutivePeriods: true,
        consecutivePeriodCount: 2,
        teacher: teacher1._id,
      },
    ]],
  ])

  const rooms = [
    { _id: 'lab-1', name: 'Lab 1', type: 'Computer Lab', capacity: 40, department: deptId, isAvailable: true },
  ]

  const result = generateSchedulesForClasses({
    classes: [secA],
    subjectsByClass,
    rooms,
    existingTimetableEntries: [],
    enrolledCountsByClass: new Map([['class-a', 35]]),
    teachersById: new Map([['t1', teacher1]]),
    configuration: baseConfig,
    academicSession: '2026-27',
  })

  assert.equal(result.success, true)
  assert.equal(result.entries.length, 2)
  assert.equal(result.entries[0].day, result.entries[1].day)
  assert.equal(result.entries[1].period, result.entries[0].period + 1)
  // Must be directly contiguous in time (end of slot 1 === start of slot 2, no break between them).
  assert.equal(result.entries[0].endTime, result.entries[1].startTime)
})

test('rejects generation with clear explanation when room capacity is too small', () => {
  const deptId = 'dept-cse'
  const secA = { _id: 'class-a', name: 'CSE', semester: 5, section: 'A', department: deptId }
  const teacher1 = { _id: 't1', name: 'Prof. A', maxLecturesPerDay: 6, maxLecturesPerWeek: 20 }

  const result = generateSchedulesForClasses({
    classes: [secA],
    subjectsByClass: new Map([
      ['class-a', [{ _id: 's1', name: 'Algorithms', weeklyPeriods: 3, teacher: 't1' }]],
    ]),
    rooms: [
      { _id: 'r1', name: 'Room 101', type: 'Classroom', capacity: 30, department: deptId, isAvailable: true },
    ],
    existingTimetableEntries: [],
    enrolledCountsByClass: new Map([['class-a', 55]]),
    teachersById: new Map([['t1', teacher1]]),
    configuration: baseConfig,
    academicSession: '2026-27',
  })

  assert.equal(result.success, false)
  assert.ok(result.errors.some((msg) => msg.includes('capacity >= 55')))
})

test('supports explicitly shared rooms across departments and rejects unauthorized departments', () => {
  const deptCse = 'dept-cse'
  const deptIt = 'dept-it'
  const deptMe = 'dept-me'
  const teacher1 = { _id: 't1', name: 'Prof. A', maxLecturesPerDay: 6, maxLecturesPerWeek: 20 }

  const sharedRoom = {
    _id: 'lab-shared',
    name: 'Shared Lab',
    type: 'Computer Lab',
    capacity: 50,
    department: deptCse,
    sharedDepartments: [deptIt],
    isAvailable: true,
  }

  const itResult = generateSchedulesForClasses({
    classes: [{ _id: 'c-it', name: 'IT', semester: 3, department: deptIt }],
    subjectsByClass: new Map([
      ['c-it', [{ _id: 's1', name: 'Python Lab', type: 'Lab', isLab: true, roomType: 'Computer Lab', weeklyPeriods: 2, requiresConsecutivePeriods: true, consecutivePeriodCount: 2, teacher: 't1' }]],
    ]),
    rooms: [sharedRoom],
    existingTimetableEntries: [],
    enrolledCountsByClass: new Map([['c-it', 40]]),
    teachersById: new Map([['t1', teacher1]]),
    configuration: baseConfig,
    academicSession: '2026-27',
  })
  assert.equal(itResult.success, true)

  const meResult = generateSchedulesForClasses({
    classes: [{ _id: 'c-me', name: 'ME', semester: 3, department: deptMe }],
    subjectsByClass: new Map([
      ['c-me', [{ _id: 's2', name: 'CAD Lab', type: 'Lab', isLab: true, roomType: 'Computer Lab', weeklyPeriods: 2, requiresConsecutivePeriods: true, consecutivePeriodCount: 2, teacher: 't1' }]],
    ]),
    rooms: [sharedRoom],
    existingTimetableEntries: [],
    enrolledCountsByClass: new Map([['c-me', 40]]),
    teachersById: new Map([['t1', teacher1]]),
    configuration: baseConfig,
    academicSession: '2026-27',
  })
  assert.equal(meResult.success, false)
})

test('validateManualSlotChange blocks teacher and room double-booking', () => {
  const entryToEdit = { _id: 'e1', classId: 'c1', day: 'Monday', period: 1 }
  const allEntries = [
    entryToEdit,
    { _id: 'e2', classId: 'c2', day: 'Tuesday', period: 2, teacherId: 't1', roomId: 'r1' },
  ]

  const result = validateManualSlotChange({
    entry: entryToEdit,
    targetDay: 'Tuesday',
    targetPeriod: 2,
    targetTeacherId: 't1',
    targetRoom: { _id: 'r1', name: 'Room 101', type: 'Classroom', capacity: 60, department: 'd1', isAvailable: true },
    targetSubject: { _id: 's1', name: 'Math', type: 'Theory', roomType: 'Classroom' },
    classRecord: { _id: 'c1', department: 'd1' },
    enrolledCount: 40,
    allEntries,
    configuration: baseConfig,
  })

  assert.equal(result.valid, false)
  assert.equal(result.errors.length, 2)
})

const {
  diffTimetableVersions,
  findTeacherLeaveConflictsAndSubstitutes,
  validateScheduleEntries,
} = require('./timetableScheduler')

test('enforces maxConsecutivePeriods and prioritizes preferredSlots for teachers', () => {
  const deptId = 'dept-cse'
  const secA = { _id: 'class-a', name: 'CSE', semester: 5, section: 'A', department: deptId }
  const teacher1 = {
    _id: 't1',
    name: 'Prof. Preferred',
    maxLecturesPerDay: 4,
    maxLecturesPerWeek: 20,
    maxConsecutivePeriods: 2,
    preferredSlots: ['Wednesday:1', 'Wednesday:2'],
    availability: ['unavailable:Monday'],
  }

  const result = generateSchedulesForClasses({
    classes: [secA],
    subjectsByClass: new Map([
      ['class-a', [
        { _id: 's1', name: 'Compiler Design', weeklyPeriods: 4, teacher: 't1', roomType: 'Classroom' },
      ]],
    ]),
    rooms: [
      { _id: 'r1', name: 'Room 201', type: 'Classroom', capacity: 60, department: deptId, isAvailable: true },
    ],
    existingTimetableEntries: [
      { _id: 'ex1', classId: 'other-class', teacherId: 't1', roomId: 'r9', day: 'Tuesday', period: 1 },
      { _id: 'ex2', classId: 'other-class', teacherId: 't1', roomId: 'r9', day: 'Tuesday', period: 2 },
    ],
    enrolledCountsByClass: new Map([['class-a', 45]]),
    teachersById: new Map([['t1', teacher1]]),
    configuration: baseConfig,
    academicSession: '2026-27',
  })

  assert.equal(result.success, true)
  // Must never schedule on unavailable Monday or Period 3 on Tuesday (would make 3 consecutive).
  assert.equal(result.entries.some((e) => e.day === 'Monday'), false)
  assert.equal(result.entries.some((e) => e.day === 'Tuesday' && e.period === 3), false)

  // validateManualSlotChange must also reject placing t1 into Tuesday Period 3.
  const manualViolation = validateManualSlotChange({
    entry: { _id: 'edit-1', classId: 'class-a', day: 'Thursday', period: 1 },
    targetDay: 'Tuesday',
    targetPeriod: 3,
    targetTeacherId: 't1',
    targetTeacher: teacher1,
    targetRoom: { _id: 'r1', name: 'Room 201', type: 'Classroom', capacity: 60, department: deptId, isAvailable: true },
    targetSubject: { _id: 's1', name: 'Compiler Design', type: 'Theory', roomType: 'Classroom' },
    classRecord: secA,
    enrolledCount: 45,
    allEntries: [
      { _id: 'ex1', classId: 'other-class', teacherId: 't1', roomId: 'r9', day: 'Tuesday', period: 1 },
      { _id: 'ex2', classId: 'other-class', teacherId: 't1', roomId: 'r9', day: 'Tuesday', period: 2 },
    ],
    configuration: baseConfig,
  })
  assert.equal(manualViolation.valid, false)
  assert.ok(manualViolation.errors.some((msg) => msg.includes('consecutive period limit')))
})

test('diffTimetableVersions identifies added, removed, and modified slots', () => {
  const v1 = [
    { day: 'Monday', period: 1, startTime: '09:00', endTime: '09:50', subjectId: 's1', subjectName: 'Math', teacherId: 't1', teacherName: 'A', roomId: 'r1', roomName: '101' },
    { day: 'Monday', period: 2, startTime: '09:50', endTime: '10:40', subjectId: 's2', subjectName: 'OS', teacherId: 't2', teacherName: 'B', roomId: 'r1', roomName: '101' },
  ]
  const v2 = [
    { day: 'Monday', period: 1, startTime: '09:00', endTime: '09:50', subjectId: 's1', subjectName: 'Math', teacherId: 't1', teacherName: 'A', roomId: 'r2', roomName: '102' },
    { day: 'Tuesday', period: 1, startTime: '09:00', endTime: '09:50', subjectId: 's3', subjectName: 'DBMS', teacherId: 't1', teacherName: 'A', roomId: 'r1', roomName: '101' },
  ]

  const diff = diffTimetableVersions(v1, v2)
  assert.equal(diff.modified.length, 1)
  assert.equal(diff.removed.length, 1)
  assert.equal(diff.added.length, 1)
  assert.equal(diff.unchangedCount, 0)
  assert.equal(diff.totalChanges, 3)
})

test('findTeacherLeaveConflictsAndSubstitutes detects affected slots and conflict-free substitutes', () => {
  const teachers = [
    { _id: 't1', name: 'On Leave', department: 'cse', availability: [], maxLecturesPerDay: 6, maxLecturesPerWeek: 20, maxConsecutivePeriods: 4 },
    { _id: 't2', name: 'Free Sub', department: 'cse', availability: [], maxLecturesPerDay: 6, maxLecturesPerWeek: 20, maxConsecutivePeriods: 4 },
    { _id: 't3', name: 'Busy Teacher', department: 'cse', availability: [], maxLecturesPerDay: 6, maxLecturesPerWeek: 20, maxConsecutivePeriods: 4 },
  ]

  const allEntries = [
    { _id: 'e1', classId: { _id: 'c1', name: 'CSE', semester: 5, section: 'A', department: 'cse' }, subjectId: { _id: 's1', name: 'AI' }, roomId: { _id: 'r1', name: '101' }, teacherId: 't1', day: 'Monday', period: 1, startTime: '09:00', endTime: '09:50' },
    { _id: 'e2', classId: { _id: 'c2', name: 'CSE', semester: 3, department: 'cse' }, subjectId: { _id: 's2', name: 'DS' }, roomId: { _id: 'r2', name: '102' }, teacherId: 't3', day: 'Monday', period: 1, startTime: '09:00', endTime: '09:50' },
  ]

  // 2026-11-30 is a Monday.
  const analysis = findTeacherLeaveConflictsAndSubstitutes({
    leaveStartDate: '2026-11-30',
    leaveEndDate: '2026-11-30',
    workingDays: baseConfig.workingDays,
    teacherId: 't1',
    allEntries,
    teachers,
    configuration: baseConfig,
  })

  assert.deepEqual(analysis.affectedDays, ['Monday'])
  assert.equal(analysis.affectedSlots.length, 1)
  assert.equal(analysis.affectedSlots[0].candidateSubstitutes.length, 1)
  assert.equal(analysis.affectedSlots[0].candidateSubstitutes[0].name, 'Free Sub')
  assert.equal(analysis.eligibleOverallSubstitutes.length, 1)
})

test('validateScheduleEntries catches newly unavailable room or teacher during revalidation', () => {
  const classRecord = { _id: 'c1', name: 'CSE', semester: 5, department: 'd1' }
  const validation = validateScheduleEntries({
    entries: [
      { day: 'Monday', period: 1, subjectId: 's1', teacherId: 't1', roomId: 'r1' },
    ],
    classRecord,
    enrolledCount: 40,
    otherClassEntries: [],
    roomsById: new Map([['r1', { _id: 'r1', name: 'Room 101', type: 'Classroom', capacity: 60, department: 'd1', isAvailable: false }]]),
    subjectsById: new Map([['s1', { _id: 's1', name: 'Algorithms', type: 'Theory', roomType: 'Classroom' }]]),
    teachersById: new Map([['t1', { _id: 't1', name: 'Prof. X', availability: [], maxLecturesPerDay: 6, maxLecturesPerWeek: 20, maxConsecutivePeriods: 4 }]]),
    configuration: baseConfig,
  })

  assert.equal(validation.valid, false)
  assert.equal(validation.brokenEntries.length, 1)
})
