import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import toast from 'react-hot-toast'
import campusImage from '../assets/rbpu.jpg'
import universityLogo from '../assets/rbpulogo.webp'
import useAuth from '../context/useAuth'
import { getDashboardPath } from '../utils/dashboardPath'

function EyeIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function EyeOffIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
    >
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </svg>
  )
}

function LoginPage() {
  const [accountType, setAccountType] = useState('staff')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const { user, login } = useAuth()
  const navigate = useNavigate()

  if (user) {
    return (
      <Navigate
      to={user.role === 'superadmin' && user.isFirstLogin ? '/change-password' : getDashboardPath(user)}
        replace
      />
    )
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSubmitting(true)
    setErrorMessage('')

    try {
      const loggedInUser = await login(email, password)
      toast.success(`Welcome, ${loggedInUser.name}.`)
      navigate(
        loggedInUser.role === 'superadmin' && loggedInUser.isFirstLogin
          ? '/change-password'
          : getDashboardPath(loggedInUser),
        { replace: true },
      )
    } catch (error) {
      const message = error.response
        ? (error.response?.data?.message || 'Unable to log in.')
        : 'Cannot reach the backend server. Please verify the API server is running.'
      setErrorMessage(message)
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  const isStudent = accountType === 'student'

  return (
    <main className="flex min-h-[100svh] items-center justify-center bg-[#edf0f4] p-3 sm:p-4 dark:bg-[#0c0d10]">
      <motion.div
        className="login-frame grid w-full max-w-[76rem] overflow-hidden rounded-[1.5rem] bg-white shadow-[0_24px_72px_rgba(15,23,42,0.13)] md:grid-cols-[1.08fr_0.92fr] dark:border dark:border-[#242730] dark:bg-[#15171c]"
        initial={{ opacity: 0, y: 14, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
      >
        <aside className="login-campus relative min-h-40 overflow-hidden sm:min-h-52 md:min-h-0">
          <img
            alt="Rayat Bahra Professional University campus"
            className="absolute inset-0 h-full w-full object-cover object-center"
            src={campusImage}
          />
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-transparent to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-7 md:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/80">
              {isStudent ? 'Student access' : 'Faculty & administration'}
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
              {isStudent ? 'Your campus, closer.' : 'Your university, in sync.'}
            </h2>
          </div>
        </aside>

        <form className="login-form flex flex-col justify-center p-6 sm:p-8 lg:p-10" onSubmit={handleSubmit}>
          <div className="login-heading mb-5">
            <div className="mb-5 inline-flex rounded-xl bg-[#171b20] px-3 py-2">
              <img
                alt="Rayat Bahra Professional University"
                className="h-7 w-auto object-contain"
                src={universityLogo}
              />
            </div>
            <div
              aria-label="Choose account type"
              className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-[#101216]"
              role="group"
            >
              <button
                aria-pressed={isStudent}
                className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                  isStudent ? 'bg-[#171b20] text-white shadow-sm dark:bg-[#20232a] dark:border dark:border-[#2e323b]' : 'text-slate-600 hover:text-slate-900 dark:text-[#b5bcc9] dark:hover:text-white'
                }`}
                onClick={() => setAccountType('student')}
                type="button"
              >
                Student
              </button>
              <button
                aria-pressed={!isStudent}
                className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                  !isStudent ? 'bg-[#171b20] text-white shadow-sm dark:bg-[#20232a] dark:border dark:border-[#2e323b]' : 'text-slate-600 hover:text-slate-900 dark:text-[#b5bcc9] dark:hover:text-white'
                }`}
                onClick={() => setAccountType('staff')}
                type="button"
              >
                Staff / Faculty
              </button>
            </div>
            <p className={`text-sm font-semibold ${isStudent ? 'text-emerald-700' : 'text-blue-700'}`}>
              {isStudent ? 'Student portal' : 'Staff and faculty portal'}
            </p>
            <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              {isStudent ? 'Welcome back' : 'Sign in to your account'}
            </h1>
            <p className="mt-1.5 text-sm leading-5 text-slate-500">
              {isStudent
                ? 'Check your classes, attendance, and results.'
                : 'Access your teaching and university workspace.'}
            </p>
          </div>

          <div className="space-y-4">
            <label className="block text-sm font-semibold text-slate-700 dark:text-[#d1d6e0]">
              University email
              <input
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-100 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#f1f3f6] dark:placeholder-[#68707f] dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                type="email"
                autoComplete="email"
                placeholder={isStudent ? 'student@rbpu.in' : 'name@rbpu.in'}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <div>
              <label
                className="block text-sm font-semibold text-slate-700 dark:text-[#d1d6e0]"
                htmlFor="login-password"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-4 pr-11 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-100 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#f1f3f6] dark:placeholder-[#68707f] dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-400 transition hover:text-slate-700 focus:outline-none focus-visible:text-blue-600 dark:text-[#788090] dark:hover:text-slate-200 dark:focus-visible:text-blue-400"
                >
                  {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
            </div>
          </div>
          {errorMessage && (
            <p className="mt-3 rounded-xl border border-red-100 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-300" role="alert">
              {errorMessage}
            </p>
          )}
          <motion.button
            className="mt-4 w-full rounded-xl bg-[#171b20] px-4 py-3 font-semibold text-white shadow-lg shadow-slate-900/15 transition hover:bg-[#292e32] disabled:cursor-not-allowed disabled:opacity-60"
            type="submit"
            disabled={submitting}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.99 }}
          >
            {submitting ? 'Signing in…' : isStudent ? 'Sign in as student' : 'Sign in'}
          </motion.button>
          <p className="mt-3 text-center text-xs text-slate-500">
            Use the email and password registered to your account.
          </p>
        </form>
      </motion.div>
    </main>
  )
}

export default LoginPage
