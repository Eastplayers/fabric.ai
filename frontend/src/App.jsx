import { Routes, Route, Navigate } from 'react-router-dom'
import ProtectedRoute from './components/ProtectedRoute'
import TopNav        from './components/TopNav'

import LoginPage    from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import SearchPage   from './pages/SearchPage'
import FabricsPage  from './pages/FabricsPage'
import MillsPage    from './pages/MillsPage'
import AdminPage    from './pages/AdminPage'

function Layout({ children }) {
  return (
    <div style={{ minHeight: '100vh', background: '#111111' }}>
      <TopNav />
      {children}
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/login"    element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/admin"    element={<AdminPage />} />

      <Route path="/search" element={
        <ProtectedRoute>
          <Layout><SearchPage /></Layout>
        </ProtectedRoute>
      } />
      <Route path="/fabrics" element={
        <ProtectedRoute>
          <Layout><FabricsPage /></Layout>
        </ProtectedRoute>
      } />
      <Route path="/mills" element={
        <ProtectedRoute>
          <Layout><MillsPage /></Layout>
        </ProtectedRoute>
      } />

      <Route path="/" element={<Navigate to="/search" replace />} />
      <Route path="*" element={<Navigate to="/search" replace />} />
    </Routes>
  )
}
