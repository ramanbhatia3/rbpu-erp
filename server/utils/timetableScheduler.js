const {
  LAB_ROOM_TYPES,
  doesRoomMatchSubjectType,
  getRoomAffinityScore,
  inferRoomTypeForSubject,
  isSubjectLabOrWorkshop,
} = require('./roomTypes')

const DEFAULT_WORKING_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']

function getId(value) {
  if (!value) return ''
  return String(value._id || value)
}

function getCourseStem(subject) {
  return String(subject?.name || '')
    .toLowerCase()
    .replace(/\b(lab|laboratory|practical|workshop|theory)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function timeToMinutes(value) {
  if (!value || typeof value !== 'string') return 0
  const [hours, minutes] = value.split(':').map(Number)
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return 0
  return hours * 60 + minutes
}

function minutesToTime(value) {
  const totalMinutes = Math.max(0, value)
  const hours = Math.floor(totalMinutes / 60) % 24
  const minutes = totalMinutes % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function normalizeWorkingDays(days) {
  if (!Array.isArray(days) || days.length === 0) {
    return [...DEFAULT_WORKING_DAYS]
  }
  return days.filter(Boolean)
}

// Collect sorted non-teaching intervals (short breaks and lunch) inside operating hours.
function getBreakIntervals(configuration) {
  const intervals = []

  if (Array.isArray(configuration.breaks)) {
    for (const item of configuration.breaks) {
      if (!item?.startTime || !item?.endTime) continue
      const startMinutes = timeToMinutes(item.startTime)
      const endMinutes = timeToMinutes(item.endTime)
      if (endMinutes > startMinutes) {
        intervals.push({
          kind: 'break',
          name: item.name?.trim() || 'Break',
          startTime: minutesToTime(startMinutes),
          endTime: minutesToTime(endMinutes),
          startMinutes,
          endMinutes,
        })
      }
    }
  }

  if (configuration.lunch?.startTime && configuration.lunch?.endTime) {
    const startMinutes = timeToMinutes(configuration.lunch.startTime)
    const endMinutes = timeToMinutes(configuration.lunch.endTime)
    if (endMinutes > startMinutes) {
      intervals.push({
        kind: 'lunch',
        name: 'Lunch Break',
        startTime: minutesToTime(startMinutes),
        endTime: minutesToTime(endMinutes),
        startMinutes,
        endMinutes,
      })
    }
  }

  intervals.sort((a, b) => a.startMinutes - b.startMinutes)
  return intervals
}

// Build one day's dynamically calculated lecture periods, skipping any break intervals.
function buildDailyPeriodTemplates(configuration) {
  const lectureDuration = Math.max(15, Number(configuration.lectureDuration || 50))
  const startMinutes = timeToMinutes(configuration.startTime || '09:00')
  const endMinutes = timeToMinutes(configuration.endTime || '16:30')
  const numberOfPeriods = Math.max(1, Number(configuration.numberOfPeriods || 8))
  const slotGap = Math.max(0, Number(configuration.slotGapMinutes ?? 0))
  const breaks = getBreakIntervals(configuration)

  const periods = []
  let nominalCursor = startMinutes

  for (let period = 1; period <= numberOfPeriods; period += 1) {
    // Advance past any break/lunch that overlaps the proposed lecture window.
    let shifted = true
    let displayStart = nominalCursor === startMinutes ? nominalCursor : nominalCursor + slotGap
    let slotEnd = nominalCursor + lectureDuration

    while (shifted) {
      shifted = false
      displayStart = nominalCursor === startMinutes ? nominalCursor : nominalCursor + slotGap
      slotEnd = nominalCursor + lectureDuration
      for (const interval of breaks) {
        const overlaps = displayStart < interval.endMinutes && slotEnd > interval.startMinutes
        if (overlaps) {
          nominalCursor = Math.max(nominalCursor, interval.endMinutes)
          shifted = true
        }
      }
    }

    if (slotEnd > endMinutes) {
      break
    }

    periods.push({
      period,
      startTime: minutesToTime(displayStart),
      endTime: minutesToTime(slotEnd),
      startMinutes: displayStart,
      endMinutes: slotEnd,
    })
    nominalCursor = slotEnd
  }

  return periods
}

function areSlotsContiguous(slots, breakIntervals = [], allowedGap = 0) {
  for (let k = 0; k < slots.length - 1; k += 1) {
    const prev = slots[k]
    const next = slots[k + 1]
    const diff = next.startMinutes - prev.endMinutes
    if (diff < 0 || diff > allowedGap) return false
    const hasBreakBetween = breakIntervals.some(
      (interval) => interval.startMinutes < next.startMinutes && interval.endMinutes > prev.endMinutes,
    )
    if (hasBreakBetween) return false
  }
  return true
}

// Return periods plus break/lunch items in chronological order for a single day.
function buildDayTimeline(configuration) {
  const startMinutes = timeToMinutes(configuration.startTime || '09:00')
  const endMinutes = timeToMinutes(configuration.endTime || '16:30')
  const periods = buildDailyPeriodTemplates(configuration).map((item) => ({
    kind: 'period',
    ...item,
  }))
  const breaks = getBreakIntervals(configuration).filter(
    (item) => item.startMinutes >= startMinutes && item.endMinutes <= endMinutes,
  )

  return [...periods, ...breaks].sort((a, b) => a.startMinutes - b.startMinutes)
}

// Expand daily templates across all configured working days.
function buildPeriodSlots(configuration) {
  const workingDays = normalizeWorkingDays(configuration.workingDays)
  const dailyPeriods = buildDailyPeriodTemplates(configuration)
  const slots = []

  for (const day of workingDays) {
    for (const template of dailyPeriods) {
      slots.push({
        day,
        ...template,
      })
    }
  }

  return slots
}

function isLabSubjectEntry(subject) {
  return isSubjectLabOrWorkshop(subject)
}

function isRoomAuthorizedForDepartment(room, departmentId) {
  if (!departmentId) return true
  if (getId(room.department) === String(departmentId)) return true
  if (Array.isArray(room.sharedDepartments)) {
    return room.sharedDepartments.some((sharedId) => getId(sharedId) === String(departmentId))
  }
  return false
}

// Return rooms eligible for a class + subject sorted with exact room type match, own department, and best-fit capacity first.
function findEligibleRooms(rooms, classRecord, subject, enrolledCount) {
  const departmentId = getId(classRecord.department)
  const requiredCapacity = Math.max(0, Number(enrolledCount || 0))

  const eligible = rooms.filter((room) => {
    if (!room.isAvailable) return false
    if (!isRoomAuthorizedForDepartment(room, departmentId)) return false
    if (!doesRoomMatchSubjectType(room, subject)) return false
    if (requiredCapacity > 0 && Number(room.capacity || 0) < requiredCapacity) return false
    return true
  })

  eligible.sort((a, b) => {
    const affinityDiff = getRoomAffinityScore(a, subject) - getRoomAffinityScore(b, subject)
    if (affinityDiff !== 0) return affinityDiff
    const aOwn = getId(a.department) === departmentId ? 0 : 1
    const bOwn = getId(b.department) === departmentId ? 0 : 1
    if (aOwn !== bOwn) return aOwn - bOwn
    return Number(a.capacity || 0) - Number(b.capacity || 0)
  })

  return eligible
}

function isTeacherAvailableAtSlot(teacher, day, period) {
  const availability = teacher?.availability
  if (!Array.isArray(availability) || availability.length === 0) return true

  const slotKey = `${day}:${period}`
  const blocked = availability.filter((item) => item.startsWith('unavailable:'))
  if (blocked.length > 0) {
    if (blocked.includes(`unavailable:${day}`) || blocked.includes(`unavailable:${slotKey}`)) {
      return false
    }
  }

  const allowed = availability.filter((item) => !item.startsWith('unavailable:') && !item.startsWith('prefer:'))
  if (allowed.length === 0) return true
  return allowed.includes(day) || allowed.includes(slotKey)
}

function isTeacherPreferredAtSlot(teacher, day, period) {
  const slotKey = `${day}:${period}`
  if (Array.isArray(teacher?.preferredSlots) && teacher.preferredSlots.length > 0) {
    if (teacher.preferredSlots.includes(day) || teacher.preferredSlots.includes(slotKey)) {
      return true
    }
  }
  if (Array.isArray(teacher?.availability) && teacher.availability.length > 0) {
    return (
      teacher.availability.includes(`prefer:${day}`) ||
      teacher.availability.includes(`prefer:${slotKey}`)
    )
  }
  return false
}

// Return longest streak of consecutive period numbers taught on one day.
function getMaxConsecutiveRun(periodsSet) {
  if (!periodsSet || periodsSet.size === 0) return 0
  const sorted = [...periodsSet].map(Number).filter(Number.isFinite).sort((a, b) => a - b)
  let best = 1
  let current = 1
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] === sorted[i - 1] + 1) {
      current += 1
      if (current > best) best = current
    } else if (sorted[i] !== sorted[i - 1]) {
      current = 1
    }
  }
  return best
}

function buildScheduleTasksForClass(classRecord, classSubjects) {
  const tasks = []

  for (const subject of classSubjects) {
    const weeklyPeriods = Math.max(1, Number(subject.weeklyPeriods || 1))
    const wantsConsecutive = Boolean(
      subject.requiresConsecutivePeriods ||
      (isLabSubjectEntry(subject) && Number(subject.consecutivePeriodCount || 1) > 1),
    )
    const blockSize = wantsConsecutive
      ? Math.max(2, Math.min(weeklyPeriods, Number(subject.consecutivePeriodCount || 2)))
      : 1

    let remaining = weeklyPeriods
    while (remaining >= blockSize && blockSize > 1) {
      tasks.push({
        classRecord,
        subject,
        blockSize,
        isLabBlock: true,
      })
      remaining -= blockSize
    }

    while (remaining > 0) {
      tasks.push({
        classRecord,
        subject,
        blockSize: 1,
        isLabBlock: isLabSubjectEntry(subject),
      })
      remaining -= 1
    }
  }

  return tasks
}

// Validate prerequisites before invoking CSP backtracking so errors are clear and actionable.
function validatePrerequisites({
  classes,
  subjectsByClass,
  rooms,
  enrolledCountsByClass,
  teachersById,
  configuration,
}) {
  const dailyTemplates = buildDailyPeriodTemplates(configuration)
  const breakIntervals = getBreakIntervals(configuration)
  const slotGap = Math.max(0, Number(configuration.slotGapMinutes ?? 0))
  const workingDays = normalizeWorkingDays(configuration.workingDays)
  const maxClassPerDayConfig = Number(configuration.maxDailyPeriodsPerClass ?? 12)
  const minClassPerDayConfig = Number(configuration.minDailyPeriodsPerClass ?? 0)
  const effectiveDailyMax = Math.min(dailyTemplates.length, Math.max(1, maxClassPerDayConfig))
  const effectiveDailyMin = Math.max(0, Math.min(effectiveDailyMax, minClassPerDayConfig))
  const weeklySlotCapacity = Math.min(
    dailyTemplates.length * workingDays.length,
    effectiveDailyMax * workingDays.length,
  )
  const errors = []
  const notices = []
  const suggestions = []

  if (dailyTemplates.length === 0) {
    errors.push('Current timetable settings leave zero valid periods inside college operating hours.')
    suggestions.push('Adjust start/end time, lecture duration, or break intervals in Admin Settings.')
    return { errors, notices, suggestions }
  }

  const teacherWeeklyDemand = new Map()

  for (const classRecord of classes) {
    const classId = getId(classRecord)
    const classLabel = `${classRecord.name} Sem ${classRecord.semester}${classRecord.section ? ` Sec ${classRecord.section}` : ''}`
    const departmentId = getId(classRecord.department)
    const departmentRooms = rooms.filter(
      (room) => room.isAvailable && isRoomAuthorizedForDepartment(room, departmentId),
    )

    if (departmentRooms.length === 0) {
      errors.push(`No active rooms are configured or shared for ${classLabel}'s department.`)
      suggestions.push('Add at least one available room in Department Management before generating timetables.')
      continue
    }

    const classSubjects = subjectsByClass.get(classId) || []
    if (classSubjects.length === 0) {
      errors.push(`${classLabel} has no subjects assigned.`)
      suggestions.push(`Assign subjects to ${classLabel} in Subjects Management.`)
      continue
    }

    const enrolledCount = enrolledCountsByClass.get(classId) || 0
    let totalRequiredPeriods = 0

    for (const subject of classSubjects) {
      const weeklyPeriods = Math.max(1, Number(subject.weeklyPeriods || 1))
      totalRequiredPeriods += weeklyPeriods

      const teacherId = getId(subject.teacher)
      if (!teacherId) {
        errors.push(`${classLabel} · ${subject.name} does not have an assigned teacher.`)
        suggestions.push(`Assign a teacher to ${subject.name}.`)
      } else {
        teacherWeeklyDemand.set(teacherId, (teacherWeeklyDemand.get(teacherId) || 0) + weeklyPeriods)
      }

      const eligibleRooms = findEligibleRooms(rooms, classRecord, subject, enrolledCount)
      if (eligibleRooms.length === 0) {
        const neededType = inferRoomTypeForSubject(subject)
        errors.push(
          `${classLabel} · ${subject.name} needs an active ${neededType}${enrolledCount ? ` with capacity >= ${enrolledCount}` : ''}, but none are available.`,
        )
        suggestions.push(`Add or enable a ${neededType} in Department Management with sufficient capacity or authorize shared-room access.`)
      }

      const wantsConsecutive = Boolean(
        subject.requiresConsecutivePeriods ||
        (isLabSubjectEntry(subject) && Number(subject.consecutivePeriodCount || 1) > 1),
      )
      if (wantsConsecutive) {
        const blockSize = Math.max(2, Number(subject.consecutivePeriodCount || 2))
        let hasContiguousWindow = false
        for (let i = 0; i <= dailyTemplates.length - blockSize; i += 1) {
          if (areSlotsContiguous(dailyTemplates.slice(i, i + blockSize), breakIntervals, slotGap)) {
            hasContiguousWindow = true
            break
          }
        }
        if (!hasContiguousWindow) {
          errors.push(
            `${classLabel} · ${subject.name} requires ${blockSize} consecutive periods without break interruption, which does not fit the current period/break configuration.`,
          )
          suggestions.push('Adjust break timing, lecture duration, or consecutive period count.')
        }

        const assignedTeacher = teachersById.get(teacherId)
        const teacherMaxConsec = Number(assignedTeacher?.maxConsecutivePeriods || 4)
        if (assignedTeacher && blockSize > teacherMaxConsec) {
          errors.push(
            `${classLabel} · ${subject.name} needs ${blockSize} consecutive periods, exceeding ${assignedTeacher.name}'s max consecutive limit (${teacherMaxConsec}).`,
          )
          suggestions.push(`Increase ${assignedTeacher.name}'s consecutive period limit or reduce lab block size.`)
        }
      }
    }

    if (totalRequiredPeriods > weeklySlotCapacity) {
      errors.push(
        `${classLabel} requires ${totalRequiredPeriods} weekly periods, but only ${weeklySlotCapacity} slots are available per week (max ${effectiveDailyMax}/day).`,
      )
      suggestions.push('Increase periods per day, add Saturday as a working day, or reduce subject weekly periods.')
    } else if (effectiveDailyMin > 0 && totalRequiredPeriods < workingDays.length * effectiveDailyMin) {
      notices.push(
        `${classLabel} has ${totalRequiredPeriods} weekly lectures, fewer than the ${workingDays.length * effectiveDailyMin} lectures needed for at least ${effectiveDailyMin} lectures on every working day.`,
      )
    }
  }

  for (const [teacherId, requiredPeriods] of teacherWeeklyDemand.entries()) {
    const teacher = teachersById.get(teacherId)
    const maxWeek = Number(teacher?.maxLecturesPerWeek || 20)
    if (requiredPeriods > maxWeek) {
      errors.push(
        `${teacher?.name || 'A teacher'} is assigned ${requiredPeriods} weekly periods across selected classes, exceeding their ${maxWeek}-period weekly limit.`,
      )
      suggestions.push('Reassign one or more subjects to another teacher or adjust weekly workload limits.')
    }
  }

  return { errors, notices, suggestions }
}

/**
 * Constraint-Satisfaction (CSP) timetable generator using MRV variable ordering,
 * backtracking, hard conflict checking across shared teachers/rooms, and even weekly distribution.
 */
function generateSchedulesForClasses({
  classes,
  subjectsByClass,
  rooms,
  existingTimetableEntries,
  enrolledCountsByClass,
  teachersById,
  configuration,
  academicSession,
}) {
  const prerequisiteCheck = validatePrerequisites({
    classes,
    subjectsByClass,
    rooms,
    enrolledCountsByClass,
    teachersById,
    configuration,
  })

  if (prerequisiteCheck.errors.length > 0) {
    return {
      success: false,
      errors: prerequisiteCheck.errors,
      suggestions: [...new Set(prerequisiteCheck.suggestions)],
      entries: [],
    }
  }

  const workingDays = normalizeWorkingDays(configuration.workingDays)
  const dailyTemplates = buildDailyPeriodTemplates(configuration)
  const breakIntervals = getBreakIntervals(configuration)
  const firstBreakStart = breakIntervals[0]?.startMinutes ?? timeToMinutes('12:21')
  const slotGap = Math.max(0, Number(configuration.slotGapMinutes ?? 0))
  const configMaxPerDay = Number(configuration.maxDailyPeriodsPerTeacher || 6)
  const maxClassPerDayConfig = Number(configuration.maxDailyPeriodsPerClass ?? 12)
  const minClassPerDayConfig = Number(configuration.minDailyPeriodsPerClass ?? 0)
  const effectiveDailyMax = Math.min(dailyTemplates.length, Math.max(1, maxClassPerDayConfig))
  const effectiveDailyMin = Math.max(0, Math.min(effectiveDailyMax, minClassPerDayConfig))

  // Track busy slots for classes, teachers, and rooms across pre-existing + new entries.
  const classBusy = new Set()
  const teacherBusy = new Set()
  const roomBusy = new Set()
  const teacherDayCount = new Map()
  const teacherWeekCount = new Map()
  const teacherPeriodsByDay = new Map()
  const subjectDayCount = new Map()
  const courseDayCount = new Map()
  const classDayCount = new Map()
  const classDayAfternoonCount = new Map()

  for (const entry of existingTimetableEntries) {
    const cId = getId(entry.classId)
    const tId = getId(entry.teacherId)
    const rId = getId(entry.roomId)
    const day = entry.day
    const period = Number(entry.period)

    if (cId) classBusy.add(`${cId}:${day}:${period}`)
    if (tId) {
      teacherBusy.add(`${tId}:${day}:${period}`)
      teacherDayCount.set(`${tId}:${day}`, (teacherDayCount.get(`${tId}:${day}`) || 0) + 1)
      teacherWeekCount.set(tId, (teacherWeekCount.get(tId) || 0) + 1)
      const pKey = `${tId}:${day}`
      if (!teacherPeriodsByDay.has(pKey)) teacherPeriodsByDay.set(pKey, new Set())
      teacherPeriodsByDay.get(pKey).add(period)
    }
    if (rId && entry.entryType !== 'library') {
      roomBusy.add(`${rId}:${day}:${period}`)
    }
  }

  const allTasks = []
  const classTotalPeriods = new Map()
  const classRemainingPeriods = new Map()
  for (const classRecord of classes) {
    const classId = getId(classRecord)
    const classSubjects = subjectsByClass.get(classId) || []
    const classTasks = buildScheduleTasksForClass(classRecord, classSubjects)
    const totalPeriods = classTasks.reduce((sum, task) => sum + task.blockSize, 0)
    classTotalPeriods.set(classId, totalPeriods)
    classRemainingPeriods.set(classId, totalPeriods)
    allTasks.push(...classTasks)
  }

  // Compute valid candidate placements for a task given current state.
  function getCandidates(task) {
    const classId = getId(task.classRecord)
    const subject = task.subject
    const subjectId = getId(subject)
    const teacherId = getId(subject.teacher)
    const teacher = teachersById.get(teacherId)
    const enrolledCount = enrolledCountsByClass.get(classId) || 0
    const eligibleRooms = findEligibleRooms(rooms, task.classRecord, subject, enrolledCount)
    const classTotalWeekly = classTotalPeriods.get(classId) || 0
    const remainingForClass = classRemainingPeriods.get(classId) || 0
    const enforceClassMin = effectiveDailyMin > 0 && classTotalWeekly >= workingDays.length * effectiveDailyMin
    let currentDeficitSum = 0
    if (enforceClassMin) {
      for (const dayName of workingDays) {
        const countOnDay = classDayCount.get(`${classId}:${dayName}`) || 0
        currentDeficitSum += Math.max(0, effectiveDailyMin - countOnDay)
      }
    }

    const teacherDayLimit = Math.min(Number(teacher?.maxLecturesPerDay || 6), configMaxPerDay)
    const teacherWeekLimit = Number(teacher?.maxLecturesPerWeek || 20)
    const teacherMaxConsecutive = Number(teacher?.maxConsecutivePeriods || 4)
    const currentWeekLoad = teacherWeekCount.get(teacherId) || 0
    if (currentWeekLoad + task.blockSize > teacherWeekLimit) {
      return []
    }

    const candidates = []

    for (const day of workingDays) {
      const currentTeacherDayLoad = teacherDayCount.get(`${teacherId}:${day}`) || 0
      if (currentTeacherDayLoad + task.blockSize > teacherDayLimit) continue

      const classTodayLoad = classDayCount.get(`${classId}:${day}`) || 0
      if (classTodayLoad + task.blockSize > effectiveDailyMax) continue

      // Prevent peak max lectures from occurring on every working day unless weekly demand fills all days.
      if (
        workingDays.length > 1 &&
        classTotalWeekly < workingDays.length * effectiveDailyMax &&
        classTodayLoad + task.blockSize >= effectiveDailyMax
      ) {
        const otherDaysAtPeak = workingDays.filter(
          (otherDay) => otherDay !== day && (classDayCount.get(`${classId}:${otherDay}`) || 0) >= effectiveDailyMax,
        ).length
        if (otherDaysAtPeak + 1 >= workingDays.length) continue
      }

      if (enforceClassMin) {
        const dayDeficitBefore = Math.max(0, effectiveDailyMin - classTodayLoad)
        const dayDeficitAfter = Math.max(0, effectiveDailyMin - (classTodayLoad + task.blockSize))
        const newDeficitSum = currentDeficitSum - (dayDeficitBefore - dayDeficitAfter)
        if (newDeficitSum > remainingForClass - task.blockSize) {
          continue
        }
      }

      const existingPeriodsSet = teacherPeriodsByDay.get(`${teacherId}:${day}`)

      for (let startIdx = 0; startIdx <= dailyTemplates.length - task.blockSize; startIdx += 1) {
        // Ensure all periods in a multi-period block are uninterrupted by breaks/lunch.
        const slots = dailyTemplates.slice(startIdx, startIdx + task.blockSize)
        if (!areSlotsContiguous(slots, breakIntervals, slotGap)) continue
        let slotValid = true
        for (const slot of slots) {
          if (classBusy.has(`${classId}:${day}:${slot.period}`)) {
            slotValid = false
            break
          }
          if (teacherBusy.has(`${teacherId}:${day}:${slot.period}`)) {
            slotValid = false
            break
          }
          if (!isTeacherAvailableAtSlot(teacher, day, slot.period)) {
            slotValid = false
            break
          }
        }
        if (!slotValid) continue

        // Enforce consecutive-period limit for the teacher on this day.
        const combinedPeriods = new Set(existingPeriodsSet || [])
        for (const slot of slots) combinedPeriods.add(slot.period)
        if (getMaxConsecutiveRun(combinedPeriods) > teacherMaxConsecutive) {
          continue
        }

        // Pick the best eligible room free for every period of the block.
        let chosenRoom = null
        for (const room of eligibleRooms) {
          const roomId = getId(room)
          let roomFree = true
          for (const slot of slots) {
            if (roomBusy.has(`${roomId}:${day}:${slot.period}`)) {
              roomFree = false
              break
            }
          }
          if (roomFree) {
            chosenRoom = room
            break
          }
        }
        if (!chosenRoom) continue

        // Score candidate for soft optimization (lower score = better placement).
        const sameSubjectToday = subjectDayCount.get(`${classId}:${subjectId}:${day}`) || 0
        const courseStem = getCourseStem(subject)
        const sameCourseToday = courseStem
          ? (courseDayCount.get(`${classId}:${courseStem}:${day}`) || 0)
          : 0
        const isOwnDeptRoom = getId(chosenRoom.department) === getId(task.classRecord.department) ? 0 : 1
        const underMinBonus = enforceClassMin && classTodayLoad < effectiveDailyMin ? -100 : 0
        const nearPeakPenalty =
          workingDays.length > 1 && classTodayLoad + task.blockSize >= effectiveDailyMax
            ? 40
            : 0

        const isMorningBlock = slots.every((slot) => slot.endMinutes <= firstBreakStart)
        const isAfternoonBlock = slots.every((slot) => slot.startMinutes >= firstBreakStart)
        const afternoonLoad = classDayAfternoonCount.get(`${classId}:${day}`) || 0

        // Schedule Theory lectures in morning slots first and Labs in afternoon sessions after Break.
        let timeRoleScore = 0
        if (task.isLabBlock) {
          timeRoleScore = isAfternoonBlock ? -80 : 60
        } else if (isMorningBlock) {
          timeRoleScore = -60
        } else {
          timeRoleScore = afternoonLoad > 0 ? -15 : 8
        }

        // Penalize intermediate gaps before the proposed slot so days pack contiguously from Lecture 1.
        const emptyBeforeCount = dailyTemplates
          .slice(0, startIdx)
          .filter((slot) => !classBusy.has(`${classId}:${day}:${slot.period}`))
          .length

        // Reward teacher's preferred slots so preferences shape the schedule when possible.
        let preferredBonus = 0
        for (const slot of slots) {
          if (isTeacherPreferredAtSlot(teacher, day, slot.period)) {
            preferredBonus += 15
          }
        }

        // Check if previous or next period has the exact same theory subject to avoid consecutive repeats.
        let adjacentPenalty = 0
        if (!task.isLabBlock) {
          const prevSlot = dailyTemplates[startIdx - 1]
          const nextSlot = dailyTemplates[startIdx + 1]
          if (prevSlot && subjectDayCount.get(`${classId}:${subjectId}:${day}:${prevSlot.period}`)) {
            adjacentPenalty += 30
          }
          if (nextSlot && subjectDayCount.get(`${classId}:${subjectId}:${day}:${nextSlot.period}`)) {
            adjacentPenalty += 30
          }
        }

        const score =
          sameSubjectToday * 500 +
          sameCourseToday * 65 +
          adjacentPenalty +
          nearPeakPenalty +
          underMinBonus +
          timeRoleScore +
          emptyBeforeCount * 25 +
          classTodayLoad * 2 +
          currentTeacherDayLoad * 3 +
          isOwnDeptRoom * 2 +
          slots[0].period * 5 -
          preferredBonus

        candidates.push({
          day,
          slots,
          room: chosenRoom,
          score,
        })
      }
    }

    candidates.sort((a, b) => a.score - b.score)
    return candidates
  }

  // Initial MRV task ordering: multi-period labs and tightest subjects first.
  const remainingTasks = [...allTasks]
  const placements = []
  let backtrackCount = 0
  const MAX_BACKTRACKS = 5000
  let hardestFailureTask = null

  function pickNextTaskIndex() {
    let bestIdx = 0
    let bestCount = Infinity

    for (let i = 0; i < remainingTasks.length; i += 1) {
      const count = getCandidates(remainingTasks[i]).length
      // Prioritize larger block sizes first on tie, and zero-candidate failure immediately.
      const weighted = count === 0 ? -1 : count - (remainingTasks[i].blockSize > 1 ? 0.5 : 0)
      if (weighted < bestCount) {
        bestCount = weighted
        bestIdx = i
      }
      if (count === 0) break
    }
    return bestIdx
  }

  function applyPlacement(task, candidate, add) {
    const classId = getId(task.classRecord)
    const subjectId = getId(task.subject)
    const teacherId = getId(task.subject.teacher)
    const roomId = getId(candidate.room)
    const delta = add ? 1 : -1

    for (const slot of candidate.slots) {
      const cKey = `${classId}:${candidate.day}:${slot.period}`
      const tKey = `${teacherId}:${candidate.day}:${slot.period}`
      const rKey = `${roomId}:${candidate.day}:${slot.period}`
      const spKey = `${classId}:${subjectId}:${candidate.day}:${slot.period}`
      const dayPeriodsKey = `${teacherId}:${candidate.day}`

      if (add) {
        classBusy.add(cKey)
        teacherBusy.add(tKey)
        roomBusy.add(rKey)
        subjectDayCount.set(spKey, 1)
        if (!teacherPeriodsByDay.has(dayPeriodsKey)) teacherPeriodsByDay.set(dayPeriodsKey, new Set())
        teacherPeriodsByDay.get(dayPeriodsKey).add(slot.period)
      } else {
        classBusy.delete(cKey)
        teacherBusy.delete(tKey)
        roomBusy.delete(rKey)
        subjectDayCount.delete(spKey)
        teacherPeriodsByDay.get(dayPeriodsKey)?.delete(slot.period)
      }
    }

    teacherDayCount.set(
      `${teacherId}:${candidate.day}`,
      (teacherDayCount.get(`${teacherId}:${candidate.day}`) || 0) + delta * task.blockSize,
    )
    teacherWeekCount.set(
      teacherId,
      (teacherWeekCount.get(teacherId) || 0) + delta * task.blockSize,
    )
    subjectDayCount.set(
      `${classId}:${subjectId}:${candidate.day}`,
      (subjectDayCount.get(`${classId}:${subjectId}:${candidate.day}`) || 0) + delta,
    )
    const courseStem = getCourseStem(task.subject)
    if (courseStem) {
      courseDayCount.set(
        `${classId}:${courseStem}:${candidate.day}`,
        (courseDayCount.get(`${classId}:${courseStem}:${candidate.day}`) || 0) + delta,
      )
    }
    const afternoonCount = candidate.slots.filter((slot) => slot.startMinutes >= firstBreakStart).length
    if (afternoonCount > 0) {
      classDayAfternoonCount.set(
        `${classId}:${candidate.day}`,
        (classDayAfternoonCount.get(`${classId}:${candidate.day}`) || 0) + delta * afternoonCount,
      )
    }
    classDayCount.set(
      `${classId}:${candidate.day}`,
      (classDayCount.get(`${classId}:${candidate.day}`) || 0) + delta * task.blockSize,
    )
    classRemainingPeriods.set(
      classId,
      (classRemainingPeriods.get(classId) || 0) - delta * task.blockSize,
    )
  }

  function solve() {
    if (remainingTasks.length === 0) return true
    if (backtrackCount >= MAX_BACKTRACKS) return false

    const nextIdx = pickNextTaskIndex()
    const [task] = remainingTasks.splice(nextIdx, 1)
    const candidates = getCandidates(task)

    if (candidates.length === 0) {
      hardestFailureTask = hardestFailureTask || task
      remainingTasks.splice(nextIdx, 0, task)
      return false
    }

    for (const candidate of candidates) {
      applyPlacement(task, candidate, true)
      placements.push({ task, candidate })

      if (solve()) {
        return true
      }

      placements.pop()
      applyPlacement(task, candidate, false)
      backtrackCount += 1
      if (backtrackCount >= MAX_BACKTRACKS) break
    }

    remainingTasks.splice(nextIdx, 0, task)
    return false
  }

  const solved = solve()

  if (!solved) {
    const failedClass = hardestFailureTask?.classRecord
    const failedSubject = hardestFailureTask?.subject
    const label = failedClass
      ? `${failedClass.name} Sem ${failedClass.semester}${failedClass.section ? ` Sec ${failedClass.section}` : ''} · ${failedSubject?.name || ''}`
      : 'Selected classes'

    return {
      success: false,
      errors: [
        `Could not find a conflict-free timetable for ${label} under current teacher, room, and period constraints.`,
      ],
      suggestions: [
        'Add another classroom/laboratory or enable room sharing in Department Management.',
        'Check whether the assigned teacher is overbooked across sections or has restrictive daily limits.',
        'Add periods per day or include Saturday in Admin Timetable Settings.',
      ],
      entries: [],
    }
  }

  const entries = []
  for (const { task, candidate } of placements) {
    const blockId = task.blockSize > 1
      ? `${getId(task.classRecord)}-${getId(task.subject)}-${candidate.day}-${candidate.slots[0].period}`
      : ''

    for (const slot of candidate.slots) {
      entries.push({
        entryType: task.isLabBlock ? 'lab' : 'lecture',
        label: '',
        classId: task.classRecord._id,
        subjectId: task.subject._id,
        teacherId: task.subject.teacher?._id || task.subject.teacher,
        roomId: candidate.room._id,
        academicSession,
        day: candidate.day,
        period: slot.period,
        startTime: slot.startTime,
        endTime: slot.endTime,
        status: 'draft',
        requiresRevalidation: false,
        isLabBlock: task.isLabBlock,
        blockId,
      })
    }
  }

  // Fill internal mid-day gaps (between Lecture 1 and each day's last scheduled lecture) with LIBRARY
  // so no dead Free periods remain in the middle of the day while light days keep open afternoons.
  if (configuration.autoFillLibraryGaps) {
    for (const classRecord of classes) {
      const classId = getId(classRecord)
      const deptId = getId(classRecord.department)
      const libraryRooms = rooms.filter((room) => room.isAvailable && room.type === 'Library')
      const libraryRoom =
        libraryRooms.find((room) => getId(room.department) === deptId) ||
        libraryRooms.find((room) => isRoomAuthorizedForDepartment(room, deptId)) ||
        libraryRooms[0] ||
        null

      for (const day of workingDays) {
        const dayEntries = entries.filter(
          (item) => getId(item.classId) === classId && item.day === day,
        )
        if (dayEntries.length === 0) continue

        const occupiedPeriods = new Set(dayEntries.map((item) => Number(item.period)))
        const lastPeriod = Math.max(...occupiedPeriods)

        for (const slot of dailyTemplates) {
          if (slot.period >= lastPeriod) break
          if (occupiedPeriods.has(slot.period)) continue
          if (classBusy.has(`${classId}:${day}:${slot.period}`)) continue

          entries.push({
            entryType: 'library',
            label: 'LIBRARY',
            classId: classRecord._id,
            subjectId: null,
            teacherId: null,
            roomId: libraryRoom?._id || null,
            academicSession,
            day,
            period: slot.period,
            startTime: slot.startTime,
            endTime: slot.endTime,
            status: 'draft',
            requiresRevalidation: false,
            isLabBlock: false,
            blockId: '',
          })
        }
      }
    }
  }

  return {
    success: true,
    errors: [],
    notices: prerequisiteCheck.notices || [],
    suggestions: [],
    entries,
  }
}

// Validate manual updates or full class schedule before publishing or restoring.
function validateManualSlotChange({
  entry,
  targetDay,
  targetPeriod,
  targetTeacherId,
  targetTeacher = null,
  targetRoom,
  targetSubject,
  classRecord,
  enrolledCount,
  allEntries,
  configuration,
}) {
  const errors = []
  const workingDays = normalizeWorkingDays(configuration.workingDays)
  if (!workingDays.includes(targetDay)) {
    errors.push(`${targetDay} is not configured as a working day.`)
    return { valid: false, errors, slot: null }
  }

  const dailyTemplates = buildDailyPeriodTemplates(configuration)
  const slot = dailyTemplates.find((item) => item.period === Number(targetPeriod))
  if (!slot) {
    errors.push(`Period ${targetPeriod} does not fit within college operating hours and breaks.`)
    return { valid: false, errors, slot: null }
  }

  if (!targetRoom || !targetRoom.isAvailable) {
    errors.push('Selected room is unavailable or inactive.')
  } else {
    if (!isRoomAuthorizedForDepartment(targetRoom, getId(classRecord.department))) {
      errors.push(`${targetRoom.name} is not assigned or shared with this class's department.`)
    }
    if (!doesRoomMatchSubjectType(targetRoom, targetSubject)) {
      errors.push(`${targetRoom.name} (${targetRoom.type}) is incompatible with ${targetSubject.name}.`)
    }
    if (enrolledCount > 0 && Number(targetRoom.capacity || 0) < enrolledCount) {
      errors.push(`${targetRoom.name} capacity (${targetRoom.capacity}) is smaller than class enrollment (${enrolledCount}).`)
    }
  }

  const entryId = getId(entry)
  const classId = getId(classRecord)

  for (const other of allEntries) {
    if (entryId && getId(other) === entryId) continue
    if (other.day !== targetDay || Number(other.period) !== Number(targetPeriod)) continue

    if (getId(other.classId) === classId) {
      errors.push(`This class already has another lecture scheduled on ${targetDay} Period ${targetPeriod}.`)
    }
    if (other.teacherId && targetTeacherId && getId(other.teacherId) === String(targetTeacherId)) {
      errors.push(`The selected teacher is already teaching another class on ${targetDay} Period ${targetPeriod}.`)
    }
    if (
      other.entryType !== 'library' &&
      targetRoom &&
      other.roomId &&
      getId(other.roomId) === getId(targetRoom)
    ) {
      errors.push(`${targetRoom.name} is already occupied on ${targetDay} Period ${targetPeriod}.`)
    }
  }

  const maxClassPerDayConfig = Number(configuration.maxDailyPeriodsPerClass ?? 12)
  const effectiveClassDailyMax = Math.min(dailyTemplates.length, Math.max(1, maxClassPerDayConfig))
  const classDayLoad = allEntries.filter(
    (other) =>
      (!entryId || getId(other) !== entryId) &&
      getId(other.classId) === classId &&
      other.day === targetDay,
  ).length
  if (classDayLoad + 1 > effectiveClassDailyMax) {
    errors.push(
      `Assigning ${targetDay} Period ${targetPeriod} exceeds the class daily maximum of ${effectiveClassDailyMax} lectures.`,
    )
  }

  if (targetTeacher) {
    if (!isTeacherAvailableAtSlot(targetTeacher, targetDay, targetPeriod)) {
      errors.push(`${targetTeacher.name || 'Selected teacher'} is marked unavailable on ${targetDay} Period ${targetPeriod}.`)
    }

    const teacherDayPeriods = new Set(
      allEntries
        .filter(
          (other) =>
            (!entryId || getId(other) !== entryId) &&
            getId(other.teacherId) === String(targetTeacherId) &&
            other.day === targetDay,
        )
        .map((item) => Number(item.period)),
    )
    teacherDayPeriods.add(Number(targetPeriod))

    const configMaxDay = Number(configuration.maxDailyPeriodsPerTeacher || 6)
    const dailyLimit = Math.min(Number(targetTeacher.maxLecturesPerDay || 6), configMaxDay)
    if (teacherDayPeriods.size > dailyLimit) {
      errors.push(
        `Assigning ${targetDay} Period ${targetPeriod} exceeds ${targetTeacher.name || 'this teacher'}'s daily limit (${dailyLimit}).`,
      )
    }

    const maxConsecutive = Number(targetTeacher.maxConsecutivePeriods || 4)
    if (getMaxConsecutiveRun(teacherDayPeriods) > maxConsecutive) {
      errors.push(
        `Assigning ${targetDay} Period ${targetPeriod} exceeds ${targetTeacher.name || 'this teacher'}'s consecutive period limit (${maxConsecutive}).`,
      )
    }

    const weeklyCount = allEntries.filter(
      (other) =>
        (!entryId || getId(other) !== entryId) &&
        getId(other.teacherId) === String(targetTeacherId),
    ).length + 1
    const weeklyLimit = Number(targetTeacher.maxLecturesPerWeek || 20)
    if (weeklyCount > weeklyLimit) {
      errors.push(
        `Assigning ${targetDay} Period ${targetPeriod} exceeds ${targetTeacher.name || 'this teacher'}'s weekly limit (${weeklyLimit}).`,
      )
    }
  }

  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)],
    slot,
  }
}

// Validate a complete set of entries (existing schedule, publish audit, revalidate, or version restore).
function validateScheduleEntries({
  entries,
  classRecord,
  enrolledCount,
  otherClassEntries,
  roomsById,
  subjectsById,
  teachersById = null,
  configuration,
}) {
  const indexedEntries = (entries || []).map((item, idx) => {
    const plain = typeof item.toObject === 'function' ? item.toObject() : { ...item }
    return {
      ...plain,
      classId: plain.classId || classRecord._id,
      _id: getId(plain) || `schedule-entry-${idx}`,
    }
  })

  const simulatedAllEntries = [...(otherClassEntries || []), ...indexedEntries]
  const errors = []
  const brokenEntries = []

  const dailyTemplates = buildDailyPeriodTemplates(configuration)
  const workingDays = normalizeWorkingDays(configuration.workingDays)

  for (const entry of indexedEntries) {
    if (entry.entryType === 'library') {
      if (!workingDays.includes(entry.day)) {
        const msg = `${entry.day} is not configured as a working day.`
        errors.push(msg)
        brokenEntries.push({ day: entry.day, period: entry.period, reason: msg })
        continue
      }
      if (!dailyTemplates.some((slot) => slot.period === Number(entry.period))) {
        const msg = `Period ${entry.period} does not fit within college operating hours and breaks.`
        errors.push(msg)
        brokenEntries.push({ day: entry.day, period: entry.period, reason: msg })
        continue
      }
      const clash = simulatedAllEntries.some(
        (other) =>
          getId(other) !== getId(entry) &&
          getId(other.classId) === getId(classRecord) &&
          other.day === entry.day &&
          Number(other.period) === Number(entry.period),
      )
      if (clash) {
        const msg = `This class already has another lecture scheduled on ${entry.day} Period ${entry.period}.`
        errors.push(msg)
        brokenEntries.push({ day: entry.day, period: entry.period, reason: msg })
      }
      continue
    }

    const subject = subjectsById.get(getId(entry.subjectId))
    const room = roomsById.get(getId(entry.roomId))
    const teacher = teachersById ? teachersById.get(getId(entry.teacherId)) : null

    if (!subject) {
      const msg = `Scheduled subject on ${entry.day} Period ${entry.period} no longer exists in this class.`
      errors.push(msg)
      brokenEntries.push({ day: entry.day, period: entry.period, reason: msg })
      continue
    }

    if (teachersById && !teacher) {
      const msg = `Assigned teacher for ${subject.name} (${entry.day} Period ${entry.period}) is no longer active.`
      errors.push(msg)
      brokenEntries.push({ day: entry.day, period: entry.period, reason: msg })
      continue
    }

    const validation = validateManualSlotChange({
      entry,
      targetDay: entry.day,
      targetPeriod: entry.period,
      targetTeacherId: entry.teacherId,
      targetTeacher: teacher,
      targetRoom: room,
      targetSubject: subject,
      classRecord,
      enrolledCount,
      allEntries: simulatedAllEntries,
      configuration,
    })

    if (!validation.valid) {
      errors.push(...validation.errors)
      brokenEntries.push({
        day: entry.day,
        period: entry.period,
        reason: validation.errors[0],
      })
    }
  }

  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)],
    brokenEntries,
  }
}

const WEEKDAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function normalizeDiffEntry(entry) {
  const isLib = entry.entryType === 'library'
  return {
    day: entry.day,
    period: Number(entry.period),
    startTime: entry.startTime || '',
    endTime: entry.endTime || '',
    entryType: entry.entryType || (entry.isLabBlock ? 'lab' : 'lecture'),
    subjectId: getId(entry.subjectId),
    subjectName: isLib ? (entry.label || 'LIBRARY') : (entry.subjectName || entry.subjectId?.name || ''),
    subjectCode: isLib ? 'LIB' : (entry.subjectCode || entry.subjectId?.code || ''),
    teacherId: getId(entry.teacherId),
    teacherName: isLib ? '' : (entry.teacherName || entry.teacherId?.name || ''),
    roomId: getId(entry.roomId),
    roomName: entry.roomName || entry.roomId?.name || (isLib ? 'Library' : ''),
    roomType: entry.roomType || entry.roomId?.type || '',
    isLabBlock: Boolean(entry.isLabBlock),
  }
}

// Compare two timetable snapshots slot-by-slot to highlight added, removed, and changed slots.
function diffTimetableVersions(fromEntries = [], toEntries = []) {
  const fromMap = new Map()
  const toMap = new Map()

  for (const item of fromEntries) {
    const norm = normalizeDiffEntry(item)
    fromMap.set(`${norm.day}:${norm.period}`, norm)
  }
  for (const item of toEntries) {
    const norm = normalizeDiffEntry(item)
    toMap.set(`${norm.day}:${norm.period}`, norm)
  }

  const allKeys = [...new Set([...fromMap.keys(), ...toMap.keys()])].sort((a, b) => {
    const [dayA, periodA] = a.split(':')
    const [dayB, periodB] = b.split(':')
    return (
      WEEKDAY_ORDER.indexOf(dayA) - WEEKDAY_ORDER.indexOf(dayB) ||
      Number(periodA) - Number(periodB)
    )
  })

  const added = []
  const removed = []
  const modified = []
  let unchangedCount = 0

  for (const key of allKeys) {
    const fromSlot = fromMap.get(key)
    const toSlot = toMap.get(key)
    if (!fromSlot && toSlot) {
      added.push(toSlot)
    } else if (fromSlot && !toSlot) {
      removed.push(fromSlot)
    } else if (fromSlot && toSlot) {
      const changed =
        fromSlot.subjectId !== toSlot.subjectId ||
        fromSlot.teacherId !== toSlot.teacherId ||
        fromSlot.roomId !== toSlot.roomId ||
        fromSlot.startTime !== toSlot.startTime ||
        fromSlot.endTime !== toSlot.endTime
      if (changed) {
        modified.push({
          day: toSlot.day,
          period: toSlot.period,
          from: fromSlot,
          to: toSlot,
        })
      } else {
        unchangedCount += 1
      }
    }
  }

  return {
    added,
    removed,
    modified,
    unchangedCount,
    totalChanges: added.length + removed.length + modified.length,
  }
}

const DATE_WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Extract unique working weekday names occurring between two YYYY-MM-DD dates (inclusive).
function getWeekdaysInDateRange(startDate, endDate, workingDays) {
  const start = new Date(`${String(startDate).slice(0, 10)}T00:00:00.000Z`)
  const end = new Date(`${String(endDate).slice(0, 10)}T00:00:00.000Z`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return []
  }

  const allowedSet = new Set(normalizeWorkingDays(workingDays))
  const found = new Set()
  const cursor = new Date(start)
  let guard = 0

  while (cursor <= end && guard < 366) {
    const dayName = DATE_WEEKDAY_NAMES[cursor.getUTCDay()]
    if (allowedSet.has(dayName)) found.add(dayName)
    if (found.size === allowedSet.size) break
    cursor.setUTCDate(cursor.getUTCDate() + 1)
    guard += 1
  }

  return [...found].sort((a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b))
}

// Identify scheduled classes affected by a teacher's leave and rank conflict-free substitutes.
function findTeacherLeaveConflictsAndSubstitutes({
  leaveStartDate,
  leaveEndDate,
  workingDays,
  teacherId,
  allEntries = [],
  teachers = [],
  approvedLeaveTeacherIds = [],
  configuration = {},
}) {
  const affectedDays = getWeekdaysInDateRange(leaveStartDate, leaveEndDate, workingDays)
  const affectedDaySet = new Set(affectedDays)
  const leaveBlockedSet = new Set((approvedLeaveTeacherIds || []).map(String))
  const targetId = String(teacherId)

  const affectedRaw = allEntries
    .filter((entry) => getId(entry.teacherId) === targetId && affectedDaySet.has(entry.day))
    .sort((a, b) => WEEKDAY_ORDER.indexOf(a.day) - WEEKDAY_ORDER.indexOf(b.day) || a.period - b.period)

  const busyMap = new Set()
  const dayPeriodsMap = new Map()
  const weekLoadMap = new Map()

  for (const entry of allEntries) {
    const tId = getId(entry.teacherId)
    if (!tId) continue
    busyMap.add(`${tId}:${entry.day}:${Number(entry.period)}`)
    const dpKey = `${tId}:${entry.day}`
    if (!dayPeriodsMap.has(dpKey)) dayPeriodsMap.set(dpKey, new Set())
    dayPeriodsMap.get(dpKey).add(Number(entry.period))
    weekLoadMap.set(tId, (weekLoadMap.get(tId) || 0) + 1)
  }

  const configMaxPerDay = Number(configuration.maxDailyPeriodsPerTeacher || 6)

  function canTeacherCoverSlot(candidate, day, period, extraPeriodsOnDay = new Set(), extraWeekCount = 0) {
    const cId = getId(candidate)
    if (!cId || cId === targetId || leaveBlockedSet.has(cId)) return false
    if (busyMap.has(`${cId}:${day}:${period}`)) return false
    if (extraPeriodsOnDay.has(period)) return false
    if (!isTeacherAvailableAtSlot(candidate, day, period)) return false

    const baseDaySet = dayPeriodsMap.get(`${cId}:${day}`) || new Set()
    const combinedDaySet = new Set([...baseDaySet, ...extraPeriodsOnDay, period])
    const maxDay = Math.min(Number(candidate.maxLecturesPerDay || 6), configMaxPerDay)
    const maxConsec = Number(candidate.maxConsecutivePeriods || 4)
    const maxWeek = Number(candidate.maxLecturesPerWeek || 20)

    if (combinedDaySet.size > maxDay) return false
    if (getMaxConsecutiveRun(combinedDaySet) > maxConsec) return false
    if ((weekLoadMap.get(cId) || 0) + extraWeekCount + 1 > maxWeek) return false

    return true
  }

  const affectedSlots = affectedRaw.map((entry) => {
    const classDeptId = getId(entry.classId?.department) || getId(entry.subjectId?.department)
    const candidateSubstitutes = teachers
      .filter((candidate) => canTeacherCoverSlot(candidate, entry.day, Number(entry.period)))
      .map((candidate) => ({
        _id: candidate._id,
        name: candidate.name,
        email: candidate.email,
        department: candidate.department,
        sameDepartment: getId(candidate.department) === classDeptId,
        currentWeeklyLoad: weekLoadMap.get(getId(candidate)) || 0,
      }))
      .sort((a, b) => Number(b.sameDepartment) - Number(a.sameDepartment) || a.currentWeeklyLoad - b.currentWeeklyLoad)

    return {
      entryId: entry._id,
      day: entry.day,
      period: entry.period,
      startTime: entry.startTime,
      endTime: entry.endTime,
      classLabel: entry.classId
        ? `${entry.classId.name} Sem ${entry.classId.semester}${entry.classId.section ? `-${entry.classId.section}` : ''}`
        : '',
      subjectName: entry.subjectId?.name || '',
      subjectCode: entry.subjectId?.code || '',
      roomName: entry.roomId?.name || '',
      candidateSubstitutes,
    }
  })

  // Find teachers able to substitute across every affected slot simultaneously.
  const eligibleOverallSubstitutes = teachers
    .filter((candidate) => {
      const cId = getId(candidate)
      if (!cId || cId === targetId || leaveBlockedSet.has(cId)) return false
      const tempDayExtras = new Map()
      let tempWeekExtra = 0

      for (const slot of affectedSlots) {
        if (!tempDayExtras.has(slot.day)) tempDayExtras.set(slot.day, new Set())
        const extraSet = tempDayExtras.get(slot.day)
        if (!canTeacherCoverSlot(candidate, slot.day, slot.period, extraSet, tempWeekExtra)) {
          return false
        }
        extraSet.add(slot.period)
        tempWeekExtra += 1
      }
      return true
    })
    .map((candidate) => ({
      _id: candidate._id,
      name: candidate.name,
      email: candidate.email,
      department: candidate.department,
      currentWeeklyLoad: weekLoadMap.get(getId(candidate)) || 0,
    }))
    .sort((a, b) => a.currentWeeklyLoad - b.currentWeeklyLoad)

  return {
    affectedDays,
    affectedSlots,
    eligibleOverallSubstitutes,
  }
}

module.exports = {
  buildDailyPeriodTemplates,
  buildDayTimeline,
  buildPeriodSlots,
  diffTimetableVersions,
  findEligibleRooms,
  findTeacherLeaveConflictsAndSubstitutes,
  generateSchedulesForClasses,
  getMaxConsecutiveRun,
  getWeekdaysInDateRange,
  isLabSubjectEntry,
  isRoomAuthorizedForDepartment,
  isTeacherAvailableAtSlot,
  isTeacherPreferredAtSlot,
  minutesToTime,
  normalizeWorkingDays,
  timeToMinutes,
  validateManualSlotChange,
  validateScheduleEntries,
}
