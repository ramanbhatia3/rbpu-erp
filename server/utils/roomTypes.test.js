const assert = require('node:assert/strict')
const test = require('node:test')
const {
  CANONICAL_ROOM_TYPES,
  doesRoomMatchSubjectType,
  inferRoomTypeForSubject,
  normalizeRoomType,
} = require('./roomTypes')

test('exposes the exact 8 canonical room types and normalizes aliases', () => {
  assert.deepEqual(CANONICAL_ROOM_TYPES, [
    'Classroom',
    'Chemistry Lab',
    'Physics Lab',
    'Electronic Lab',
    'Computer Lab',
    'Library',
    'MP Lab (Workshop)',
    'Seminar Hall',
  ])
  assert.equal(normalizeRoomType('workshop'), 'MP Lab (Workshop)')
  assert.equal(normalizeRoomType('electronics lab'), 'Electronic Lab')
  assert.equal(normalizeRoomType('computer labs'), 'Computer Lab')
})

test('infers specialized room types for labs, workshop, library, seminar, and theory', () => {
  assert.equal(inferRoomTypeForSubject({ name: 'Engineering Chemistry Lab', type: 'Lab', isLab: true }), 'Chemistry Lab')
  assert.equal(inferRoomTypeForSubject({ name: 'Applied Physics Lab', type: 'Lab', isLab: true }), 'Physics Lab')
  assert.equal(inferRoomTypeForSubject({ name: 'Basic Electronics Lab', type: 'Lab', isLab: true }), 'Electronic Lab')
  assert.equal(inferRoomTypeForSubject({ name: 'MP Lab', type: 'Lab', isLab: true }), 'MP Lab (Workshop)')
  assert.equal(inferRoomTypeForSubject({ name: 'Workshop Practice', type: 'Practical' }), 'MP Lab (Workshop)')
  assert.equal(inferRoomTypeForSubject({ name: 'Database Management Systems Lab', type: 'Lab', isLab: true }), 'Computer Lab')
  assert.equal(inferRoomTypeForSubject({ name: 'Library Hour', type: 'Mandatory' }), 'Library')
  assert.equal(inferRoomTypeForSubject({ name: 'Technical Seminar', type: 'Seminar' }), 'Seminar Hall')
  assert.equal(inferRoomTypeForSubject({ name: 'Engineering Mathematics', type: 'Theory' }), 'Classroom')
})

test('matches labs strictly to their respective specialized rooms first', () => {
  const chemLabRoom = { type: 'Chemistry Lab' }
  const physLabRoom = { type: 'Physics Lab' }
  const compLabRoom = { type: 'Computer Lab' }
  const classroom = { type: 'Classroom' }

  const chemSubject = { name: 'Chemistry Lab', type: 'Lab', isLab: true }
  const theorySubject = { name: 'Engineering Chemistry', type: 'Theory', isLab: false }

  assert.equal(doesRoomMatchSubjectType(chemLabRoom, chemSubject), true)
  assert.equal(doesRoomMatchSubjectType(physLabRoom, chemSubject), false)
  assert.equal(doesRoomMatchSubjectType(compLabRoom, chemSubject), false)
  assert.equal(doesRoomMatchSubjectType(classroom, chemSubject), false)

  assert.equal(doesRoomMatchSubjectType(classroom, theorySubject), true)
  assert.equal(doesRoomMatchSubjectType(chemLabRoom, theorySubject), false)
})
