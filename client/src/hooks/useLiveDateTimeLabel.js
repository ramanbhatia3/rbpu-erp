import { useEffect, useState } from 'react'

function formatLiveIstDateTime(date = new Date()) {
  const datePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
  const timePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)
  return `${datePart} · ${timePart}`
}

export default function useLiveDateTimeLabel() {
  const [label, setLabel] = useState(() => formatLiveIstDateTime())

  useEffect(() => {
    const id = setInterval(() => {
      setLabel(formatLiveIstDateTime())
    }, 15000)
    return () => clearInterval(id)
  }, [])

  return label
}
