const ROLES = ['superadmin', 'hod', 'teacher', 'student']

const ROLE_PRIORITY = {
  superadmin: 4,
  hod: 3,
  teacher: 2,
  student: 1,
}

function getRolePriority(role) {
  return ROLE_PRIORITY[role] || 0
}

function hasMinRole(userOrRole, minRole) {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role
  return getRolePriority(role) >= getRolePriority(minRole)
}

function isAdminRole(userOrRole) {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role
  return role === 'superadmin'
}

function isHodRole(userOrRole) {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role
  return role === 'hod'
}

function isFacultyRole(userOrRole) {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role
  return role === 'hod' || role === 'teacher'
}

function isStudentRole(userOrRole) {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role
  return role === 'student'
}

function getDeptId(user) {
  return String(user?.department?._id || user?.department || '').trim()
}

module.exports = {
  FACULTY_ROLES: ['hod', 'teacher'],
  ROLES,
  ROLE_PRIORITY,
  getDeptId,
  getRolePriority,
  hasMinRole,
  isAdminRole,
  isFacultyRole,
  isHodRole,
  isStudentRole,
}
