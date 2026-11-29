const Class = require('../models/Class')
const Department = require('../models/Department')
const User = require('../models/User')
const { getStudentAcademicProgress } = require('./studentAcademic')

const programCodes = new Set(['CSE', 'IT', 'ME', 'CE'])

function getStudentProgramCode(value) {
  const program = String(value || '').trim().toUpperCase()
  return programCodes.has(program) ? program : null
}

function getStudentPlacementTarget(programValue, startingYear, date = new Date()) {
  const progress = getStudentAcademicProgress(startingYear, date)
  if (progress.academicStatus === 'unknown') {
    return { progress, placement: null }
  }

  const program = getStudentProgramCode(programValue)
  if (!program) {
    throw new Error('Student program must be CSE, IT, ME, or CE.')
  }

  const semester = progress.academicStatus === 'alumni'
    ? 8
    : progress.currentSemester

  return {
    progress,
    placement: {
      program,
      semester,
      departmentCode: semester <= 2 ? 'AS' : program,
    },
  }
}

async function findStudentPlacement(program, startingYear, date = new Date(), preferredSection = '') {
  const { progress, placement } = getStudentPlacementTarget(
    program,
    startingYear,
    date,
  )
  if (!placement) return { progress, placement: null }

  const department = await Department.findOne({
    code: placement.departmentCode,
  }).select('_id code')
  if (!department) {
    throw new Error(`Department ${placement.departmentCode} is missing for student placement.`)
  }

  const matchingClasses = await Class.find({
    department: department._id,
    name: placement.program,
    semester: placement.semester,
  }).select('_id section').sort({ section: 1 })

  const sectionCode = String(preferredSection || '').trim().toUpperCase()
  const classRecord =
    (sectionCode && matchingClasses.find((item) => String(item.section || '').toUpperCase() === sectionCode)) ||
    matchingClasses[0]

  if (!classRecord) {
    throw new Error(
      `Class ${placement.program}, semester ${placement.semester} is missing for student placement.`,
    )
  }

  return { progress, placement, department, classRecord }
}

async function synchronizeStudentPlacement(student, date = new Date()) {
  if (student.role !== 'student') return null

  const progress = getStudentAcademicProgress(student.startingYear, date)
  if (!student.class || progress.academicStatus === 'unknown') return progress

  let program = student.program
  let classSection = ''
  if (!program && student.class) {
    const classRecord = typeof student.class === 'object' && student.class.name
      ? student.class
      : await Class.findById(student.class).select('name section')
    program = classRecord?.name
    classSection = classRecord?.section || ''
  } else if (typeof student.class === 'object' && student.class.section) {
    classSection = student.class.section
  }

  if (!program) return progress

  const preferredSection = student.section || classSection
  const result = await findStudentPlacement(program, student.startingYear, date, preferredSection)
  if (!result.placement) return result.progress

  const changed =
    String(student.department) !== String(result.department._id) ||
    String(student.class) !== String(result.classRecord._id) ||
    student.program !== result.placement.program

  if (changed) {
    student.department = result.department._id
    student.class = result.classRecord._id
    student.program = result.placement.program
    await student.save()
  }

  return result.progress
}

async function synchronizeAllStudentPlacements(date = new Date()) {
  const [departments, classes, students] = await Promise.all([
    Department.find({ code: { $in: ['AS', 'CSE', 'IT', 'ME', 'CE'] } })
      .select('_id code')
      .lean(),
    Class.find({})
      .select('_id department name semester section')
      .sort({ section: 1 })
      .lean(),
    User.find({ role: 'student' })
      .select('_id role department class program section startingYear')
      .lean(),
  ])

  const deptByCode = new Map(departments.map((dept) => [dept.code, dept]))
  const classesById = new Map(classes.map((cls) => [String(cls._id), cls]))
  const classesByKey = new Map()
  for (const cls of classes) {
    const key = `${cls.department}:${cls.name}:${cls.semester}`
    if (!classesByKey.has(key)) classesByKey.set(key, [])
    classesByKey.get(key).push(cls)
  }

  const bulkOps = []

  for (const student of students) {
    const progress = getStudentAcademicProgress(student.startingYear, date)
    if (!student.class || progress.academicStatus === 'unknown') continue

    const currentClass = classesById.get(String(student.class))
    const program = getStudentProgramCode(student.program || currentClass?.name)
    if (!program) continue

    const { placement } = getStudentPlacementTarget(program, student.startingYear, date)
    if (!placement) continue

    const targetDept = deptByCode.get(placement.departmentCode)
    if (!targetDept) continue

    const matchingClasses = classesByKey.get(
      `${targetDept._id}:${placement.program}:${placement.semester}`,
    ) || []
    if (matchingClasses.length === 0) continue

    const preferredSection = String(student.section || currentClass?.section || '').trim().toUpperCase()
    const targetClass =
      (preferredSection && matchingClasses.find((item) => String(item.section || '').toUpperCase() === preferredSection)) ||
      matchingClasses[0]

    const changed =
      String(student.department) !== String(targetDept._id) ||
      String(student.class) !== String(targetClass._id) ||
      student.program !== placement.program

    if (changed) {
      bulkOps.push({
        updateOne: {
          filter: { _id: student._id },
          update: {
            $set: {
              department: targetDept._id,
              class: targetClass._id,
              program: placement.program,
            },
          },
        },
      })
    }
  }

  if (bulkOps.length > 0) {
    await User.bulkWrite(bulkOps, { ordered: false })
  }

  return students.length
}

module.exports = {
  findStudentPlacement,
  getStudentProgramCode,
  getStudentPlacementTarget,
  synchronizeAllStudentPlacements,
  synchronizeStudentPlacement,
}
