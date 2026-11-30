const assert = require('node:assert/strict')
const test = require('node:test')
const {
  SYLLABUS_UNITS_BY_NAME,
  buildSubjectSyllabusBlueprint,
  isPracticalOrLabSubject,
} = require('./subjectSyllabusCatalog')

test('subjectSyllabusCatalog builds 5 tailored units and enforces 4/wk Theory and 2/wk Practical defaults', () => {
  const theorySamples = [
    { name: 'Engineering Mathematics 1', code: 'BTAS101-23', type: 'Theory', isLab: false },
    { name: 'Database Management Systems', code: 'BTCS501-18', type: 'Theory', isLab: false },
    { name: 'Network Security & Cryptography', code: 'BTCS701-18', type: 'Theory', isLab: false },
    { name: 'Strength of Materials-I', code: 'BTME304-18', type: 'Theory', isLab: false },
    { name: 'Geotechnical Engineering', code: 'BTCE506-18', type: 'Theory', isLab: false },
    { name: 'CAD/CAM', code: 'BTME702-18', type: 'Theory', isLab: false },
    { name: 'Engineering Economics, Estimation & Costing', code: 'BTCE-601-18', type: 'Theory', isLab: false },
    { name: 'Management-I (Organizational Behavior)', code: 'BTMC701-18', type: 'Theory', isLab: false },
  ]

  for (const subject of theorySamples) {
    const bp = buildSubjectSyllabusBlueprint({ ...subject, weeklyPeriods: 1 })
    assert.equal(bp.isPractical, false)
    assert.equal(bp.matchedSpecific, true, `Expected specific syllabus for ${subject.name}`)
    assert.equal(bp.units.length, 5)
    assert.ok(bp.weeklyTarget >= 4, `${subject.name} should require >= 4 weekly periods`)
    assert.ok(bp.units.every((u) => u.title && Array.isArray(u.topics) && u.topics.length >= 2))
  }

  const practicalSamples = [
    { name: 'Chemistry Lab', code: 'BTAS203-23', type: 'Lab', isLab: true },
    { name: 'Deep Learning Lab', code: 'BTCS705-18', type: 'Lab', isLab: true },
    { name: 'Manufacturing Practices Workshop', code: 'BTAS206-23', type: 'Lab', isLab: true },
    { name: 'Project 2', code: 'BTCS703-18', type: 'Practical', isLab: false },
    { name: 'CAD/CAM Lab', code: 'BTME706-18', type: 'Lab', isLab: true },
  ]

  for (const subject of practicalSamples) {
    const bp = buildSubjectSyllabusBlueprint({ ...subject, weeklyPeriods: 1 })
    assert.equal(bp.isPractical, true)
    assert.equal(bp.matchedSpecific, true, `Expected specific syllabus for ${subject.name}`)
    assert.equal(bp.units.length, 5)
    assert.ok(bp.weeklyTarget >= 2, `${subject.name} should require >= 2 weekly periods`)
    assert.ok(bp.units.every((u) => u.title && Array.isArray(u.topics) && u.topics.length >= 2))
  }
})

test('every catalog entry defines structured units, topics, and positive hours', () => {
  const entries = Object.entries(SYLLABUS_UNITS_BY_NAME)
  assert.ok(entries.length >= 60)
  for (const [key, units] of entries) {
    assert.ok(Array.isArray(units) && units.length >= 4, `${key} should have at least 4 units`)
    for (const unit of units) {
      assert.ok(unit.title && unit.title.trim().length > 0, `${key} has empty unit title`)
      assert.ok(Array.isArray(unit.topics) && unit.topics.length >= 2, `${key} unit missing topics`)
      assert.ok(unit.hours > 0, `${key} unit missing positive hours`)
    }
  }
})

test('isPracticalOrLabSubject classifies labs, practicals, workshops, and projects cleanly', () => {
  assert.equal(isPracticalOrLabSubject({ name: 'Data Structures Lab', type: 'Lab', isLab: true }), true)
  assert.equal(isPracticalOrLabSubject({ name: 'Project 2', type: 'Practical', isLab: false }), true)
  assert.equal(isPracticalOrLabSubject({ name: 'IT Workshop', type: 'Theory', isLab: false }), true)
  assert.equal(isPracticalOrLabSubject({ name: 'Operating Systems', type: 'Theory', isLab: false }), false)
})
