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

test('builds exact RBPU 8-lecture 09:00-16:30 timeline with single 12:21-13:10 break', () => {
  const rbpuConfig = {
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
    maxDailyPeriodsPerTeacher: 6,
  }

  const timeline = buildDayTimeline(rbpuConfig)
  assert.equal(timeline.length, 9)
  assert.deepEqual(
    timeline.map((slot) => `${slot.kind === 'period' ? `L${slot.period}` : 'BREAK'}:${slot.startTime}-${slot.endTime}`),
    [
      'L1:09:00-09:50',
      'L2:09:51-10:40',
      'L3:10:41-11:30',
      'L4:11:31-12:20',
      'BREAK:12:21-13:10',
      'L5:13:11-14:00',
      'L6:14:01-14:50',
      'L7:14:51-15:40',
      'L8:15:41-16:30',
    ],
  )
})

test('schedules labs strictly in their matching rooms and balances 4 to 9 lectures per day without daily peak', () => {
  const rbpuConfig = {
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
    maxDailyPeriodsPerTeacher: 6,
  }

  const deptId = 'dept-as'
  const secA = { _id: 'class-1', name: 'CSE Sem 1', semester: 1, section: 'A', department: deptId }
  const teachers = ['t1', 't2', 't3', 't4', 't5', 't6'].map((id, idx) => [
    id,
    { _id: id, name: `Teacher ${idx + 1}`, maxLecturesPerDay: 6, maxLecturesPerWeek: 20, maxConsecutivePeriods: 4 },
  ])

  // Total 22 weekly lectures across 5 days -> each day should be 4..5 lectures (>= 4 min, <= 9 max).
  const subjectsByClass = new Map([
    ['class-1', [
      { _id: 'sub-math', name: 'Mathematics', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 4, teacher: 't1' },
      { _id: 'sub-chem', name: 'Engineering Chemistry', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 4, teacher: 't2' },
      { _id: 'sub-phys', name: 'Applied Physics', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 4, teacher: 't3' },
      { _id: 'sub-elec', name: 'Basic Electronics', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 4, teacher: 't4' },
      { _id: 'sub-pps', name: 'Programming for Problem Solving', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 2, teacher: 't5' },
      { _id: 'lab-chem', name: 'Chemistry Lab', type: 'Lab', isLab: true, roomType: 'Chemistry Lab', weeklyPeriods: 1, teacher: 't2' },
      { _id: 'lab-phys', name: 'Physics Lab', type: 'Lab', isLab: true, roomType: 'Physics Lab', weeklyPeriods: 1, teacher: 't3' },
      { _id: 'lab-elec', name: 'Electronic Lab', type: 'Lab', isLab: true, roomType: 'Electronic Lab', weeklyPeriods: 1, teacher: 't4' },
      { _id: 'lab-mp', name: 'MP Lab', type: 'Lab', isLab: true, roomType: 'MP Lab (Workshop)', weeklyPeriods: 1, teacher: 't6' },
    ]],
  ])

  const rooms = [
    { _id: 'rm-class', name: 'Room 101', type: 'Classroom', capacity: 80, department: deptId, isAvailable: true },
    { _id: 'rm-chem', name: 'Chemistry Lab 1', type: 'Chemistry Lab', capacity: 80, department: deptId, isAvailable: true },
    { _id: 'rm-phys', name: 'Physics Lab 1', type: 'Physics Lab', capacity: 80, department: deptId, isAvailable: true },
    { _id: 'rm-elec', name: 'Electronics Lab 1', type: 'Electronic Lab', capacity: 80, department: deptId, isAvailable: true },
    { _id: 'rm-mp', name: 'Workshop Hall', type: 'MP Lab (Workshop)', capacity: 80, department: deptId, isAvailable: true },
    { _id: 'rm-comp', name: 'Computer Lab 1', type: 'Computer Lab', capacity: 80, department: deptId, isAvailable: true },
  ]

  const result = generateSchedulesForClasses({
    classes: [secA],
    subjectsByClass,
    rooms,
    existingTimetableEntries: [],
    enrolledCountsByClass: new Map([['class-1', 50]]),
    teachersById: new Map(teachers),
    configuration: rbpuConfig,
    academicSession: '2026-27',
  })

  assert.equal(result.success, true)
  assert.equal(result.entries.length, 22)

  // Verify every specialized lab is exclusively placed in its respective room.
  const findRoomFor = (subId) => result.entries.find((e) => String(e.subjectId) === subId)?.roomId
  assert.equal(findRoomFor('lab-chem'), 'rm-chem')
  assert.equal(findRoomFor('lab-phys'), 'rm-phys')
  assert.equal(findRoomFor('lab-elec'), 'rm-elec')
  assert.equal(findRoomFor('lab-mp'), 'rm-mp')
  assert.equal(findRoomFor('sub-math'), 'rm-class')

  // Verify daily counts are >= 4 and <= 9 across all 5 working days.
  const countsByDay = new Map(rbpuConfig.workingDays.map((day) => [day, 0]))
  for (const entry of result.entries) {
    countsByDay.set(entry.day, (countsByDay.get(entry.day) || 0) + 1)
  }
  for (const [day, count] of countsByDay.entries()) {
    assert.ok(count >= 4 && count <= 9, `${day} had ${count} lectures (expected 4..9)`)
  }
})

test('allows contiguous lab blocks with 1-minute bell offset while blocking across 12:21-13:10 break and avoiding daily peak', () => {
  const nineSlotConfig = {
    startTime: '09:00',
    endTime: '17:20',
    lectureDuration: 50,
    slotGapMinutes: 1,
    numberOfPeriods: 9,
    minDailyPeriodsPerClass: 4,
    maxDailyPeriodsPerClass: 9,
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    breaks: [{ name: 'Break', startTime: '12:21', endTime: '13:10' }],
    lunch: { startTime: '', endTime: '' },
    maxDailyPeriodsPerTeacher: 8,
  }

  const deptId = 'dept-cse'
  const secA = { _id: 'c1', name: 'CSE', semester: 3, section: 'A', department: deptId }
  const teachers = new Map(
    ['t1', 't2', 't3', 't4', 't5', 't6'].map((id) => [
      id,
      { _id: id, name: `Faculty ${id}`, maxLecturesPerDay: 8, maxLecturesPerWeek: 30, maxConsecutivePeriods: 4 },
    ]),
  )

  const subjects = [
    { _id: 's1', name: 'OS', type: 'Theory', roomType: 'Classroom', weeklyPeriods: 6, teacher: 't1' },
    { _id: 's2', name: 'DBMS', type: 'Theory', roomType: 'Classroom', weeklyPeriods: 6, teacher: 't2' },
    { _id: 's3', name: 'CN', type: 'Theory', roomType: 'Classroom', weeklyPeriods: 6, teacher: 't3' },
    { _id: 's4', name: 'SE', type: 'Theory', roomType: 'Classroom', weeklyPeriods: 6, teacher: 't4' },
    { _id: 's5', name: 'COA', type: 'Theory', roomType: 'Classroom', weeklyPeriods: 6, teacher: 't5' },
    { _id: 's6', name: 'Math III', type: 'Theory', roomType: 'Classroom', weeklyPeriods: 6, teacher: 't5' },
    { _id: 'lab1', name: 'OS Lab', type: 'Lab', isLab: true, roomType: 'Computer Lab', weeklyPeriods: 2, requiresConsecutivePeriods: true, consecutivePeriodCount: 2, teacher: 't6' },
  ]

  const result = generateSchedulesForClasses({
    classes: [secA],
    subjectsByClass: new Map([['c1', subjects]]),
    rooms: [
      { _id: 'r1', name: 'Room 101', type: 'Classroom', capacity: 80, department: deptId, isAvailable: true },
      { _id: 'r2', name: 'Computer Lab 1', type: 'Computer Lab', capacity: 80, department: deptId, isAvailable: true },
    ],
    existingTimetableEntries: [],
    enrolledCountsByClass: new Map([['c1', 45]]),
    teachersById: teachers,
    configuration: nineSlotConfig,
    academicSession: '2026-27',
  })

  assert.equal(result.success, true)
  const labEntries = result.entries.filter((e) => String(e.subjectId) === 'lab1').sort((a, b) => a.period - b.period)
  assert.equal(labEntries.length, 2)
  assert.equal(labEntries[0].day, labEntries[1].day)
  assert.equal(labEntries[1].period, labEntries[0].period + 1)
  // Lab block must never span Period 4 (ends 12:20) to Period 5 (starts 13:11) across the break.
  assert.equal(labEntries[0].period === 4 && labEntries[1].period === 5, false)

  const dayLoads = nineSlotConfig.workingDays.map(
    (day) => result.entries.filter((entry) => entry.day === day).length,
  )
  assert.ok(dayLoads.every((count) => count >= 4 && count <= 9))
  assert.ok(dayLoads.some((count) => count < 9), 'Not all days should hit peak 9 lectures')
})

test('generates RBPU 7th Sem sample layout: morning theory [L], afternoon labs, no same-day overlap, and LIBRARY internal gaps', () => {
  const rbpuConfig = {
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
    maxDailyPeriodsPerTeacher: 6,
    autoFillLibraryGaps: true,
  }

  const deptId = 'dept-cse'
  const cse7b = { _id: 'cse-7b', name: 'B.Tech CSE', semester: 7, section: 'B', department: deptId }
  const teachers = new Map(
    ['sbk', 'mg', 'ap', 'rvk', 'as', 'is', 'js', 'rk'].map((id) => [
      id,
      {
        _id: id,
        name: id.toUpperCase(),
        maxLecturesPerDay: 6,
        maxLecturesPerWeek: 24,
        maxConsecutivePeriods: 4,
      },
    ]),
  )

  const subjects = [
    { _id: 'sub-awsn', name: 'AWSN', code: 'CSE-701', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 3, teacher: 'sbk' },
    { _id: 'sub-ss', name: 'SS', code: 'CSE-702', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 3, teacher: 'mg' },
    { _id: 'sub-apt', name: 'APT', code: 'CSE-703', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 3, teacher: 'ap' },
    { _id: 'sub-ncer', name: 'NCER', code: 'CSE-704', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 3, teacher: 'rvk' },
    { _id: 'sub-dl', name: 'DL', code: 'CSE-705', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 3, teacher: 'as' },
    { _id: 'sub-dmw', name: 'DMW', code: 'CSE-706', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 3, teacher: 'is' },
    { _id: 'sub-nsc', name: 'NSC', code: 'CSE-707', type: 'Theory', isLab: false, roomType: 'Classroom', weeklyPeriods: 3, teacher: 'js' },
    { _id: 'lab-awsn', name: 'AWSN Lab', code: 'CSE-701P', type: 'Lab', isLab: true, roomType: 'Computer Lab', weeklyPeriods: 2, teacher: 'sbk' },
    { _id: 'lab-dl', name: 'DL Lab', code: 'CSE-705P', type: 'Lab', isLab: true, roomType: 'Computer Lab', weeklyPeriods: 2, teacher: 'as' },
    { _id: 'lab-proj', name: 'Project Lab', code: 'CSE-708P', type: 'Lab', isLab: true, roomType: 'Computer Lab', weeklyPeriods: 2, teacher: 'rk' },
  ]

  const rooms = [
    { _id: 'rm-315', name: 'B-315', type: 'Classroom', capacity: 80, department: deptId, isAvailable: true },
    { _id: 'rm-comp', name: 'CSE Lab 1', type: 'Computer Lab', capacity: 80, department: deptId, isAvailable: true },
    { _id: 'rm-lib', name: 'Central Library', type: 'Library', capacity: 80, department: deptId, isAvailable: true },
  ]

  const result = generateSchedulesForClasses({
    classes: [cse7b],
    subjectsByClass: new Map([['cse-7b', subjects]]),
    rooms,
    existingTimetableEntries: [],
    enrolledCountsByClass: new Map([['cse-7b', 60]]),
    teachersById: teachers,
    configuration: rbpuConfig,
    academicSession: '2026-27',
  })

  assert.equal(result.success, true)

  const teachingEntries = result.entries.filter((e) => e.entryType !== 'library')
  const libraryEntries = result.entries.filter((e) => e.entryType === 'library')
  assert.equal(teachingEntries.length, 27)

  // Every Theory subject must run on 3 distinct days (at most 1/day).
  for (const sub of subjects.filter((s) => !s.isLab)) {
    const subEntries = teachingEntries.filter((e) => String(e.subjectId) === sub._id)
    assert.equal(subEntries.length, 3, `${sub.name} should run 3 times`)
    const distinctDays = new Set(subEntries.map((e) => e.day))
    assert.equal(distinctDays.size, 3, `${sub.name} should appear on 3 distinct days`)
  }

  // Labs should run in afternoon periods (>= 5, after the 12:21-13:10 break).
  const labEntries = teachingEntries.filter((e) => e.isLabBlock)
  assert.equal(labEntries.length, 6)
  assert.ok(
    labEntries.every((e) => e.period >= 5),
    `Expected all labs in afternoon slots (>=5), got periods: ${labEntries.map((e) => `${e.day} P${e.period}`).join(', ')}`,
  )

  // Paired Theory + Lab stems (AWSN & DL) should not land on the same day.
  for (const [theoryId, labId] of [['sub-awsn', 'lab-awsn'], ['sub-dl', 'lab-dl']]) {
    const theoryDays = new Set(teachingEntries.filter((e) => String(e.subjectId) === theoryId).map((e) => e.day))
    const labDays = new Set(teachingEntries.filter((e) => String(e.subjectId) === labId).map((e) => e.day))
    for (const day of labDays) {
      assert.equal(theoryDays.has(day), false, `${theoryId} and ${labId} overlapped on ${day}`)
    }
  }

  // Library entries should carry null faculty/subject metadata and use the Library room.
  for (const lib of libraryEntries) {
    assert.equal(lib.label, 'LIBRARY')
    assert.equal(lib.subjectId, null)
    assert.equal(lib.teacherId, null)
    assert.equal(lib.roomId, 'rm-lib')
  }

  // Every day should be contiguous from Lecture 1 through its last lecture with no internal gaps,
  // and stay within 4..9 total daily periods while keeping lighter days open after their last class.
  for (const day of rbpuConfig.workingDays) {
    const daySlots = result.entries.filter((e) => e.day === day)
    assert.ok(daySlots.length >= 4 && daySlots.length <= 9, `${day} count=${daySlots.length}`)
    const occupied = new Set(daySlots.map((e) => e.period))
    const lastPeriod = Math.max(...occupied)
    for (let p = 1; p <= lastPeriod; p += 1) {
      assert.equal(occupied.has(p), true, `${day} has empty internal hole at Lecture ${p} before L${lastPeriod}`)
    }
  }

  // Revalidation should cleanly accept LIBRARY entries alongside regular lectures/labs.
  const validation = validateScheduleEntries({
    entries: result.entries,
    classRecord: cse7b,
    enrolledCount: 60,
    otherClassEntries: [],
    roomsById: new Map(rooms.map((r) => [r._id, r])),
    subjectsById: new Map(subjects.map((s) => [s._id, s])),
    teachersById: teachers,
    configuration: rbpuConfig,
  })
  assert.equal(validation.valid, true)
  assert.equal(validation.brokenEntries.length, 0)
})
