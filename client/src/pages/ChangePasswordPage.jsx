import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import universityLogo from '../assets/rbpulogo.webp'
import useAuth from '../context/useAuth'
import { getDashboardPath } from '../utils/dashboardPath'

function ChangePasswordPage() {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const { user, changePassword, logout } = useAuth()
  const navigate = useNavigate()

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (!user.isFirstLogin) {
    return <Navigate to={getDashboardPath(user)} replace />
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setErrorMessage('')

    if (newPassword.length < 8) {
      setErrorMessage('Your new password must be at least 8 characters.')
      return
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('The new passwords do not match.')
      return
    }

    setSubmitting(true)

    try {
      await changePassword(currentPassword, newPassword)
      toast.success('Your password has been changed.')
      navigate(getDashboardPath(user), { replace: true })
    } catch (error) {
      const message =
        error.response?.data?.message || 'Unable to change your password.'
      setErrorMessage(message)
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  function handleLogout() {
    logout()
    toast.success('You have been logged out.')
    navigate('/login', { replace: true })
  }

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-slate-100 px-4 py-6 sm:py-8 dark:bg-[#0c0d10]">
      <form
        className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-lg sm:space-y-5 sm:p-8 dark:border dark:border-[#242730] dark:bg-[#15171c]"
        onSubmit={handleSubmit}
      >
        <div className="text-center">
          <div className="mx-auto inline-flex rounded-xl bg-[#171b20] px-4 py-3">
            <img
              alt="Rayat Bahra Professional University"
              className="h-8 w-auto object-contain"
              src={universityLogo}
            />
          </div>
          <p className="mt-3 text-xs font-semibold uppercase tracking-widest text-blue-700 sm:text-sm dark:text-blue-400">
            Account security
          </p>
          <h1 className="mt-1.5 text-xl font-bold text-slate-900 sm:mt-2 sm:text-2xl dark:text-[#f1f3f6]">
            Change your password
          </h1>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-[#8a919e]">
            Set a new password to continue to your dashboard.
          </p>
        </div>
        <label className="block text-sm font-medium text-slate-700 dark:text-[#d1d6e0]">
          Current password
          <input
            className="mt-1.5 min-h-[2.625rem] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-base outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 sm:text-sm dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#f1f3f6] dark:placeholder-[#68707f] dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
          />
        </label>
        <label className="block text-sm font-medium text-slate-700 dark:text-[#d1d6e0]">
          New password
          <input
            className="mt-1.5 min-h-[2.625rem] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-base outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 sm:text-sm dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#f1f3f6] dark:placeholder-[#68707f] dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
          />
        </label>
        <label className="block text-sm font-medium text-slate-700 dark:text-[#d1d6e0]">
          Confirm new password
          <input
            className="mt-1.5 min-h-[2.625rem] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-base outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 sm:text-sm dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#f1f3f6] dark:placeholder-[#68707f] dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
          />
        </label>
        {errorMessage && (
          <p
            className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-300"
            role="alert"
          >
            {errorMessage}
          </p>
        )}
        <button
          className="min-h-[2.75rem] w-full rounded-xl bg-blue-700 px-4 py-3 font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500"
          type="submit"
          disabled={submitting}
        >
          {submitting ? 'Updating password…' : 'Update password'}
        </button>
        <button
          className="w-full py-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-[#8a919e] dark:hover:text-slate-200"
          type="button"
          onClick={handleLogout}
        >
          Log out
        </button>
      </form>
    </main>
  )
}

export default ChangePasswordPage
