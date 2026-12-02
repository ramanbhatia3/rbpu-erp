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

function hasMinRole(userOrRole, minRole) {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role
  return getRolePriority(role) >= getRolePriority(minRole)
}

export {
  ROLES,
  ROLE_PRIORITY,
  getRolePriority,
  hasMinRole,
  isAdminRole,
  isFacultyRole,
  isHodRole,
  isStudentRole,
}
