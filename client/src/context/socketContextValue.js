import { createContext } from 'react'

const SocketContext = createContext({
  socket: null,
  connected: false,
  connectCount: 0,
})

export default SocketContext
