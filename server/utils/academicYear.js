function getIstDateParts(date = new Date()) {
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date)

  return {
    year: Number(dateParts.find((part) => part.type === 'year').value),
    month: Number(dateParts.find((part) => part.type === 'month').value),
    day: Number(dateParts.find((part) => part.type === 'day').value),
  }
}

// Even semester runs 11 Jan – 31 July; Odd semester runs 1 Aug – 10 Jan (IST).
function getActiveSemesterTerm(date = new Date()) {
  const { month, day } = getIstDateParts(date)
  if ((month === 1 && day >= 11) || (month >= 2 && month <= 7)) {
    return 'even'
  }
  return 'odd'
}

function getActiveTermSemesters(dateOrTerm = new Date()) {
  const term = typeof dateOrTerm === 'string'
    ? dateOrTerm
    : getActiveSemesterTerm(dateOrTerm)
  return term === 'even' ? [2, 4, 6, 8] : [1, 3, 5, 7]
}

// Academic year runs 1 Aug through 31 July in Indian Standard Time (e.g., "2026-27").
function getCurrentAcademicYear(date = new Date()) {
  const { year, month } = getIstDateParts(date)
  const startYear = month >= 8 ? year : year - 1

  return `${startYear}-${String(startYear + 1).slice(-2)}`
}

module.exports = {
  getActiveSemesterTerm,
  getActiveTermSemesters,
  getCurrentAcademicYear,
  getIstDateParts,
}
