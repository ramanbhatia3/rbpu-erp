import { useContext } from 'react'
import SocketContext from './socketContextValue'

export default function useSocket() {
  return useContext(SocketContext)
}
