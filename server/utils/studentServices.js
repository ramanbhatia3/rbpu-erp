const { getStudentAcademicProgress } = require('./studentAcademic')

const feeNames = ['academic', 'hostel', 'transportation', 'exam']

const STANDARD_FEES = {
  academic: 50000,
  hostel: 20000,
  transportation: 15000,
  exam: 1500,
}

const FEE_CATEGORIES = {
  standard: { key: 'standard', label: 'Standard Plan', academicAmount: 50000 },
  no_father: { key: 'no_father', label: 'No Father (Single Parent)', academicAmount: 25000 },
  no_parent: { key: 'no_parent', label: 'No Parent', academicAmount: 10000 },
}

const FEE_CATEGORY_KEYS = Object.keys(FEE_CATEGORIES)
const FEE_DISCOUNT_PERCENTS = [0, 10, 20]
const PAYMENT_MODES = ['cash', 'challan', 'dd', 'upi_counter', 'card_counter', 'other']

function normalizeFeeCategory(value) {
  return Object.hasOwn(FEE_CATEGORIES, value) ? value : 'standard'
}

function normalizeFeeDiscountPercent(value) {
  const num = Number(value)
  return FEE_DISCOUNT_PERCENTS.includes(num) ? num : 0
}

function normalizeReceiptNo(value) {
  return String(value || '').trim().toUpperCase()
}

function getAcademicBaseFee(feeCategory = 'standard') {
  return FEE_CATEGORIES[normalizeFeeCategory(feeCategory)].academicAmount
}

function getComputedAcademicFee(services = {}) {
  const base = getAcademicBaseFee(services?.feeCategory)
  const discount = normalizeFeeDiscountPercent(services?.feeDiscountPercent)
  return Math.round(base * (1 - discount / 100))
}

function getFeePlanSummary(services = {}) {
  const feeCategory = normalizeFeeCategory(services?.feeCategory)
  const feeDiscountPercent = normalizeFeeDiscountPercent(services?.feeDiscountPercent)
  const categoryMeta = FEE_CATEGORIES[feeCategory]
  const baseAcademicFee = categoryMeta.academicAmount
  const computedAcademicFee = Math.round(baseAcademicFee * (1 - feeDiscountPercent / 100))
  const feePlanLabel = feeDiscountPercent > 0
    ? `${categoryMeta.label} (${feeDiscountPercent}% Off)`
    : categoryMeta.label

  return {
    feeCategory,
    feeCategoryLabel: categoryMeta.label,
    baseAcademicFee,
    feeDiscountPercent,
    computedAcademicFee,
    feePlanLabel,
  }
}

function getSemesterFees(user, semester) {
  const services = user.studentServices || {}
  const hasHostel = Boolean(services.hostel)
  const computedAcademic = getComputedAcademicFee(services)
  const record = services.semesterFees?.find(
    (item) => item.semester === semester,
  )
  const fees = {
    academic: record?.assessedAcademic ?? computedAcademic,
    hostel: record?.assessedHostel ?? (hasHostel ? STANDARD_FEES.hostel : 0),
    transportation: record?.assessedTransportation ?? (services.usesTransport ? STANDARD_FEES.transportation : 0),
    exam: record?.assessedExam ?? STANDARD_FEES.exam,
  }
  const paid = {
    academic: record?.academicPaid || 0,
    hostel: record?.hostelPaid || 0,
    transportation: record?.transportationPaid || 0,
    exam: record?.examPaid || 0,
  }
  const feeDetails = Object.fromEntries(
    feeNames.map((name) => [
      name,
      { amount: fees[name], paid: paid[name], balance: fees[name] - paid[name] },
    ]),
  )
  const total = feeNames.reduce((sum, name) => sum + fees[name], 0)
  const totalPaid = feeNames.reduce((sum, name) => sum + paid[name], 0)

  return {
    semester,
    fees: feeDetails,
    total,
    totalPaid,
    balance: total - totalPaid,
  }
}

function getStudentServices(user) {
  const plan = getFeePlanSummary(user.studentServices)
  const progress = user.startingYear
    ? getStudentAcademicProgress(user.startingYear)
    : { currentSemester: null, academicStatus: 'unknown' }

  return {
    hostel: user.studentServices?.hostel || '',
    hostelRoom: user.studentServices?.hostelRoom || '',
    usesTransport: user.studentServices?.usesTransport || false,
    feeCategory: plan.feeCategory,
    feeDiscountPercent: plan.feeDiscountPercent,
    feePlanLabel: plan.feePlanLabel,
    baseAcademicFee: plan.baseAcademicFee,
    computedAcademicFee: plan.computedAcademicFee,
    currentSemester: progress.currentSemester,
    academicStatus: progress.academicStatus,
    semesters: Array.from({ length: 8 }, (_, index) =>
      getSemesterFees(user, index + 1),
    ),
  }
}

module.exports = {
  FEE_CATEGORIES,
  FEE_CATEGORY_KEYS,
  FEE_DISCOUNT_PERCENTS,
  PAYMENT_MODES,
  STANDARD_FEES,
  feeNames,
  getAcademicBaseFee,
  getComputedAcademicFee,
  getFeePlanSummary,
  getSemesterFees,
  getStudentServices,
  normalizeFeeCategory,
  normalizeFeeDiscountPercent,
  normalizeReceiptNo,
}
