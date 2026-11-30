import { Link } from 'react-router-dom'

function UnauthorizedPage() {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-slate-100 px-4 text-center dark:bg-[#0c0d10]">
      <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl dark:text-[#f1f3f6]">Access denied</h1>
      <p className="max-w-md text-sm text-slate-600 sm:text-base dark:text-[#b5bcc9]">Your account does not have permission to view this page.</p>
      <Link className="font-semibold text-blue-700 hover:underline dark:text-blue-400" to="/dashboard">
        Return to dashboard
      </Link>
    </main>
  )
}

export default UnauthorizedPage
