function getStudentAcademicProgress(startingYear, date = new Date()) {
  if (startingYear === undefined || startingYear === null || startingYear === '') {
    return {
      currentSemester: null,
      academicStatus: 'unknown',
      lastCompletedSemester: null,
    }
  }

  const year = Number(startingYear)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return {
      currentSemester: null,
      academicStatus: 'unknown',
      lastCompletedSemester: null,
    }
  }

  const semesterOneStart = new Date(year, 7, 1)
  if (date < semesterOneStart) {
    return {
      currentSemester: 1,
      academicStatus: 'notStarted',
      lastCompletedSemester: 0,
    }
  }

  // Odd semester: 1 Aug – 10 Jan; Even semester: 11 Jan – 31 July.
  const calYear = date.getFullYear()
  const calMonth = date.getMonth() + 1
  const calDay = date.getDate()
  const isEven = (calMonth === 1 && calDay >= 11) || (calMonth >= 2 && calMonth <= 7)
  const cycleStartYear = calMonth >= 8 ? calYear : calYear - 1
  const termNumber = 2 * (cycleStartYear - year) + (isEven ? 2 : 1)

  if (termNumber > 8) {
    return {
      currentSemester: null,
      academicStatus: 'alumni',
      lastCompletedSemester: 8,
    }
  }

  const currentSemester = Math.max(1, termNumber)
  return {
    currentSemester,
    academicStatus: 'studying',
    lastCompletedSemester: currentSemester - 1,
  }
}

module.exports = { getStudentAcademicProgress }
