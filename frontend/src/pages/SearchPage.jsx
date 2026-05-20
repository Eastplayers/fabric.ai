import { useState, useEffect, useRef, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'

const GREETING = "Hello! I'm your fabric sourcing assistant. Tell me what kind of fabric you're looking for — fiber content, weight, end use, certifications, or any other requirements. I'll search our mill database and suggest the best options for you."

const CONTEXT_OPTIONS = {
  'End Use':        ['Outdoor', 'Sportswear', 'Workwear', 'Fashion', 'Technical'],
  'Price Range':    ['Under $3', '$3–5', '$5–8', '$8+'],
  'Sustainability': ['Recycled content', 'Bluesign', 'GRS', 'Oeko-Tex'],
  'Certifications': ['REACH', 'Prop 65', 'AFIRM RSL'],
  'Volume':         ['Small <500yds', 'Medium 500–2k', 'Large 2k+'],
}

const GENERAL_ID = null

function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

function TypingIndicator() {
  return (
    <div style={{ display: 'flex', gap: 5, padding: '12px 14px', alignItems: 'center' }}>
      {[1, 2, 3].map(i => (
        <div key={i} className={`dot-${i}`} style={{ width: 7, height: 7, borderRadius: '50%', background: '#7C6DED' }} />
      ))}
    </div>
  )
}

function ContextForm({ selections, onToggle, onSkip }) {
  return (
    <div style={{ marginTop: 12, borderTop: '1px solid #2a2a2a', paddingTop: 12 }}>
      <p style={{ color: '#AFA9EC', fontSize: 13, fontWeight: 600, margin: '0 0 2px' }}>🎯 Help me narrow it down</p>
      <p style={{ color: '#666', fontSize: 11, margin: '0 0 10px' }}>All optional — skip anytime</p>
      {Object.entries(CONTEXT_OPTIONS).map(([section, opts]) => (
        <div key={section} style={{ marginBottom: 8 }}>
          <p style={{ color: '#888', fontSize: 11, margin: '0 0 5px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{section}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {opts.map(opt => {
              const active = selections[section]?.includes(opt)
              return (
                <button key={opt} onClick={() => onToggle(section, opt)} style={{
                  padding: '3px 10px', borderRadius: 20, fontSize: 12, cursor: 'pointer',
                  border: `1px solid ${active ? '#7C6DED' : '#2a2a2a'}`,
                  background: active ? '#1e1a3a' : 'transparent',
                  color: active ? '#AFA9EC' : '#888', transition: 'all 0.15s',
                }}>
                  {opt}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <button onClick={onSkip} style={{ color: '#666', fontSize: 12, background: 'none', border: 'none', cursor: 'pointer', padding: 0, marginTop: 4 }}>
        Skip all → search now
      </button>
    </div>
  )
}

function FabricCard({ fabric, rank, activeProjectId, savedFabricIds, onSave, onRemove }) {
  const isTop = rank === 0
  const isSaved = savedFabricIds.has(fabric.id)
  const typeColor = fabric.fabric_type?.toLowerCase().includes('knit') ? '#16a34a'
    : fabric.fabric_type?.toLowerCase().includes('woven') ? '#1d4ed8' : '#555'

  return (
    <div style={{
      borderLeft: `2px solid ${isTop ? '#7C6DED' : '#1B4B7A'}`,
      background: '#1c1c1e', borderRadius: '0 10px 10px 0',
      padding: '12px 14px', marginBottom: 10, opacity: isTop ? 1 : 0.85,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
        <div>
          <p style={{ color: '#e5e5e5', fontWeight: 600, fontSize: 13, margin: 0 }}>
            {fabric.company_name} {fabric.country_flag}
          </p>
          <p style={{ color: '#888', fontSize: 11, margin: '2px 0 0' }}>{fabric.coo}</p>
        </div>
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: '#888' }}>{fabric.article_no}</span>
          <span style={{ background: typeColor + '22', color: typeColor, fontSize: 10, padding: '2px 7px', borderRadius: 4, fontWeight: 600 }}>
            {fabric.fabric_type?.split('(')[0].trim() || 'Fabric'}
          </span>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 12px', fontSize: 11 }}>
        {[
          ['Weight', fabric.weight_gsm ? fabric.weight_gsm + ' gsm' : '—'],
          ['Content', fabric.content || '—'],
          ['Bulk MOQ', fabric.bulk_moq_yards ? fabric.bulk_moq_yards + ' yds' : '—'],
          ['Price', fabric.bulk_price_usd ? '$' + fabric.bulk_price_usd : '—'],
          ['Lead Time', fabric.bulk_lead_time || '—'],
          ['COO', fabric.coo || '—'],
        ].map(([k, v]) => (
          <div key={k} style={{ display: 'flex', gap: 4 }}>
            <span style={{ color: '#555' }}>{k}:</span>
            <span style={{ color: '#ccc' }}>{v}</span>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        {fabric.contact_email && (
          <button title={fabric.contact_email} style={{
            background: 'transparent', border: '1px solid #2a2a2a', color: '#888',
            borderRadius: 6, padding: '3px 10px', fontSize: 11, cursor: 'pointer',
          }}>✉ Contact</button>
        )}
        {isSaved ? (
          <button onClick={() => onRemove(fabric.id)} style={{
            background: '#1a2e1a', border: '1px solid #2d5a2d', color: '#5cb85c',
            borderRadius: 6, padding: '3px 10px', fontSize: 11, cursor: 'pointer',
          }}>✓ Saved</button>
        ) : (
          <button onClick={() => onSave(fabric.id)} style={{
            background: 'transparent', border: '1px solid #2a2a2a', color: '#AFA9EC',
            borderRadius: 6, padding: '3px 10px', fontSize: 11, cursor: 'pointer',
          }}>🔖 Save</button>
        )}
      </div>
    </div>
  )
}

function SavedFabricsPanel({ savedFabrics, onRemove, show, onToggle }) {
  if (!savedFabrics.length && !show) return null
  return (
    <div style={{ marginBottom: 12 }}>
      <button onClick={onToggle} style={{
        width: '100%', background: '#1e1a3a', border: '1px solid #3a3060',
        borderRadius: 8, padding: '7px 12px', color: '#AFA9EC', fontSize: 12,
        fontWeight: 600, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      }}>
        <span>📌 Saved Fabrics ({savedFabrics.length})</span>
        <span style={{ fontSize: 10, opacity: 0.7 }}>{show ? '▴' : '▾'}</span>
      </button>
      {show && savedFabrics.length > 0 && (
        <div style={{ background: '#111', border: '1px solid #2a2a2a', borderTop: 'none', borderRadius: '0 0 8px 8px', padding: 8 }}>
          {savedFabrics.map(f => (
            <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 4px', borderBottom: '1px solid #1a1a1a' }}>
              <div>
                <span style={{ color: '#e5e5e5', fontSize: 12 }}>{f.company_name}</span>
                <span style={{ color: '#666', fontSize: 11, marginLeft: 6 }}>{f.article_no || f.fabric_type}</span>
              </div>
              <button onClick={() => onRemove(f.id)} style={{
                background: 'none', border: 'none', color: '#555', cursor: 'pointer', fontSize: 14, lineHeight: 1,
              }}>×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Save-to-project dropdown (when no active project)
function SaveDropdown({ projects, onSelect, onClose, onCreate }) {
  const [newName, setNewName] = useState('')
  return (
    <div style={{
      position: 'absolute', right: 0, top: '100%', marginTop: 4, zIndex: 100,
      background: '#1c1c1e', border: '1px solid #3a3a3a', borderRadius: 8,
      minWidth: 200, boxShadow: '0 8px 24px rgba(0,0,0,0.5)', padding: 8,
    }}>
      <p style={{ color: '#666', fontSize: 11, margin: '0 0 6px 4px' }}>Save to project</p>
      {projects.map(p => (
        <button key={p.id} onClick={() => onSelect(p.id)} style={{
          display: 'block', width: '100%', textAlign: 'left', background: 'none',
          border: 'none', color: '#e5e5e5', fontSize: 12, padding: '5px 8px',
          cursor: 'pointer', borderRadius: 4,
        }}>
          {p.name}
        </button>
      ))}
      <div style={{ borderTop: '1px solid #2a2a2a', marginTop: 6, paddingTop: 6 }}>
        <div style={{ display: 'flex', gap: 4 }}>
          <input
            autoFocus
            value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && newName.trim()) { onCreate(newName.trim()); setNewName('') } if (e.key === 'Escape') onClose() }}
            placeholder="New project…"
            style={{ flex: 1, background: '#111', border: '1px solid #2a2a2a', borderRadius: 4, padding: '4px 8px', color: '#e5e5e5', fontSize: 12, outline: 'none' }}
          />
          <button onClick={() => { if (newName.trim()) { onCreate(newName.trim()); setNewName('') } }} style={{
            background: '#7C6DED', border: 'none', borderRadius: 4, padding: '4px 8px', color: '#fff', fontSize: 11, cursor: 'pointer',
          }}>+</button>
        </div>
      </div>
    </div>
  )
}

export default function SearchPage() {
  const { token } = useAuth()

  // ── Projects state ─────────────────────────────────────────
  const [projects, setProjects] = useState(() => {
    try { return JSON.parse(localStorage.getItem('fab_projects') || '[]') } catch { return [] }
  })
  const [activeProjectId, setActiveProjectId] = useState(() => {
    const v = localStorage.getItem('fab_active_project')
    return v ? parseInt(v) : GENERAL_ID
  })
  const [creatingProject, setCreatingProject] = useState(false)
  const [newProjectName, setNewProjectName] = useState('')
  const newProjectInputRef = useRef(null)

  // ── Chat state ─────────────────────────────────────────────
  const [messages, setMessages] = useState(() => {
    const cached = localStorage.getItem('fab_project_messages_general')
    if (cached) { try { return JSON.parse(cached) } catch {} }
    return [{ role: 'ai', content: GREETING, usedKnowledge: false, matchedFabricIds: [] }]
  })
  const [input, setInput]                 = useState('')
  const [loading, setLoading]             = useState(false)
  const [contextSelections, setCtxSel]   = useState({})
  const [contextSkipped, setCtxSkipped]  = useState(false)
  const [showContextForm, setShowCtxForm] = useState(false)
  const chatEndRef = useRef(null)

  // ── Fabrics / saved fabrics ────────────────────────────────
  const [allFabrics, setAllFabrics]         = useState([])
  const [savedFabrics, setSavedFabrics]     = useState([])
  const [savedFabricIds, setSavedFabricIds] = useState(new Set())
  const [showSavedFabrics, setShowSavedFabrics] = useState(true)
  const [saveDropdownId, setSaveDropdownId] = useState(null) // fabric id whose dropdown is open

  // ── Load all fabrics once ──────────────────────────────────
  useEffect(() => {
    fetch('/api/fabrics', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json()).then(d => setAllFabrics(Array.isArray(d) ? d : [])).catch(() => {})
  }, [token])

  // ── Load projects from DB on mount + window focus ──────────
  const loadProjects = useCallback(() => {
    fetch('/api/projects', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(data => {
        if (!Array.isArray(data)) return
        setProjects(data)
        localStorage.setItem('fab_projects', JSON.stringify(data))
      }).catch(() => {})
  }, [token])

  useEffect(() => { loadProjects() }, [loadProjects])

  useEffect(() => {
    const onFocus = () => loadProjects()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [loadProjects])

  // ── Load messages when active project changes ──────────────
  useEffect(() => {
    if (activeProjectId === GENERAL_ID) {
      const cached = localStorage.getItem('fab_project_messages_general')
      if (cached) { try { setMessages(JSON.parse(cached)); return } catch {} }
      setMessages([{ role: 'ai', content: GREETING, usedKnowledge: false, matchedFabricIds: [] }])
      return
    }

    // Show cached immediately
    const key = `fab_project_messages_${activeProjectId}`
    const cached = localStorage.getItem(key)
    if (cached) { try { setMessages(JSON.parse(cached)) } catch { setMessages([]) } }
    else setMessages([])

    // Sync from DB
    fetch(`/api/projects/${activeProjectId}/messages`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(rows => {
        if (!Array.isArray(rows)) return
        const mapped = rows.map(r => ({
          role: r.role,
          content: r.content,
          matchedFabricIds: r.matched_fabric_ids || [],
          usedKnowledge: r.used_knowledge || false,
        }))
        setMessages(mapped)
        localStorage.setItem(key, JSON.stringify(mapped))
      }).catch(() => {})

    // Load saved fabrics for project
    loadSavedFabrics(activeProjectId)
  }, [activeProjectId, token])

  function loadSavedFabrics(projectId) {
    if (!projectId) { setSavedFabrics([]); setSavedFabricIds(new Set()); return }
    fetch(`/api/projects/${projectId}/fabrics`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(data => {
        if (!Array.isArray(data)) return
        setSavedFabrics(data)
        setSavedFabricIds(new Set(data.map(f => f.id)))
      }).catch(() => {})
  }

  // Scroll to bottom on message change
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  // Close save dropdown on outside click
  useEffect(() => {
    if (!saveDropdownId) return
    const handler = () => setSaveDropdownId(null)
    document.addEventListener('click', handler)
    return () => document.removeEventListener('click', handler)
  }, [saveDropdownId])

  // ── Project helpers ────────────────────────────────────────
  function selectProject(id) {
    setActiveProjectId(id)
    localStorage.setItem('fab_active_project', id === null ? '' : String(id))
    setShowCtxForm(false)
  }

  async function createProject(name) {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name }),
    })
    const project = await res.json()
    if (project.id) {
      const updated = [project, ...projects]
      setProjects(updated)
      localStorage.setItem('fab_projects', JSON.stringify(updated))
      selectProject(project.id)
    }
    return project
  }

  async function handleCreateProjectSubmit() {
    const name = newProjectName.trim()
    if (!name) return
    setNewProjectName('')
    setCreatingProject(false)
    await createProject(name)
  }

  // ── Save / remove fabric ───────────────────────────────────
  async function saveFabricToProject(fabricId, projectId) {
    await fetch(`/api/projects/${projectId}/fabrics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ fabricId }),
    })
    loadSavedFabrics(projectId)
    // update fabric_count in projects list
    loadProjects()
  }

  async function removeFabricFromProject(fabricId) {
    if (!activeProjectId) return
    await fetch(`/api/projects/${activeProjectId}/fabrics/${fabricId}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
    })
    loadSavedFabrics(activeProjectId)
    loadProjects()
  }

  function handleSaveClick(fabricId) {
    if (activeProjectId) {
      saveFabricToProject(fabricId, activeProjectId)
    } else {
      setSaveDropdownId(prev => prev === fabricId ? null : fabricId)
    }
  }

  // ── Context ────────────────────────────────────────────────
  function toggleContext(section, opt) {
    setCtxSel(prev => {
      const cur = prev[section] || []
      return { ...prev, [section]: cur.includes(opt) ? cur.filter(x => x !== opt) : [...cur, opt] }
    })
  }

  function buildContextString() {
    return Object.entries(contextSelections)
      .filter(([, v]) => v.length)
      .map(([k, v]) => `${k}: ${v.join(', ')}`).join('; ')
  }

  // ── Send message ───────────────────────────────────────────
  async function sendMessage() {
    const text = input.trim()
    if (!text || loading) return
    setInput('')

    const userMsg = { role: 'user', content: text, matchedFabricIds: [], usedKnowledge: false }
    const optimistic = [...messages, userMsg]
    setMessages(optimistic)
    setLoading(true)

    try {
      let data
      if (activeProjectId) {
        const res = await fetch(`/api/projects/${activeProjectId}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ message: text, context: buildContextString() }),
        })
        data = await res.json()
      } else {
        const history = messages
          .filter(m => m.role !== 'ai' || m.content !== GREETING)
          .map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.content }))
        const res = await fetch('/api/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ message: text, history, context: buildContextString() }),
        })
        data = await res.json()
      }

      const isFirstAI = messages.filter(m => m.role === 'ai').length === 1
      const aiMsg = {
        role: 'ai', content: data.reply,
        usedKnowledge: data.usedKnowledge,
        matchedFabricIds: data.matchedFabricIds || [],
        showContextForm: !activeProjectId && isFirstAI && !contextSkipped,
      }
      const updated = [...optimistic, aiMsg]
      setMessages(updated)

      // Persist to localStorage
      const key = activeProjectId ? `fab_project_messages_${activeProjectId}` : 'fab_project_messages_general'
      localStorage.setItem(key, JSON.stringify(updated))

      if (!activeProjectId && isFirstAI && !contextSkipped) setShowCtxForm(true)

      // Refresh project list (updated_at changed)
      if (activeProjectId) loadProjects()
    } catch {
      setMessages(prev => [...prev, { role: 'ai', content: 'Sorry, something went wrong. Please try again.', matchedFabricIds: [] }])
    } finally {
      setLoading(false)
    }
  }

  // ── Computed ───────────────────────────────────────────────
  const latestAI = [...messages].reverse().find(m => m.role === 'ai' && m.matchedFabricIds?.length)
  const resultFabrics = latestAI
    ? latestAI.matchedFabricIds.map(id => allFabrics.find(f => f.id === id)).filter(Boolean)
    : []

  const activeProject = projects.find(p => p.id === activeProjectId)

  // ── Render ─────────────────────────────────────────────────
  return (
    <div style={{ display: 'flex', height: 'calc(100vh - 52px)', overflow: 'hidden' }}>

      {/* ── LEFT SIDEBAR ── */}
      <div style={{ width: 240, flexShrink: 0, borderRight: '1px solid #2a2a2a', display: 'flex', flexDirection: 'column', background: '#111' }}>
        {/* Header */}
        <div style={{ padding: '12px 14px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #1e1e1e' }}>
          <span style={{ color: '#aaa', fontSize: 12, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase' }}>Projects</span>
          <button onClick={() => { setCreatingProject(true); setTimeout(() => newProjectInputRef.current?.focus(), 50) }} style={{
            background: '#7C6DED22', border: '1px solid #7C6DED44', color: '#AFA9EC',
            borderRadius: 5, padding: '2px 8px', fontSize: 11, cursor: 'pointer',
          }}>+ New</button>
        </div>

        {/* Inline create */}
        {creatingProject && (
          <div style={{ padding: '6px 10px', borderBottom: '1px solid #1e1e1e' }}>
            <input
              ref={newProjectInputRef}
              value={newProjectName}
              onChange={e => setNewProjectName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleCreateProjectSubmit(); if (e.key === 'Escape') { setCreatingProject(false); setNewProjectName('') } }}
              placeholder="Project name…"
              style={{ width: '100%', background: '#1c1c1e', border: '1px solid #7C6DED', borderRadius: 5, padding: '5px 8px', color: '#e5e5e5', fontSize: 12, outline: 'none', boxSizing: 'border-box' }}
            />
          </div>
        )}

        {/* Project list */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {/* General */}
          <button onClick={() => selectProject(GENERAL_ID)} style={{
            display: 'block', width: '100%', textAlign: 'left', background: 'none',
            border: 'none', borderLeft: `3px solid ${activeProjectId === GENERAL_ID ? '#7C6DED' : 'transparent'}`,
            background: activeProjectId === GENERAL_ID ? '#1e1a3a' : 'transparent',
            padding: '9px 12px', cursor: 'pointer',
          }}>
            <span style={{ color: activeProjectId === GENERAL_ID ? '#AFA9EC' : '#888', fontSize: 13, fontWeight: activeProjectId === GENERAL_ID ? 600 : 400 }}>
              💬 General
            </span>
          </button>

          {projects.map(p => (
            <button key={p.id} onClick={() => selectProject(p.id)} style={{
              display: 'block', width: '100%', textAlign: 'left',
              border: 'none', borderLeft: `3px solid ${activeProjectId === p.id ? '#7C6DED' : 'transparent'}`,
              background: activeProjectId === p.id ? '#1e1a3a' : 'transparent',
              padding: '9px 12px', cursor: 'pointer',
            }}>
              <p style={{ color: activeProjectId === p.id ? '#e5e5e5' : '#bbb', fontSize: 13, margin: 0, fontWeight: activeProjectId === p.id ? 600 : 400, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {p.name}
              </p>
              <p style={{ color: '#555', fontSize: 10, margin: '2px 0 0' }}>
                {p.message_count} msgs · {timeAgo(p.updated_at)}
              </p>
            </button>
          ))}

          {projects.length === 0 && !creatingProject && (
            <p style={{ color: '#444', fontSize: 12, textAlign: 'center', padding: '20px 12px' }}>
              Create a project to keep chats organized
            </p>
          )}
        </div>
      </div>

      {/* ── CHAT ── */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', borderRight: '1px solid #2a2a2a', minWidth: 0 }}>
        {/* Project header */}
        {activeProject && (
          <div style={{ padding: '8px 16px', borderBottom: '1px solid #1e1e1e', display: 'flex', alignItems: 'center', gap: 8, background: '#0f0f10' }}>
            <span style={{ color: '#7C6DED', fontSize: 13 }}>📁</span>
            <span style={{ color: '#e5e5e5', fontSize: 13, fontWeight: 600 }}>{activeProject.name}</span>
            {activeProject.description && (
              <span style={{ color: '#666', fontSize: 12 }}>— {activeProject.description}</span>
            )}
            <span style={{ marginLeft: 'auto', color: '#555', fontSize: 11 }}>{activeProject.fabric_count} saved fabrics</span>
          </div>
        )}

        {/* Messages */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 16px' }}>
          {messages.length === 0 && (
            <div style={{ color: '#555', fontSize: 13, textAlign: 'center', marginTop: 60 }}>
              Start a conversation about fabrics…
            </div>
          )}
          {messages.map((msg, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start', marginBottom: 12 }}>
              <div style={{
                maxWidth: '78%',
                background: msg.role === 'user' ? '#2a1f5e' : '#1c1c1e',
                borderRadius: msg.role === 'user' ? '14px 14px 2px 14px' : '14px 14px 14px 2px',
                padding: '10px 14px',
              }}>
                <p style={{ color: '#e5e5e5', fontSize: 13, lineHeight: 1.6, margin: 0, whiteSpace: 'pre-wrap' }}>{msg.content}</p>
                {msg.usedKnowledge && (
                  <span style={{ display: 'inline-block', marginTop: 6, background: '#2a2200', border: '1px solid #4a3800', color: '#FAC775', borderRadius: 20, padding: '2px 8px', fontSize: 11 }}>
                    📚 Knowledge base consulted
                  </span>
                )}
                {msg.showContextForm && showContextForm && (
                  <ContextForm selections={contextSelections} onToggle={toggleContext} onSkip={() => { setCtxSkipped(true); setShowCtxForm(false) }} />
                )}
              </div>
            </div>
          ))}
          {loading && (
            <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 12 }}>
              <div style={{ background: '#1c1c1e', borderRadius: '14px 14px 14px 2px' }}><TypingIndicator /></div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Input bar */}
        <div style={{ padding: '12px 16px', borderTop: '1px solid #2a2a2a', display: 'flex', gap: 8 }}>
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), sendMessage())}
            placeholder={activeProject ? `Message ${activeProject.name}…` : 'Describe the fabric you need…'}
            style={{ flex: 1, background: '#1c1c1e', border: '1px solid #2a2a2a', borderRadius: 10, padding: '9px 14px', color: '#e5e5e5', fontSize: 13, outline: 'none' }}
          />
          <button onClick={sendMessage} disabled={loading || !input.trim()} style={{
            background: loading || !input.trim() ? '#3a3060' : '#7C6DED',
            border: 'none', borderRadius: 10, padding: '9px 18px', color: '#fff',
            fontSize: 13, fontWeight: 600, cursor: loading || !input.trim() ? 'not-allowed' : 'pointer', flexShrink: 0,
          }}>Send</button>
        </div>
      </div>

      {/* ── RESULTS ── */}
      <div style={{ width: 360, flexShrink: 0, overflowY: 'auto', padding: 16 }}>
        <h2 style={{ color: '#e5e5e5', fontSize: 15, fontWeight: 600, margin: '0 0 12px' }}>Results</h2>

        {/* Saved fabrics panel */}
        {activeProjectId && (
          <SavedFabricsPanel
            savedFabrics={savedFabrics}
            onRemove={removeFabricFromProject}
            show={showSavedFabrics}
            onToggle={() => setShowSavedFabrics(p => !p)}
          />
        )}

        {latestAI?.usedKnowledge && (
          <div style={{ background: '#2a2200', border: '1px solid #4a3800', borderRadius: 8, padding: '8px 12px', color: '#FAC775', fontSize: 12, marginBottom: 12 }}>
            📚 Knowledge base was consulted for this answer
          </div>
        )}

        {resultFabrics.length === 0 ? (
          <div style={{ color: '#555', fontSize: 13, textAlign: 'center', marginTop: 60 }}>
            Describe a fabric to see results here
          </div>
        ) : (
          resultFabrics.map((fabric, i) => (
            <div key={fabric.id} style={{ position: 'relative' }}>
              <FabricCard
                fabric={fabric}
                rank={i}
                activeProjectId={activeProjectId}
                savedFabricIds={savedFabricIds}
                onSave={id => { handleSaveClick(id) }}
                onRemove={removeFabricFromProject}
              />
              {/* Save dropdown when no active project */}
              {saveDropdownId === fabric.id && !activeProjectId && (
                <div onClick={e => e.stopPropagation()}>
                  <SaveDropdown
                    projects={projects}
                    onSelect={async pid => { setSaveDropdownId(null); await saveFabricToProject(fabric.id, pid) }}
                    onClose={() => setSaveDropdownId(null)}
                    onCreate={async name => { const p = await createProject(name); if (p?.id) { setSaveDropdownId(null); await saveFabricToProject(fabric.id, p.id) } }}
                  />
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
