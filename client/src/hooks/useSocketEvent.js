import { useEffect, useRef } from 'react'
import useSocket from '../context/useSocket'

/**
 * Subscribe to a Socket.IO event without triggering re-subscriptions when inline handlers re-render.
 */
export default function useSocketEvent(eventName, handler) {
  const { socket } = useSocket()
  const handlerRef = useRef(handler)

  useEffect(() => {
    handlerRef.current = handler
  }, [handler])

  useEffect(() => {
    if (!socket || !eventName) return undefined

    const listener = (payload) => {
      handlerRef.current?.(payload)
    }

    socket.on(eventName, listener)
    return () => {
      socket.off(eventName, listener)
    }
  }, [socket, eventName])
}
