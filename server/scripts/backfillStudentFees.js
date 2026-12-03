require('dotenv').config()

const mongoose = require('mongoose')
const connectDB = require('../config/db')
const FeeReceipt = require('../models/FeeReceipt')
const User = require('../models/User')
const { getStudentAcademicProgress } = require('../utils/studentAcademic')
const {
  STANDARD_FEES,
  getComputedAcademicFee,
  normalizeFeeCategory,
  normalizeFeeDiscountPercent,
} = require('../utils/studentServices')

const MODES = ['cash', 'challan', 'upi_counter', 'dd', 'card_counter']

function estimateSemesterPaidDate(startingYear, semester) {
  const baseYear = Number(startingYear || 2023)
  const academicCycleOffset = Math.floor((semester - 1) / 2)
  const isOdd = semester % 2 === 1
  const year = isOdd ? baseYear + academicCycleOffset : baseYear + academicCycleOffset + 1
  const monthIndex = isOdd ? 7 : 0 // August (7) for Odd, January (0) for Even
  const day = isOdd ? 5 + (semester % 10) : 14 + (semester % 10)
  return new Date(Date.UTC(year, monthIndex, day, 6, 30, 0))
}

function choosePlanForIndex(index, existingServices) {
  const existingCat = existingServices?.feeCategory
  const existingDisc = existingServices?.feeDiscountPercent
  if (existingCat && existingCat !== 'standard') {
    return {
      feeCategory: normalizeFeeCategory(existingCat),
      feeDiscountPercent: normalizeFeeDiscountPercent(existingDisc),
    }
  }
  if (existingDisc && Number(existingDisc) > 0) {
    return {
      feeCategory: normalizeFeeCategory(existingCat || 'standard'),
      feeDiscountPercent: normalizeFeeDiscountPercent(existingDisc),
    }
  }

  // Deterministic realistic distribution of concessions & scholarships (~10% of cohort total).
  if (index % 53 === 11) return { feeCategory: 'no_parent', feeDiscountPercent: 0 }
  if (index % 37 === 7) return { feeCategory: 'no_father', feeDiscountPercent: 0 }
  if (index % 41 === 19) return { feeCategory: 'standard', feeDiscountPercent: 20 }
  if (index % 23 === 5) return { feeCategory: 'standard', feeDiscountPercent: 10 }
  return { feeCategory: 'standard', feeDiscountPercent: 0 }
}

async function run() {
  await connectDB()

  const admin = await User.findOne({ role: 'superadmin', isActive: true }).select('_id').lean()
  const students = await User.find({ role: 'student' })
    .select('_id name rollNo startingYear studentServices')
    .sort({ startingYear: 1, rollNo: 1, name: 1 })
    .lean()

  await FeeReceipt.deleteMany({
    $or: [
      { receiptNo: { $regex: /^RBPU-(FEE|CLM)-/ } },
      { requestType: 'fee_complaint', remarks: 'Eligible for 10% fee discount concession; requesting fee plan review before payment.' },
    ],
  })

  const userUpdates = []
  const receiptDocs = []
  const unpaidCurrentStudents = []

  let receiptCounter = 1
  let paidCurrentCount = 0
  let unpaidCurrentCount = 0

  for (let idx = 0; idx < students.length; idx += 1) {
    const student = students[idx]
    const progress = getStudentAcademicProgress(student.startingYear)
    const maxSem = progress.currentSemester || (progress.academicStatus === 'alumni' ? 8 : 1)

    const existingServices = student.studentServices || {}
    const plan = choosePlanForIndex(idx, existingServices)
    const hostel = existingServices.hostel || ''
    const hostelRoom = hostel ? (existingServices.hostelRoom || '') : ''
    const usesTransport = Boolean(existingServices.usesTransport)

    const assessedAcademic = getComputedAcademicFee(plan)
    const assessedHostel = hostel ? STANDARD_FEES.hostel : 0
    const assessedTransportation = usesTransport ? STANDARD_FEES.transportation : 0
    const assessedExam = STANDARD_FEES.exam

    // Leave ~10% of students with their current semester unpaid (previous semesters paid).
    const leaveCurrentUnpaid = idx % 10 === 0
    if (leaveCurrentUnpaid) {
      unpaidCurrentCount += 1
      unpaidCurrentStudents.push({
        student,
        currentSemester: maxSem,
        assessedAcademic,
        assessedHostel,
        assessedTransportation,
        assessedExam,
      })
    } else {
      paidCurrentCount += 1
    }

    const semesterFees = []
    for (let sem = 1; sem <= maxSem; sem += 1) {
      const isPaid = sem < maxSem || !leaveCurrentUnpaid
      const academicPaid = isPaid ? assessedAcademic : 0
      const hostelPaid = isPaid ? assessedHostel : 0
      const transportationPaid = isPaid ? assessedTransportation : 0
      const examPaid = isPaid ? assessedExam : 0

      semesterFees.push({
        semester: sem,
        academicPaid,
        hostelPaid,
        transportationPaid,
        examPaid,
        assessedAcademic,
        assessedHostel,
        assessedTransportation,
        assessedExam,
      })

      if (isPaid) {
        const totalAmount = academicPaid + hostelPaid + transportationPaid + examPaid
        const receiptNo = `RBPU-FEE-${String(receiptCounter).padStart(5, '0')}`
        receiptCounter += 1
        receiptDocs.push({
          receiptNo,
          student: student._id,
          semester: sem,
          requestType: 'admin_entry',
          source: 'admin',
          status: 'approved',
          amounts: {
            academic: academicPaid,
            hostel: hostelPaid,
            transportation: transportationPaid,
            exam: examPaid,
          },
          totalAmount,
          paymentMode: MODES[(idx + sem) % MODES.length],
          paidDate: estimateSemesterPaidDate(student.startingYear, sem),
          remarks: `Semester ${sem} offline fee settlement`,
          adminRemarks: 'Recorded in university accounts register',
          submittedBy: admin?._id || student._id,
          verifiedBy: admin?._id,
          verifiedAt: estimateSemesterPaidDate(student.startingYear, sem),
        })
      }
    }

    userUpdates.push({
      updateOne: {
        filter: { _id: student._id },
        update: {
          $set: {
            'studentServices.hostel': hostel,
            'studentServices.hostelRoom': hostelRoom,
            'studentServices.usesTransport': usesTransport,
            'studentServices.feeCategory': plan.feeCategory,
            'studentServices.feeDiscountPercent': plan.feeDiscountPercent,
            'studentServices.semesterFees': semesterFees,
          },
        },
      },
    })
  }

  // Create 4 sample pending offline receipt claims and 1 fee complaint from unpaid current-sem students.
  const claimSamples = unpaidCurrentStudents.slice(0, 5)
  for (let i = 0; i < claimSamples.length; i += 1) {
    const sample = claimSamples[i]
    const isComplaint = i === 4
    const amounts = isComplaint
      ? { academic: 0, hostel: 0, transportation: 0, exam: 0 }
      : {
          academic: sample.assessedAcademic,
          hostel: sample.assessedHostel,
          transportation: sample.assessedTransportation,
          exam: sample.assessedExam,
        }
    const totalAmount = amounts.academic + amounts.hostel + amounts.transportation + amounts.exam
    receiptDocs.push({
      receiptNo: isComplaint ? undefined : `RBPU-CLM-2026-${String(i + 1).padStart(4, '0')}`,
      student: sample.student._id,
      semester: sample.currentSemester,
      requestType: isComplaint ? 'fee_complaint' : 'receipt_claim',
      source: 'student_claim',
      status: 'pending',
      amounts,
      totalAmount,
      paymentMode: 'challan',
      paidDate: new Date(),
      remarks: isComplaint
        ? 'Eligible for 10% fee discount concession; requesting fee plan review before payment.'
        : `Paid Semester ${sample.currentSemester} fees offline at Accounts Block counter; please verify receipt and mark paid.`,
      submittedBy: sample.student._id,
    })
  }

  if (userUpdates.length > 0) {
    await User.bulkWrite(userUpdates)
  }
  if (receiptDocs.length > 0) {
    await FeeReceipt.insertMany(receiptDocs, { ordered: false })
  }

  console.log(
    JSON.stringify({
      studentsUpdated: userUpdates.length,
      paidThroughCurrentSemester: paidCurrentCount,
      unpaidCurrentSemesterCount: unpaidCurrentCount,
      unpaidCurrentPercentage: students.length
        ? `${((unpaidCurrentCount / students.length) * 100).toFixed(1)}%`
        : '0%',
      receiptsInserted: receiptDocs.length,
      pendingClaimsInserted: claimSamples.length,
    }),
  )
}

run()
  .catch((error) => {
    console.error('Backfill failed:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await mongoose.disconnect()
  })
