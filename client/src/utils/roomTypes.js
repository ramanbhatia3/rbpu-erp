export const ROOM_TYPE_OPTIONS = [
  { value: 'Classroom', label: 'Classroom' },
  { value: 'Chemistry Lab', label: 'Chemistry Lab' },
  { value: 'Physics Lab', label: 'Physics Lab' },
  { value: 'Electronic Lab', label: 'Electronic Lab' },
  { value: 'Computer Lab', label: 'Computer Lab' },
  { value: 'Library', label: 'Library' },
  { value: 'MP Lab (Workshop)', label: 'MP Lab (Workshop)' },
  { value: 'Seminar Hall', label: 'Seminar Hall' },
]

const ROOM_ALIASES = {
  classroom: 'Classroom',
  'chemistry lab': 'Chemistry Lab',
  'chem lab': 'Chemistry Lab',
  'physics lab': 'Physics Lab',
  'phys lab': 'Physics Lab',
  'electronic lab': 'Electronic Lab',
  'electronics lab': 'Electronic Lab',
  'computer lab': 'Computer Lab',
  'computer labs': 'Computer Lab',
  library: 'Library',
  workshop: 'MP Lab (Workshop)',
  'mp lab': 'MP Lab (Workshop)',
  'mp lab (workshop)': 'MP Lab (Workshop)',
  'seminar hall': 'Seminar Hall',
}

export function normalizeRoomType(value) {
  if (!value) return 'Classroom'
  const trimmed = String(value).trim()
  return ROOM_ALIASES[trimmed.toLowerCase()] || trimmed
}

export function inferSubjectRoomType({ name = '', code = '', type = 'Theory', isLab = false }) {
  const text = `${code} ${name}`
  if (/\blibrary\b/i.test(text)) return 'Library'
  if (type === 'Seminar' || /\bseminar\b/i.test(text)) return 'Seminar Hall'

  const looksLab =
    isLab ||
    type === 'Lab' ||
    type === 'Practical' ||
    /\b(lab|laboratory|practical|workshop|mp\s*lab)\b/i.test(text)

  if (looksLab) {
    if (/\b(chem|chemistry)\b/i.test(text)) return 'Chemistry Lab'
    if (/\b(phys|physics)\b/i.test(text)) return 'Physics Lab'
    if (/\b(electron|electronic|electronics|ece|vlsi|microprocessor|embedded|digital\s+design|analog|circuit)\b/i.test(text)) {
      return 'Electronic Lab'
    }
    if (/\b(mp\s*lab|workshop|manufacturing|fitting|carpentry|welding|machining|smith|foundry|cad|cam)\b/i.test(text)) {
      return 'MP Lab (Workshop)'
    }
    return 'Computer Lab'
  }

  return 'Classroom'
}
