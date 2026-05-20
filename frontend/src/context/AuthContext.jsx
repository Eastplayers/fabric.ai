import { createContext, useContext, useState, useEffect } from 'react'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('fab_token'))
  const [user, setUser]   = useState(() => {
    try { return JSON.parse(localStorage.getItem('fab_user')) } catch { return null }
  })

  function login(tok, usr) {
    localStorage.setItem('fab_token', tok)
    localStorage.setItem('fab_user', JSON.stringify(usr))
    setToken(tok)
    setUser(usr)
  }

  function logout() {
    localStorage.removeItem('fab_token')
    localStorage.removeItem('fab_user')
    setToken(null)
    setUser(null)
  }

  const isAuthenticated = !!token

  return (
    <AuthContext.Provider value={{ token, user, login, logout, isAuthenticated }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
