import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

const FREE_DOMAINS = ['gmail','yahoo','hotmail','outlook','icloud','protonmail','aol','live',
  'msn','me','mac','googlemail','ymail','rocketmail','zoho','mail','inbox','fastmail']

const GemIcon = () => (
  <div style={{ background: '#7C6DED', borderRadius: 12, width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
    <svg width="24" height="24" viewBox="0 0 24 24" fill="white">
      <path d="M6 2L2 8l10 14L22 8l-4-6H6zm1.5 2h9l2.5 4H5L6.5 4zM5.5 10h13l-6.5 9.5L5.5 10z"/>
    </svg>
  </div>
)

const inputStyle = {
  width: '100%',
  background: '#111111',
  border: '1px solid #2a2a2a',
  borderRadius: 8,
  padding: '9px 12px',
  color: '#e5e5e5',
  fontSize: 14,
  outline: 'none',
}

export default function RegisterPage() {
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm]   = useState('')
  const [error, setError]       = useState('')
  const [loading, setLoading]   = useState(false)
  const { login } = useAuth()
  const navigate  = useNavigate()

  function getEmailError(val) {
    const domain = val.split('@')[1]?.split('.')[0]?.toLowerCase()
    if (domain && FREE_DOMAINS.includes(domain)) return 'Please use your company email address'
    return ''
  }

  function handleEmailChange(e) {
    setEmail(e.target.value)
    setError(getEmailError(e.target.value))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const domainErr = getEmailError(email)
    if (domainErr) { setError(domainErr); return }
    if (password !== confirm) { setError('Passwords do not match'); return }
    if (password.length < 8) { setError('Password must be at least 8 characters'); return }

    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Registration failed')
      login(data.token, data.user)
      navigate('/search')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ minHeight: '100vh', background: '#111111', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 380 }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
            <GemIcon />
          </div>
          <h1 style={{ color: '#e5e5e5', fontSize: 24, fontWeight: 700, margin: '0 0 6px' }}>Fabric AI</h1>
          <p style={{ color: '#666', fontSize: 14, margin: 0 }}>AI-powered fabric sourcing</p>
        </div>

        <div style={{ background: '#1c1c1e', border: '1px solid #2a2a2a', borderRadius: 14, padding: 28 }}>
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ display: 'block', color: '#aaa', fontSize: 12, marginBottom: 6 }}>Company Email</label>
              <input type="email" value={email} onChange={handleEmailChange} required placeholder="you@company.com" style={inputStyle} />
            </div>
            <div>
              <label style={{ display: 'block', color: '#aaa', fontSize: 12, marginBottom: 6 }}>Password</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} required placeholder="Min 8 characters" style={inputStyle} />
            </div>
            <div>
              <label style={{ display: 'block', color: '#aaa', fontSize: 12, marginBottom: 6 }}>Confirm Password</label>
              <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} required placeholder="••••••••" style={inputStyle} />
            </div>

            {error && (
              <div style={{ background: '#2a1515', border: '1px solid #5a2020', borderRadius: 8, padding: '8px 12px', color: '#f87171', fontSize: 13 }}>
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !!getEmailError(email)}
              style={{
                background: (loading || !!getEmailError(email)) ? '#4a4070' : '#7C6DED',
                color: '#fff',
                border: 'none',
                borderRadius: 8,
                padding: '10px 0',
                fontSize: 14,
                fontWeight: 600,
                cursor: (loading || !!getEmailError(email)) ? 'not-allowed' : 'pointer',
                marginTop: 4,
              }}
            >
              {loading ? 'Creating account…' : 'Create account'}
            </button>
          </form>
        </div>

        <p style={{ textAlign: 'center', color: '#666', fontSize: 13, marginTop: 20 }}>
          Already have an account?{' '}
          <Link to="/login" style={{ color: '#AFA9EC', textDecoration: 'none' }}>Sign in</Link>
        </p>
      </div>
    </div>
  )
}
