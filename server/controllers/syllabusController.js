const mongoose = require('mongoose')
const Class = require('../models/Class')
const Event = require('../models/Event')
const Settings = require('../models/Settings')
const Subject = require('../models/Subject')
const SubjectLecturePlan = require('../models/SubjectLecturePlan')
const Syllabus = require('../models/Syllabus')
const Timetable = require('../models/Timetable')
const TimetableConfiguration = require('../models/TimetableConfiguration')
const { createNotificationsForUsers } = require('../utils/notifications')
const { getCurrentAcademicYear } = require('../utils/academicYear')
const {
  calculateSemesterLecturePlan,
  extractSyllabusWithOptionalAI,
  extractTextFromUploadedDocument,
  getSemesterDateWindow,
} = require('../utils/syllabusPlanner')

function getId(value) {
  return String(value?._id || value || '')
}

async function loadClassContext(classId) {
  const [classRecord, settings, ttConfig] = await Promise.all([
    Class.findById(classId).populate('department', 'name code'),
    Settings.findOne({ key: 'university' }),
    TimetableConfiguration.findOne({ key: 'university' }),
  ])

  if (!classRecord) return { error: 'Class not found.' }

  const departmentId = getId(classRecord.department)
  const academicYear = classRecord.academicYear || getCurrentAcademicYear()
  const nonTeachingEvents = await Event.find({
    type: { $in: ['holiday', 'exam'] },
    $or: [
      { visibility: 'university' },
      { visibility: 'department', department: departmentId },
      { visibility: 'class', class: classRecord._id },
    ],
  }).select('title type date endDate')

  const defaultWindow = getSemesterDateWindow(classRecord.semester, academicYear, settings)

  return {
    classRecord,
    departmentId,
    academicYear,
    settings,
    workingDays: ttConfig?.workingDays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    lectureDurationMinutes: ttConfig?.lectureDuration || 50,
    nonTeachingEvents,
    defaultWindow,
  }
}

async function extractSyllabus(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Choose a syllabus file (.pdf, .txt, .md, or .csv) to extract.' })
    }

    const { classId } = req.body
    if (!mongoose.isValidObjectId(classId)) {
      return res.status(400).json({ message: 'Select a valid class before extracting syllabus.' })
    }

    const context = await loadClassContext(classId)
    if (context.error) {
      return res.status(404).json({ message: context.error })
    }

    const { fileType, text } = extractTextFromUploadedDocument(req.file.buffer, req.file.originalname)
    const extraction = text
      ? await extractSyllabusWithOptionalAI(text)
      : {
          usedAI: false,
          subjects: [],
          warnings: [
            'No selectable text could be read from this document (it may be a scanned image PDF). Enter or paste subject details manually below.',
          ],
        }

    const existingSubjects = await Subject.find({ class: classId }).select('_id name code type weeklyPeriods isLab requiresConsecutivePeriods consecutivePeriodCount')
    const enrichedSubjects = extraction.subjects.map((item) => {
      const matched = existingSubjects.find(
        (sub) =>
          (item.code && sub.code && sub.code.toUpperCase() === item.code.toUpperCase()) ||
          sub.name.toLowerCase() === item.name.toLowerCase(),
      )

      let calc = null
      if (item.requiredHours > 0) {
        try {
          calc = calculateSemesterLecturePlan({
            semesterStartDate: req.body.semesterStartDate || context.defaultWindow.semesterStartDate,
            semesterEndDate: req.body.semesterEndDate || context.defaultWindow.semesterEndDate,
            workingDays: context.workingDays,
            nonTeachingEvents: context.nonTeachingEvents,
            requiredHours: item.requiredHours,
            lectureDurationMinutes: context.lectureDurationMinutes,
          })
        } catch {
          calc = null
        }
      }

      return {
        ...item,
        subject: matched?._id || '',
        minimumLectures: calc ? calc.minimumLectures : 0,
        weeklyTarget: calc ? calc.weeklyTarget : 0,
      }
    })

    return res.json({
      fileName: req.file.originalname,
      fileType,
      extractionMethod: extraction.usedAI ? 'ai' : 'heuristic',
      extractedText: text.slice(0, 15000),
      subjects: enrichedSubjects,
      existingSubjects,
      warnings: extraction.warnings,
      semesterWindow: context.defaultWindow,
      lectureDurationMinutes: context.lectureDurationMinutes,
      workingDays: context.workingDays,
    })
  } catch (error) {
    return next(error)
  }
}

async function calculateLectureRequirements(req, res, next) {
  try {
    const { classId, requiredHours, semesterStartDate, semesterEndDate } = req.body
    const context = await loadClassContext(classId)
    if (context.error) {
      return res.status(404).json({ message: context.error })
    }

    const calculation = calculateSemesterLecturePlan({
      semesterStartDate: semesterStartDate || context.defaultWindow.semesterStartDate,
      semesterEndDate: semesterEndDate || context.defaultWindow.semesterEndDate,
      workingDays: context.workingDays,
      nonTeachingEvents: context.nonTeachingEvents,
      requiredHours: Number(requiredHours || 0),
      lectureDurationMinutes: context.lectureDurationMinutes,
    })

    return res.json({
      calculation,
      holidayCount: context.nonTeachingEvents.length,
    })
  } catch (error) {
    return res.status(400).json({ message: error.message })
  }
}

async function approveSyllabusPlan(req, res, next) {
  try {
    const {
      classId,
      fileName,
      fileType,
      extractionMethod,
      extractedText,
      semesterStartDate,
      semesterEndDate,
      subjects: submittedSubjects,
      syncWeeklyPeriods,
    } = req.body

    const context = await loadClassContext(classId)
    if (context.error) {
      return res.status(404).json({ message: context.error })
    }

    const startStr = semesterStartDate || context.defaultWindow.semesterStartDate
    const endStr = semesterEndDate || context.defaultWindow.semesterEndDate

    const savedSyllabusSubjects = []
    const savedPlans = []

    for (const item of submittedSubjects) {
      const subjectId = item.subject
      const subjectRecord = await Subject.findOne({ _id: subjectId, class: classId })
      if (!subjectRecord) {
        return res.status(400).json({
          message: `Subject "${item.name || subjectId}" must belong to the selected class.`,
        })
      }

      const requiredHours = Number(item.requiredHours)
      if (!Number.isFinite(requiredHours) || requiredHours <= 0) {
        return res.status(400).json({
          message: `Enter valid required teaching hours (> 0) for ${subjectRecord.name}.`,
        })
      }

      const calc = calculateSemesterLecturePlan({
        semesterStartDate: startStr,
        semesterEndDate: endStr,
        workingDays: context.workingDays,
        nonTeachingEvents: context.nonTeachingEvents,
        requiredHours,
        lectureDurationMinutes: context.lectureDurationMinutes,
      })

      const finalMinimumLectures = item.minimumLectures !== undefined && Number(item.minimumLectures) > 0
        ? Math.round(Number(item.minimumLectures))
        : calc.minimumLectures
      const finalWeeklyTarget = item.weeklyTarget !== undefined && Number(item.weeklyTarget) > 0
        ? Math.round(Number(item.weeklyTarget))
        : calc.weeklyTarget

      savedSyllabusSubjects.push({
        subject: subjectRecord._id,
        name: subjectRecord.name,
        code: subjectRecord.code,
        type: subjectRecord.type,
        requiredHours,
        minimumLectures: finalMinimumLectures,
        weeklyTarget: finalWeeklyTarget,
        requiresConsecutivePeriods: Boolean(subjectRecord.requiresConsecutivePeriods),
        consecutivePeriodCount: Number(subjectRecord.consecutivePeriodCount || 1),
        units: Array.isArray(item.units) ? item.units : [],
        needsManualReview: false,
      })

      if (syncWeeklyPeriods) {
        subjectRecord.weeklyPeriods = Math.min(12, Math.max(1, finalWeeklyTarget))
        await subjectRecord.save()
      }
    }

    const syllabus = await Syllabus.create({
      department: context.departmentId,
      class: classId,
      semester: context.classRecord.semester,
      academicYear: context.academicYear,
      fileName: fileName || '',
      fileType: fileType || 'manual',
      extractionMethod: extractionMethod || 'manual',
      extractedText: String(extractedText || '').slice(0, 30000),
      semesterStartDate: startStr,
      semesterEndDate: endStr,
      subjects: savedSyllabusSubjects,
      status: 'approved',
      createdBy: req.user._id,
      approvedBy: req.user._id,
      approvedAt: new Date(),
    })

    for (const sub of savedSyllabusSubjects) {
      const calc = calculateSemesterLecturePlan({
        semesterStartDate: startStr,
        semesterEndDate: endStr,
        workingDays: context.workingDays,
        nonTeachingEvents: context.nonTeachingEvents,
        requiredHours: sub.requiredHours,
        lectureDurationMinutes: context.lectureDurationMinutes,
      })

      const plan = await SubjectLecturePlan.findOneAndUpdate(
        {
          class: classId,
          subject: sub.subject,
          academicYear: context.academicYear,
        },
        {
          $set: {
            department: context.departmentId,
            syllabus: syllabus._id,
            semester: context.classRecord.semester,
            semesterStartDate: calc.semesterStartDate,
            semesterEndDate: calc.semesterEndDate,
            availableTeachingDays: calc.availableTeachingDays,
            availableTeachingWeeks: calc.availableTeachingWeeks,
            requiredHours: sub.requiredHours,
            lectureDurationMinutes: calc.lectureDurationMinutes,
            minimumLectures: sub.minimumLectures,
            weeklyTarget: sub.weeklyTarget,
            monthlyTargets: calc.monthlyTargets,
          },
          $setOnInsert: {
            completedLectures: 0,
            completionLogs: [],
          },
        },
        { returnDocument: 'after', upsert: true, runValidators: true },
      )
      savedPlans.push(plan)
    }

    const teacherIds = await Subject.find({
      _id: { $in: savedSyllabusSubjects.map((item) => item.subject) },
    }).distinct('teacher')
    await createNotificationsForUsers({
      recipientIds: teacherIds,
      title: 'Syllabus & lecture plan approved',
      message: `Lecture targets were approved for ${context.classRecord.name} Sem ${context.classRecord.semester}${context.classRecord.section ? `-${context.classRecord.section}` : ''}. Track and log completed lectures in Syllabus.`,
      category: 'syllabus',
      linkPath: '/dashboard/teacher/syllabus',
      metadata: { classId, syllabusId: syllabus._id },
    })

    return res.status(201).json({
      message: 'Syllabus approved and lecture targets saved.',
      syllabus,
      plans: savedPlans,
    })
  } catch (error) {
    return next(error)
  }
}

async function listSyllabi(req, res, next) {
  try {
    const filter = {}
    if (req.query.department) filter.department = req.query.department
    if (req.query.class) filter.class = req.query.class

    if (req.user.role === 'teacher') {
      const [advisedClasses, taughtClasses] = await Promise.all([
        Class.find({ advisor: req.user._id }).distinct('_id'),
        Subject.find({ teacher: req.user._id }).distinct('class'),
      ])
      filter.class = { $in: [...new Set([...advisedClasses, ...taughtClasses])] }
    }

    const syllabi = await Syllabus.find(filter)
      .populate('department', 'name code')
      .populate('class', 'name semester section academicYear')
      .populate('approvedBy', 'name')
      .sort({ createdAt: -1 })

    return res.json({ syllabi })
  } catch (error) {
    return next(error)
  }
}

async function getSyllabusProgress(req, res, next) {
  try {
    const filter = {}
    if (req.query.department) filter.department = req.query.department
    if (req.query.class) filter.class = req.query.class
    if (req.query.semester) filter.semester = Number(req.query.semester)

    if (req.user.role === 'teacher') {
      const teacherSubjects = await Subject.find({ teacher: req.user._id }).distinct('_id')
      filter.subject = { $in: teacherSubjects }
    }

    const [plans, ttConfig, allHolidays] = await Promise.all([
      SubjectLecturePlan.find(filter)
        .populate('department', 'name code')
        .populate('class', 'name semester section academicYear')
        .populate({
          path: 'subject',
          select: 'name code type weeklyPeriods isLab teacher',
          populate: { path: 'teacher', select: 'name email' },
        })
        .populate('completionLogs.markedBy', 'name')
        .sort({ semester: 1, createdAt: -1 }),
      TimetableConfiguration.findOne({ key: 'university' }),
      Event.find({ type: { $in: ['holiday', 'exam'] } }).select('date endDate visibility department class'),
    ])

    const classIds = [...new Set(plans.map((p) => getId(p.class)).filter(Boolean))]
    const timetableCounts = await Timetable.aggregate([
      { $match: { classId: { $in: classIds.map((id) => new mongoose.Types.ObjectId(id)) }, status: { $in: ['draft', 'published'] } } },
      { $group: { _id: { classId: '$classId', subjectId: '$subjectId' }, weeklyPeriods: { $sum: 1 } } },
    ])

    const plannedWeeklyMap = new Map()
    for (const row of timetableCounts) {
      plannedWeeklyMap.set(`${row._id.classId}:${row._id.subjectId}`, row.weeklyPeriods)
    }

    const workingDays = ttConfig?.workingDays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']

    const enrichedPlans = plans.map((plan) => {
      const planObj = plan.toObject()
      const classIdStr = getId(plan.class)
      const deptIdStr = getId(plan.department)
      const subjectIdStr = getId(plan.subject)

      const relevantHolidays = allHolidays.filter(
        (ev) =>
          ev.visibility === 'university' ||
          (ev.visibility === 'department' && getId(ev.department) === deptIdStr) ||
          (ev.visibility === 'class' && getId(ev.class) === classIdStr),
      )

      let expectedCompletedByToday = 0
      try {
        const currentCalc = calculateSemesterLecturePlan({
          semesterStartDate: plan.semesterStartDate,
          semesterEndDate: plan.semesterEndDate,
          workingDays,
          nonTeachingEvents: relevantHolidays,
          requiredHours: plan.requiredHours,
          lectureDurationMinutes: plan.lectureDurationMinutes,
        })
        expectedCompletedByToday = currentCalc.expectedCompletedByToday
      } catch {
        expectedCompletedByToday = 0
      }

      const plannedWeeklyLectures = plannedWeeklyMap.get(`${classIdStr}:${subjectIdStr}`) || 0
      const plannedTotalLectures = Math.round(plannedWeeklyLectures * plan.availableTeachingWeeks)
      const completedLectures = plan.completedLectures || 0
      const remainingLectures = Math.max(0, plan.minimumLectures - completedLectures)
      const completionPercentage = plan.minimumLectures > 0
        ? Math.min(100, Number(((completedLectures / plan.minimumLectures) * 100).toFixed(1)))
        : 0
      const behindSchedule = completedLectures < expectedCompletedByToday
      const shortfallLectures = Math.max(0, expectedCompletedByToday - completedLectures)

      return {
        ...planObj,
        plannedWeeklyLectures,
        plannedTotalLectures,
        remainingLectures,
        completionPercentage,
        expectedCompletedByToday,
        behindSchedule,
        shortfallLectures,
      }
    })

    const behindCount = enrichedPlans.filter((item) => item.behindSchedule).length
    const avgCompletion = enrichedPlans.length > 0
      ? Number(
          (
            enrichedPlans.reduce((sum, item) => sum + item.completionPercentage, 0) /
            enrichedPlans.length
          ).toFixed(1),
        )
      : 0

    return res.json({
      plans: enrichedPlans,
      summary: {
        totalPlans: enrichedPlans.length,
        behindScheduleCount: behindCount,
        onTrackCount: enrichedPlans.length - behindCount,
        averageCompletionPercentage: avgCompletion,
      },
    })
  } catch (error) {
    return next(error)
  }
}

async function updateLecturePlan(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.planId)) {
      return res.status(400).json({ message: 'Lecture plan ID is invalid.' })
    }

    const plan = await SubjectLecturePlan.findById(req.params.planId)
    if (!plan) {
      return res.status(404).json({ message: 'Lecture plan not found.' })
    }

    const context = await loadClassContext(plan.class)
    if (context.error) {
      return res.status(404).json({ message: context.error })
    }

    const requiredHours = req.body.requiredHours !== undefined
      ? Number(req.body.requiredHours)
      : plan.requiredHours
    const startStr = req.body.semesterStartDate || plan.semesterStartDate
    const endStr = req.body.semesterEndDate || plan.semesterEndDate

    const calc = calculateSemesterLecturePlan({
      semesterStartDate: startStr,
      semesterEndDate: endStr,
      workingDays: context.workingDays,
      nonTeachingEvents: context.nonTeachingEvents,
      requiredHours,
      lectureDurationMinutes: context.lectureDurationMinutes,
    })

    plan.requiredHours = requiredHours
    plan.semesterStartDate = calc.semesterStartDate
    plan.semesterEndDate = calc.semesterEndDate
    plan.availableTeachingDays = calc.availableTeachingDays
    plan.availableTeachingWeeks = calc.availableTeachingWeeks
    plan.lectureDurationMinutes = calc.lectureDurationMinutes
    plan.minimumLectures = req.body.minimumLectures !== undefined
      ? Math.max(1, Number(req.body.minimumLectures))
      : calc.minimumLectures
    plan.weeklyTarget = req.body.weeklyTarget !== undefined
      ? Math.max(1, Number(req.body.weeklyTarget))
      : calc.weeklyTarget
    plan.monthlyTargets = calc.monthlyTargets

    await plan.save()

    if (req.body.syncWeeklyPeriods) {
      await Subject.findByIdAndUpdate(plan.subject, {
        $set: { weeklyPeriods: Math.min(12, Math.max(1, plan.weeklyTarget)) },
      })
    }

    return res.json({ message: 'Lecture plan updated.', plan })
  } catch (error) {
    return res.status(400).json({ message: error.message })
  }
}

async function logCompletedLecture(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.planId)) {
      return res.status(400).json({ message: 'Lecture plan ID is invalid.' })
    }

    const plan = await SubjectLecturePlan.findById(req.params.planId)
    if (!plan) {
      return res.status(404).json({ message: 'Lecture plan not found.' })
    }

    const subject = await Subject.findById(plan.subject).select('teacher name')
    if (!subject) {
      return res.status(404).json({ message: 'Subject not found.' })
    }

    if (
      req.user.role === 'teacher' &&
      getId(subject.teacher) !== getId(req.user._id)
    ) {
      return res.status(403).json({
        message: 'You can only mark completed lectures for subjects assigned to you.',
      })
    }

    const count = Number(req.body.lecturesCount || 1)
    const logEntry = {
      date: req.body.date ? new Date(`${String(req.body.date).slice(0, 10)}T12:00:00.000Z`) : new Date(),
      lecturesCount: count,
      unitTitle: String(req.body.unitTitle || '').trim(),
      topicCovered: String(req.body.topicCovered).trim(),
      markedBy: req.user._id,
    }

    plan.completionLogs.unshift(logEntry)
    plan.completedLectures = Number(plan.completedLectures || 0) + count
    await plan.save()

    return res.status(201).json({
      message: `Recorded ${count} completed lecture(s) for ${subject.name}.`,
      plan,
    })
  } catch (error) {
    return next(error)
  }
}

async function notifyBehindScheduleTeachers(req, res, next) {
  try {
    const filter = {}
    if (req.body.department) filter.department = req.body.department
    if (req.body.classId) filter.class = req.body.classId

    const [plans, ttConfig, allHolidays] = await Promise.all([
      SubjectLecturePlan.find(filter)
        .populate('class', 'name semester section')
        .populate('subject', 'name code teacher'),
      TimetableConfiguration.findOne({ key: 'university' }),
      Event.find({ type: { $in: ['holiday', 'exam'] } }).select('date endDate visibility department class'),
    ])

    const workingDays = ttConfig?.workingDays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
    const byTeacher = new Map()

    for (const plan of plans) {
      if (!plan.subject?.teacher) continue
      const classIdStr = getId(plan.class)
      const deptIdStr = getId(plan.department)
      const relevantHolidays = allHolidays.filter(
        (ev) =>
          ev.visibility === 'university' ||
          (ev.visibility === 'department' && getId(ev.department) === deptIdStr) ||
          (ev.visibility === 'class' && getId(ev.class) === classIdStr),
      )

      let expected = 0
      try {
        expected = calculateSemesterLecturePlan({
          semesterStartDate: plan.semesterStartDate,
          semesterEndDate: plan.semesterEndDate,
          workingDays,
          nonTeachingEvents: relevantHolidays,
          requiredHours: plan.requiredHours,
          lectureDurationMinutes: plan.lectureDurationMinutes,
        }).expectedCompletedByToday
      } catch {
        expected = 0
      }

      const completed = Number(plan.completedLectures || 0)
      if (completed < expected) {
        const tId = getId(plan.subject.teacher)
        if (!byTeacher.has(tId)) byTeacher.set(tId, [])
        byTeacher.get(tId).push({
          subjectName: plan.subject.name,
          className: plan.class ? `${plan.class.name} Sem ${plan.class.semester}${plan.class.section ? `-${plan.class.section}` : ''}` : 'Class',
          shortfall: expected - completed,
        })
      }
    }

    let notifiedCount = 0
    for (const [teacherId, items] of byTeacher.entries()) {
      const summaryText = items
        .slice(0, 3)
        .map((item) => `${item.subjectName} (${item.className}: ${item.shortfall} behind)`)
        .join('; ')
      await createNotificationsForUsers({
        recipientIds: [teacherId],
        title: `Syllabus pace alert (${items.length} subject${items.length > 1 ? 's' : ''})`,
        message: `Lectures are behind semester target pace for ${summaryText}. Update completed logs or schedule extra classes.`,
        category: 'syllabus',
        linkPath: '/dashboard/teacher/syllabus',
        metadata: { subjectsCount: items.length },
      })
      notifiedCount += 1
    }

    return res.json({
      message: notifiedCount > 0
        ? `Sent behind-schedule reminders to ${notifiedCount} teacher(s).`
        : 'All teachers are currently on track with syllabus targets.',
      notifiedTeachersCount: notifiedCount,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  approveSyllabusPlan,
  calculateLectureRequirements,
  extractSyllabus,
  getSyllabusProgress,
  listSyllabi,
  logCompletedLecture,
  notifyBehindScheduleTeachers,
  updateLecturePlan,
}
