const CANONICAL_ROOM_TYPES = [
  'Classroom',
  'Chemistry Lab',
  'Physics Lab',
  'Electronic Lab',
  'Computer Lab',
  'Library',
  'MP Lab (Workshop)',
  'Seminar Hall',
]

const LEGACY_ROOM_TYPES = [
  'Laboratory',
  'Science Lab',
  'Practical Lab',
  'Workshop',
  'Conference Room',
  'Office',
]

const ROOM_TYPE_ENUM = [...CANONICAL_ROOM_TYPES, ...LEGACY_ROOM_TYPES]

const LAB_ROOM_TYPES = new Set([
  'Chemistry Lab',
  'Physics Lab',
  'Electronic Lab',
  'Computer Lab',
  'MP Lab (Workshop)',
  'Laboratory',
  'Science Lab',
  'Practical Lab',
  'Workshop',
])

const ROOM_TYPE_ALIASES = new Map([
  ['classroom', 'Classroom'],
  ['class room', 'Classroom'],
  ['chemistry lab', 'Chemistry Lab'],
  ['chem lab', 'Chemistry Lab'],
  ['physics lab', 'Physics Lab'],
  ['phys lab', 'Physics Lab'],
  ['electronic lab', 'Electronic Lab'],
  ['electronics lab', 'Electronic Lab'],
  ['computer lab', 'Computer Lab'],
  ['computer labs', 'Computer Lab'],
  ['cs lab', 'Computer Lab'],
  ['library', 'Library'],
  ['mp lab', 'MP Lab (Workshop)'],
  ['mp lab (workshop)', 'MP Lab (Workshop)'],
  ['workshop', 'MP Lab (Workshop)'],
  ['manufacturing practice lab', 'MP Lab (Workshop)'],
  ['seminar hall', 'Seminar Hall'],
  ['seminar', 'Seminar Hall'],
  ['laboratory', 'Laboratory'],
  ['science lab', 'Science Lab'],
  ['practical lab', 'Practical Lab'],
  ['conference room', 'Conference Room'],
  ['office', 'Office'],
])

const GENERIC_LAB_TYPES = new Set(['Laboratory', 'Science Lab', 'Practical Lab'])

function normalizeRoomType(value) {
  if (!value || typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  const alias = ROOM_TYPE_ALIASES.get(trimmed.toLowerCase())
  return alias || trimmed
}

function isSubjectLabOrWorkshop(subject) {
  if (!subject) return false
  const text = `${subject.code || ''} ${subject.name || ''}`
  const normRoom = normalizeRoomType(subject.roomType)
  return Boolean(
    subject.isLab === true ||
    subject.type === 'Lab' ||
    subject.type === 'Practical' ||
    (normRoom && LAB_ROOM_TYPES.has(normRoom)) ||
    /\b(lab|laboratory|practical|workshop|mp\s*lab)\b/i.test(text),
  )
}

/**
 * Infer the most specific canonical room type from subject attributes and keywords
 * so specialized labs (e.g. Chemistry Lab) target their respective rooms first.
 */
function inferRoomTypeForSubject(subject = {}) {
  const explicitRoom = normalizeRoomType(subject.roomType)
  const text = `${subject.code || ''} ${subject.name || ''}`
  const looksLab = isSubjectLabOrWorkshop(subject)

  if (explicitRoom && explicitRoom !== 'Classroom' && !GENERIC_LAB_TYPES.has(explicitRoom)) {
    return explicitRoom
  }

  if (/\blibrary\b/i.test(text)) {
    return 'Library'
  }

  if (subject.type === 'Seminar' || /\bseminar\b/i.test(text)) {
    return 'Seminar Hall'
  }

  if (looksLab) {
    if (/\b(chem|chemistry)\b/i.test(text)) {
      return 'Chemistry Lab'
    }
    if (/\b(phys|physics)\b/i.test(text)) {
      return 'Physics Lab'
    }
    if (/\b(electron|electronic|electronics|ece|vlsi|microprocessor|embedded|digital\s+design|analog|circuit)\b/i.test(text)) {
      return 'Electronic Lab'
    }
    if (/\b(mp\s*lab|workshop|manufacturing|fitting|carpentry|welding|machining|smith|foundry|cad|cam)\b/i.test(text)) {
      return 'MP Lab (Workshop)'
    }
    if (GENERIC_LAB_TYPES.has(explicitRoom) && !/\b(computer|cse|it|programming|python|java|dbms|data\s+structure|algorithm|operating\s+system|network|software|web|coding)\b/i.test(text)) {
      return explicitRoom
    }
    return 'Computer Lab'
  }

  return 'Classroom'
}

function getRoomAffinityScore(room, subject) {
  const requiredType = inferRoomTypeForSubject(subject)
  const roomType = normalizeRoomType(room?.type)
  if (roomType === requiredType) return 0
  if (GENERIC_LAB_TYPES.has(requiredType) && LAB_ROOM_TYPES.has(roomType)) return 1
  return 2
}

function doesRoomMatchSubjectType(room, subject) {
  const roomType = normalizeRoomType(room?.type)
  const requiredType = inferRoomTypeForSubject(subject)

  if (requiredType === 'Classroom') {
    return roomType === 'Classroom'
  }

  if (GENERIC_LAB_TYPES.has(requiredType)) {
    return LAB_ROOM_TYPES.has(roomType)
  }

  return roomType === requiredType
}

module.exports = {
  CANONICAL_ROOM_TYPES,
  GENERIC_LAB_TYPES,
  LAB_ROOM_TYPES,
  LEGACY_ROOM_TYPES,
  ROOM_TYPE_ENUM,
  doesRoomMatchSubjectType,
  getRoomAffinityScore,
  inferRoomTypeForSubject,
  isSubjectLabOrWorkshop,
  normalizeRoomType,
}
