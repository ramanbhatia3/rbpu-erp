require('dotenv').config()

const connectDB = require('../config/db')
const Class = require('../models/Class')
const Department = require('../models/Department')
const Event = require('../models/Event')
const Settings = require('../models/Settings')
const Subject = require('../models/Subject')
const SubjectLecturePlan = require('../models/SubjectLecturePlan')
const Syllabus = require('../models/Syllabus')
const Timetable = require('../models/Timetable')
const TimetableConfiguration = require('../models/TimetableConfiguration')
const TimetableVersion = require('../models/TimetableVersion')
const User = require('../models/User')
const { getCurrentAcademicYear } = require('../utils/academicYear')
const { inferRoomTypeForSubject } = require('../utils/roomTypes')
const {
  buildSubjectSyllabusBlueprint,
  isPracticalOrLabSubject,
} = require('../utils/subjectSyllabusCatalog')
const {
  calculateSemesterLecturePlan,
  getSemesterDateWindow,
} = require('../utils/syllabusPlanner')

function getId(value) {
  return String(value?._id || value || '')
}

async function run() {
  await connectDB()

  // 1. Remove all existing timetable entries and version snapshots.
  const [deletedEntries, deletedVersions] = await Promise.all([
    Timetable.deleteMany({}),
    TimetableVersion.deleteMany({}),
  ])

  // 2. Enforce university defaults: min 4 lectures/week for Theory, min 2 for Practical/Lab.
  const settings = await Settings.findOneAndUpdate(
    { key: 'university' },
    {
      $set: {
        defaultTheoryWeeklyLectures: 4,
        defaultLabWeeklyLectures: 2,
      },
      $setOnInsert: {
        key: 'university',
        minSemesterLectures: 45,
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
  )

  const [classes, allSubjects, ttConfig, allHolidays, adminUser] = await Promise.all([
    Class.find().populate('department', 'name code').lean(),
    Subject.find().lean(),
    TimetableConfiguration.findOne({ key: 'university' }).lean(),
    Event.find({ type: { $in: ['holiday', 'exam'] } }).select('date endDate visibility department class').lean(),
    User.findOne({ role: 'superadmin', isActive: true }).select('_id').lean(),
  ])

  const workingDays = ttConfig?.workingDays?.length
    ? ttConfig.workingDays
    : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
  const lectureDurationMinutes = Number(ttConfig?.lectureDuration || 50)

  // 3. Enforce weekly lecture floors and clean lab roomType metadata across every Subject.
  const unmatchedNames = new Set()
  let theoryCount = 0
  let practicalCount = 0
  let minTheoryWeekly = Infinity
  let minPracticalWeekly = Infinity

  const blueprintBySubjectId = new Map()
  const bulkSubjectOps = []

  for (const subject of allSubjects) {
    const blueprint = buildSubjectSyllabusBlueprint(subject)
    blueprintBySubjectId.set(getId(subject), blueprint)

    if (!blueprint.matchedSpecific) {
      unmatchedNames.add(`${subject.name} (${subject.code})`)
    }

    if (blueprint.isPractical) {
      practicalCount += 1
      minPracticalWeekly = Math.min(minPracticalWeekly, blueprint.weeklyTarget)
    } else {
      theoryCount += 1
      minTheoryWeekly = Math.min(minTheoryWeekly, blueprint.weeklyTarget)
    }

    const updatedFields = {
      weeklyPeriods: blueprint.weeklyTarget,
    }
    if (subject.isLab && subject.roomType === 'Classroom') {
      updatedFields.roomType = inferRoomTypeForSubject(subject)
    }

    bulkSubjectOps.push({
      updateOne: {
        filter: { _id: subject._id },
        update: { $set: updatedFields },
      },
    })
  }

  if (bulkSubjectOps.length > 0) {
    await Subject.bulkWrite(bulkSubjectOps)
  }

  // 4. Populate/upsert Syllabus & SubjectLecturePlan for every class & subject.
  const subjectsByClassId = new Map()
  for (const subject of allSubjects) {
    const cid = getId(subject.class)
    if (!cid) continue
    if (!subjectsByClassId.has(cid)) subjectsByClassId.set(cid, [])
    subjectsByClassId.get(cid).push(subject)
  }

  let syllabiUpserted = 0
  let plansUpserted = 0

  for (const cls of classes) {
    const classIdStr = getId(cls)
    const classSubjects = subjectsByClassId.get(classIdStr) || []
    if (classSubjects.length === 0) continue

    const deptIdStr = getId(cls.department)
    const academicYear = cls.academicYear || getCurrentAcademicYear()
    const windowDates = getSemesterDateWindow(cls.semester, academicYear, settings)
    const relevantHolidays = allHolidays.filter(
      (ev) =>
        ev.visibility === 'university' ||
        (ev.visibility === 'department' && getId(ev.department) === deptIdStr) ||
        (ev.visibility === 'class' && getId(ev.class) === classIdStr),
    )

    const syllabusSubjects = []
    const planPayloads = []

    for (const sub of classSubjects) {
      const blueprint = blueprintBySubjectId.get(getId(sub))
      const isPractical = isPracticalOrLabSubject(sub)
      const calc = calculateSemesterLecturePlan({
        semesterStartDate: windowDates.semesterStartDate,
        semesterEndDate: windowDates.semesterEndDate,
        workingDays,
        nonTeachingEvents: relevantHolidays,
        requiredHours: blueprint.requiredHours,
        lectureDurationMinutes,
      })

      const minimumLectures = isPractical
        ? Math.max(24, calc.minimumLectures)
        : Math.max(Number(settings.minSemesterLectures || 45), calc.minimumLectures)

      syllabusSubjects.push({
        subject: sub._id,
        name: sub.name,
        code: sub.code,
        type: sub.type,
        requiredHours: blueprint.requiredHours,
        minimumLectures,
        weeklyTarget: blueprint.weeklyTarget,
        requiresConsecutivePeriods: Boolean(sub.requiresConsecutivePeriods),
        consecutivePeriodCount: Number(sub.consecutivePeriodCount || 1),
        units: blueprint.units,
        needsManualReview: false,
      })

      planPayloads.push({
        subject: sub._id,
        calc,
        minimumLectures,
        requiredHours: blueprint.requiredHours,
        weeklyTarget: blueprint.weeklyTarget,
      })
    }

    const actorId = adminUser?._id || classSubjects[0]?.teacher
    const syllabusDoc = await Syllabus.findOneAndUpdate(
      { class: cls._id, academicYear },
      {
        $set: {
          department: cls.department?._id || cls.department,
          semester: cls.semester,
          fileName: '',
          fileType: 'manual',
          extractionMethod: 'manual',
          semesterStartDate: windowDates.semesterStartDate,
          semesterEndDate: windowDates.semesterEndDate,
          subjects: syllabusSubjects,
          status: 'approved',
          approvedBy: actorId,
          approvedAt: new Date(),
        },
        $setOnInsert: {
          createdBy: actorId,
        },
      },
      { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
    )
    syllabiUpserted += 1

    for (const item of planPayloads) {
      await SubjectLecturePlan.findOneAndUpdate(
        {
          class: cls._id,
          subject: item.subject,
          academicYear,
        },
        {
          $set: {
            department: cls.department?._id || cls.department,
            syllabus: syllabusDoc._id,
            semester: cls.semester,
            semesterStartDate: item.calc.semesterStartDate,
            semesterEndDate: item.calc.semesterEndDate,
            availableTeachingDays: item.calc.availableTeachingDays,
            availableTeachingWeeks: item.calc.availableTeachingWeeks,
            requiredHours: item.requiredHours,
            lectureDurationMinutes: item.calc.lectureDurationMinutes,
            minimumLectures: item.minimumLectures,
            weeklyTarget: item.weeklyTarget,
            monthlyTargets: item.calc.monthlyTargets,
          },
          $setOnInsert: {
            completedLectures: 0,
            completionLogs: [],
          },
        },
        { upsert: true, returnDocument: 'after', runValidators: true },
      )
      plansUpserted += 1
    }
  }

  const [finalTTCount, finalTTVCount, finalSylCount, finalPlanCount, verifiedMissingUnits] = await Promise.all([
    Timetable.countDocuments(),
    TimetableVersion.countDocuments(),
    Syllabus.countDocuments(),
    SubjectLecturePlan.countDocuments(),
    Syllabus.aggregate([
      { $unwind: '$subjects' },
      { $match: { $expr: { $eq: [{ $size: '$subjects.units' }, 0] } } },
      { $count: 'missingUnits' },
    ]),
  ])

  console.log(
    JSON.stringify(
      {
        deletedTimetableEntries: deletedEntries.deletedCount,
        deletedTimetableVersions: deletedVersions.deletedCount,
        settingsDefaults: {
          minSemesterLectures: settings.minSemesterLectures,
          defaultTheoryWeeklyLectures: settings.defaultTheoryWeeklyLectures,
          defaultLabWeeklyLectures: settings.defaultLabWeeklyLectures,
        },
        subjectsProcessed: allSubjects.length,
        theoryCount,
        practicalCount,
        minTheoryWeekly,
        minPracticalWeekly,
        unmatchedCatalogCount: unmatchedNames.size,
        unmatchedNames: [...unmatchedNames],
        syllabiUpserted,
        plansUpserted,
        finalDbCounts: {
          timetables: finalTTCount,
          timetableVersions: finalTTVCount,
          syllabi: finalSylCount,
          subjectLecturePlans: finalPlanCount,
          subjectsWithoutUnits: verifiedMissingUnits[0]?.missingUnits || 0,
        },
      },
      null,
      2,
    ),
  )

  process.exit(0)
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
