import { useEffect, useState } from 'react'
import { io } from 'socket.io-client'
import api, { TOKEN_KEY } from '../services/api'
import SocketContext from './socketContextValue'
import useAuth from './useAuth'

function resolveSocketUrl() {
  const explicit = import.meta.env.VITE_SOCKET_URL
  if (explicit && String(explicit).trim()) {
    return String(explicit).trim()
  }
  const baseUrl = String(api.defaults.baseURL || 'http://localhost:5000/api')
  return baseUrl.replace(/\/api\/?$/, '')
}

export function SocketProvider({ children }) {
  const { user } = useAuth()
  const userId = user?.id ? String(user.id) : ''
  const [socketState, setSocketState] = useState({
    userId: '',
    socket: null,
    connected: false,
    connectCount: 0,
  })

  useEffect(() => {
    if (!userId) return undefined

    const token = localStorage.getItem(TOKEN_KEY)
    if (!token) return undefined

    const newSocket = io(resolveSocketUrl(), {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 15000,
    })

    const handleConnect = () => {
      setSocketState((prev) => ({
        userId,
        socket: newSocket,
        connected: true,
        connectCount: prev.userId === userId ? prev.connectCount + 1 : 1,
      }))
    }

    const handleDisconnect = () => {
      setSocketState((prev) =>
        prev.socket === newSocket
          ? { ...prev, connected: false }
          : prev,
      )
    }

    newSocket.on('connect', handleConnect)
    newSocket.on('disconnect', handleDisconnect)

    return () => {
      newSocket.off('connect', handleConnect)
      newSocket.off('disconnect', handleDisconnect)
      newSocket.disconnect()
    }
  }, [userId])

  const value = userId && socketState.userId === userId
    ? {
        socket: socketState.socket,
        connected: socketState.connected,
        connectCount: socketState.connectCount,
      }
    : {
        socket: null,
        connected: false,
        connectCount: 0,
      }

  return (
    <SocketContext.Provider value={value}>
      {children}
    </SocketContext.Provider>
  )
}
