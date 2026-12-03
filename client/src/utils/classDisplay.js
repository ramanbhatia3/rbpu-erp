function getIstMonthDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date)

  return {
    month: Number(parts.find((part) => part.type === 'month')?.value || 1),
    day: Number(parts.find((part) => part.type === 'day')?.value || 1),
  }
}

function getActiveSemesterTerm(date = new Date()) {
  const { month, day } = getIstMonthDay(date)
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

function isSemesterInActiveTerm(semester, dateOrTerm = new Date()) {
  return getActiveTermSemesters(dateOrTerm).includes(Number(semester))
}

function getSemesterLabel(semester) {
  const value = Number(semester)
  if (!Number.isInteger(value) || value < 1) return `Semester ${semester}`

  const lastTwoDigits = value % 100
  const suffix = lastTwoDigits >= 11 && lastTwoDigits <= 13
    ? 'th'
    : ({ 1: 'st', 2: 'nd', 3: 'rd' }[value % 10] || 'th')

  return `${value}${suffix}`
}

function getSemesterTerm(semester) {
  return Number(semester) % 2 === 1
    ? 'Odd semester · 1 Aug–10 Jan'
    : 'Even semester · 11 Jan–31 Jul'
}

function formatClassLabel(classItem) {
  const sectionText = classItem.section ? ` · Sec ${classItem.section}` : ''
  return `${classItem.name} ${getSemesterLabel(classItem.semester)}${sectionText}`
}

function sortClassesBySemester(classes) {
  return [...classes].sort((first, second) =>
    Number(first.semester) - Number(second.semester) ||
    String(first.name || '').localeCompare(String(second.name || '')) ||
    String(first.section || '').localeCompare(String(second.section || '')),
  )
}

export {
  formatClassLabel,
  getActiveSemesterTerm,
  getActiveTermSemesters,
  getSemesterTerm,
  isSemesterInActiveTerm,
  sortClassesBySemester,
}
