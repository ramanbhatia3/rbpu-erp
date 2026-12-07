import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import useSocket from '../../context/useSocket'
import useSocketEvent from '../../hooks/useSocketEvent'
import api from '../../services/api'
import Badge from '../ui/Badge'

const categoryColors = {
  timetable: 'blue',
  syllabus: 'purple',
  leave: 'yellow',
  room: 'red',
  report: 'amber',
  system: 'slate',
}

function formatRelativeTime(value) {
  if (!value) return ''
  const diffMs = Date.now() - new Date(value).getTime()
  const mins = Math.floor(diffMs / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [markingAll, setMarkingAll] = useState(false)
  const containerRef = useRef(null)
  const navigate = useNavigate()
  const { connected, connectCount } = useSocket()

  async function refreshNotifications() {
    try {
      const { data } = await api.get('/notifications')
      setNotifications(data.notifications || [])
      setUnreadCount(Number(data.unreadCount || 0))
    } catch {
      // Keep quiet on background polling failures.
    }
  }

  useEffect(() => {
    let active = true

    function loadInitial() {
      api.get('/notifications')
        .then(({ data }) => {
          if (!active) return
          setNotifications(data.notifications || [])
          setUnreadCount(Number(data.unreadCount || 0))
        })
        .catch(() => {})
    }

    loadInitial()
    // Slow backup interval when live WebSocket is active; faster retry if offline.
    const timer = setInterval(loadInitial, connected ? 300000 : 60000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [connected, connectCount])

  useSocketEvent('notification:new', (payload) => {
    const incoming = payload?.notification
    if (!incoming?._id) return

    setNotifications((cur) => {
      if (cur.some((item) => item._id === incoming._id)) return cur
      return [incoming, ...cur].slice(0, 50)
    })
    if (!incoming.isRead) {
      setUnreadCount((count) => count + 1)
    }
    toast(incoming.title || 'New university update', {
      id: `notif-${incoming._id}`,
      duration: 4200,
    })
  })

  useSocketEvent('notification:read', (payload) => {
    const targetId = payload?.notificationId
    if (!targetId) return

    setNotifications((cur) => {
      let wasUnread = false
      const updated = cur.map((row) => {
        if (row._id !== targetId) return row
        if (!row.isRead) wasUnread = true
        return { ...row, isRead: true }
      })
      if (wasUnread) {
        setUnreadCount((count) => Math.max(0, count - 1))
      }
      return updated
    })
  })

  useSocketEvent('notification:read-all', () => {
    setNotifications((cur) => cur.map((row) => ({ ...row, isRead: true })))
    setUnreadCount(0)
  })

  useEffect(() => {
    function handleOutsideClick(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false)
      }
    }
    function handleKeyDown(event) {
      if (event.key === 'Escape') setOpen(false)
    }
    if (open) {
      document.addEventListener('mousedown', handleOutsideClick)
      window.addEventListener('keydown', handleKeyDown)
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  function toggleDropdown() {
    const nextOpen = !open
    setOpen(nextOpen)
    if (nextOpen) {
      refreshNotifications()
    }
  }

  async function handleSelectNotification(item) {
    if (!item.isRead) {
      try {
        await api.patch(`/notifications/${item._id}/read`)
        setNotifications((cur) =>
          cur.map((row) => (row._id === item._id ? { ...row, isRead: true } : row)),
        )
        setUnreadCount((count) => Math.max(0, count - 1))
      } catch {
        // Proceed with navigation even if read marker fails transiently.
      }
    }

    setOpen(false)
    if (item.linkPath) {
      navigate(item.linkPath)
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true)
    try {
      await api.patch('/notifications/read-all')
      setNotifications((cur) => cur.map((row) => ({ ...row, isRead: true })))
      setUnreadCount(0)
    } catch (error) {
      toast.error(error.response?.data?.message || 'Unable to mark notifications as read.')
    } finally {
      setMarkingAll(false)
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={`Notifications (${unreadCount} unread)`}
        onClick={toggleDropdown}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 bg-white text-slate-600 shadow-sm transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 sm:h-10 sm:w-10 dark:border-[#2b2e36] dark:bg-[#181b22] dark:text-slate-300 dark:hover:border-blue-500/40 dark:hover:bg-[#22252c] dark:hover:text-blue-300"
      >
        <svg
          aria-hidden="true"
          className="h-[18px] w-[18px] sm:h-5 sm:w-5"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.9"
          viewBox="0 0 24 24"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white shadow">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96 dark:border-[#242730] dark:bg-[#13151a]">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-[#242730]">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-slate-900 dark:text-[#f1f3f6]">Notifications</p>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    connected
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-500 dark:bg-[#1f2229] dark:text-[#8a919e]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      connected ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  {connected ? 'Live' : 'Sync'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#8a919e]">
                {unreadCount} unread update{unreadCount === 1 ? '' : 's'}
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={handleMarkAllRead}
                className="text-xs font-semibold text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-400"
              >
                {markingAll ? 'Updating...' : 'Mark all read'}
              </button>
            )}
          </div>

          <div className="content-scroll max-h-[70dvh] divide-y divide-slate-100 overflow-y-auto sm:max-h-96 dark:divide-[#20232c]">
            {notifications.length > 0 ? (
              notifications.map((item) => (
                <button
                  key={item._id}
                  type="button"
                  onClick={() => handleSelectNotification(item)}
                  className={`block w-full px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-[#1a1d24] ${
                    !item.isRead ? 'bg-blue-50/40 dark:bg-blue-500/5' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge color={categoryColors[item.category] || 'slate'}>
                      {item.category}
                    </Badge>
                    <span className="text-[11px] text-slate-400 dark:text-[#6b7280]">
                      {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-[#f1f3f6]">
                    {!item.isRead && (
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-blue-600 align-middle" />
                    )}
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-[#a1a8b5]">
                    {item.message}
                  </p>
                </button>
              ))
            ) : (
              <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-[#8a919e]">
                You are all caught up. Schedule, leave, and syllabus updates will appear here.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default NotificationBell
