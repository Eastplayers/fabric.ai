import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

const GemIcon = () => (
  <div style={{ background: '#7C6DED', borderRadius: 8, width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="white">
      <path d="M6 2L2 8l10 14L22 8l-4-6H6zm1.5 2h9l2.5 4H5L6.5 4zM5.5 10h13l-6.5 9.5L5.5 10z"/>
    </svg>
  </div>
)

const tabs = [
  { to: '/search',  label: '🔍 Search'  },
  { to: '/fabrics', label: '🧭 Fabrics' },
  { to: '/mills',   label: '🏭 Mills'   },
]

export default function TopNav() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  function handleLogout() {
    logout()
    navigate('/login')
  }

  const truncate = (str = '', n = 20) =>
    str.length > n ? str.slice(0, n) + '…' : str

  return (
    <nav style={{
      background: '#111111',
      borderBottom: '1px solid #1e1e1e',
      height: 52,
      display: 'flex',
      alignItems: 'center',
      paddingInline: 16,
      gap: 16,
      position: 'sticky',
      top: 0,
      zIndex: 50,
    }}>
      {/* Left: logo */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <GemIcon />
        <span style={{ color: '#e5e5e5', fontWeight: 600, fontSize: 15 }}>Fabric AI</span>
      </div>

      {/* Center: tabs */}
      <div style={{ display: 'flex', gap: 4, flex: 1, justifyContent: 'center' }}>
        {tabs.map(({ to, label }) => (
          <NavLink
            key={to}
            to={to}
            style={({ isActive }) => ({
              padding: '5px 14px',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 500,
              textDecoration: 'none',
              transition: 'all 0.15s',
              background: isActive ? '#1e1a3a' : 'transparent',
              color:      isActive ? '#AFA9EC'  : '#888',
            })}
          >
            {label}
          </NavLink>
        ))}
      </div>

      {/* Right: user + logout */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        <span style={{ color: '#666', fontSize: 12 }}>{truncate(user?.email)}</span>
        <button
          onClick={handleLogout}
          style={{
            background: 'transparent',
            border: '1px solid #2a2a2a',
            color: '#888',
            borderRadius: 6,
            padding: '4px 10px',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          Logout
        </button>
      </div>
    </nav>
  )
}
