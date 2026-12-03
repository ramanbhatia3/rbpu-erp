const assert = require('node:assert/strict')
const test = require('node:test')
const { getComputedAcademicFee, getSemesterFees, getStudentServices } = require('./studentServices')

test('calculates the standard semester fees without hostel or transport', () => {
  const result = getSemesterFees({}, 1)

  assert.equal(result.fees.academic.amount, 50000)
  assert.equal(result.fees.hostel.amount, 0)
  assert.equal(result.fees.transportation.amount, 0)
  assert.equal(result.fees.exam.amount, 1500)
  assert.equal(result.total, 51500)
})

test('calculates hostel and transport fees and subtracts recorded payments', () => {
  const student = {
    studentServices: {
      hostel: 'girls-hostel-a',
      usesTransport: true,
      semesterFees: [{
        semester: 2,
        academicPaid: 10000,
        hostelPaid: 5000,
        transportationPaid: 15000,
        examPaid: 0,
      }],
    },
  }
  const result = getSemesterFees(student, 2)

  assert.equal(result.fees.academic.amount, 50000)
  assert.equal(result.fees.hostel.amount, 20000)
  assert.equal(result.fees.transportation.amount, 15000)
  assert.equal(result.fees.exam.amount, 1500)
  assert.equal(result.total, 86500)
  assert.equal(result.totalPaid, 30000)
  assert.equal(result.balance, 56500)
})

test('supports No Father (25000), No Parent (10000), and 10%/20% discount plans', () => {
  assert.equal(getComputedAcademicFee({ feeCategory: 'no_father', feeDiscountPercent: 0 }), 25000)
  assert.equal(getComputedAcademicFee({ feeCategory: 'no_parent', feeDiscountPercent: 0 }), 10000)
  assert.equal(getComputedAcademicFee({ feeCategory: 'standard', feeDiscountPercent: 10 }), 45000)
  assert.equal(getComputedAcademicFee({ feeCategory: 'standard', feeDiscountPercent: 20 }), 40000)
  assert.equal(getComputedAcademicFee({ feeCategory: 'no_father', feeDiscountPercent: 10 }), 22500)

  const noParentServices = getStudentServices({
    startingYear: 2026,
    studentServices: { feeCategory: 'no_parent', feeDiscountPercent: 0, usesTransport: true },
  })
  assert.equal(noParentServices.computedAcademicFee, 10000)
  assert.equal(noParentServices.semesters[0].total, 26500)
})

test('returns semester summaries for the supported semester range', () => {
  const result = getStudentServices({ studentServices: { hostel: 'boys-hostel-b' } })

  assert.equal(result.hostel, 'boys-hostel-b')
  assert.equal(result.semesters.length, 8)
  assert.equal(result.semesters[7].semester, 8)
})

test('preserves fees assessed before a later hostel or transport assignment change', () => {
  const result = getSemesterFees({
    studentServices: {
      hostel: 'boys-hostel-a',
      usesTransport: true,
      semesterFees: [{
        semester: 1,
        assessedAcademic: 40000,
        assessedHostel: 0,
        assessedTransportation: 0,
        assessedExam: 1500,
        academicPaid: 20000,
        hostelPaid: 0,
        transportationPaid: 0,
        examPaid: 0,
      }],
    },
  }, 1)

  assert.equal(result.fees.academic.amount, 40000)
  assert.equal(result.fees.hostel.amount, 0)
  assert.equal(result.fees.transportation.amount, 0)
  assert.equal(result.balance, 21500)
})
