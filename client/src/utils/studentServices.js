const STANDARD_FEES = {
  academic: 50000,
  hostel: 20000,
  transportation: 15000,
  exam: 1500,
}

const feeTypes = [
  { key: 'academic', label: 'Academic fee' },
  { key: 'hostel', label: 'Hostel fee' },
  { key: 'transportation', label: 'Transportation fee' },
  { key: 'exam', label: 'Exam fee' },
]

const feeCategoryOptions = [
  { value: 'standard', label: 'Standard Plan · ₹50,000 / sem', amount: 50000, shortLabel: 'Standard' },
  { value: 'no_father', label: 'No Father (Single Parent) · ₹25,000 / sem', amount: 25000, shortLabel: 'No Father' },
  { value: 'no_parent', label: 'No Parent · ₹10,000 / sem', amount: 10000, shortLabel: 'No Parent' },
]

const feeDiscountOptions = [
  { value: '0', label: 'No discount (0%)', percent: 0 },
  { value: '10', label: '10% Discount', percent: 10 },
  { value: '20', label: '20% Discount', percent: 20 },
]

const paymentModeOptions = [
  { value: 'cash', label: 'Cash (Accounts Counter)' },
  { value: 'challan', label: 'Bank Challan' },
  { value: 'dd', label: 'Demand Draft (DD)' },
  { value: 'upi_counter', label: 'Counter UPI / QR' },
  { value: 'card_counter', label: 'Counter Card / POS' },
  { value: 'other', label: 'Other Offline Mode' },
]

function getAcademicBaseFee(feeCategory = 'standard') {
  return feeCategoryOptions.find((item) => item.value === feeCategory)?.amount ?? STANDARD_FEES.academic
}

function getComputedAcademicFee(services = {}) {
  const base = getAcademicBaseFee(services?.feeCategory)
  const discount = [0, 10, 20].includes(Number(services?.feeDiscountPercent))
    ? Number(services.feeDiscountPercent)
    : 0
  return Math.round(base * (1 - discount / 100))
}

function getFeePlanLabel(services = {}) {
  const cat = feeCategoryOptions.find((item) => item.value === services?.feeCategory) || feeCategoryOptions[0]
  const discount = [0, 10, 20].includes(Number(services?.feeDiscountPercent))
    ? Number(services.feeDiscountPercent)
    : 0
  return discount > 0 ? `${cat.shortLabel} · ${discount}% Off` : cat.shortLabel
}

function getPaymentModeLabel(mode) {
  return paymentModeOptions.find((item) => item.value === mode)?.label || 'Offline Counter'
}

function getStudentSemesterFees(student, semester) {
  const services = student?.studentServices || {}
  const hasHostel = Boolean(services.hostel)
  const fees = {
    academic: getComputedAcademicFee(services),
    hostel: hasHostel ? STANDARD_FEES.hostel : 0,
    transportation: services.usesTransport ? STANDARD_FEES.transportation : 0,
    exam: STANDARD_FEES.exam,
  }
  const record = services.semesterFees?.find(
    (item) => item.semester === Number(semester),
  )
  const amounts = {
    academic: record?.assessedAcademic ?? fees.academic,
    hostel: record?.assessedHostel ?? fees.hostel,
    transportation: record?.assessedTransportation ?? fees.transportation,
    exam: record?.assessedExam ?? fees.exam,
  }

  return feeTypes.map(({ key, label }) => ({
    key,
    label,
    amount: amounts[key],
    paid: record?.[`${key}Paid`] || 0,
    balance: amounts[key] - (record?.[`${key}Paid`] || 0),
  }))
}

function formatCurrency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value)
}

function getHostelLabel(hostel) {
  return {
    'girls-hostel-a': 'Girls Hostel A',
    'girls-hostel-b': 'Girls Hostel B',
    'boys-hostel-a': 'Boys Hostel A',
    'boys-hostel-b': 'Boys Hostel B',
  }[hostel] || 'No hostel assigned'
}

export {
  STANDARD_FEES,
  feeCategoryOptions,
  feeDiscountOptions,
  feeTypes,
  formatCurrency,
  getAcademicBaseFee,
  getComputedAcademicFee,
  getFeePlanLabel,
  getHostelLabel,
  getPaymentModeLabel,
  getStudentSemesterFees,
  paymentModeOptions,
}
