import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'

const FIBER_OPTIONS = ['Nylon', 'Polyester', 'Cotton', 'Merino', 'Spandex']
const TYPE_OPTIONS  = ['Knit', 'Woven', 'Non-woven']

function FabricDetailModal({ fabric, onClose }) {
  if (!fabric) return null

  const typeColor = fabric.fabric_type?.toLowerCase().includes('knit') ? '#16a34a'
    : fabric.fabric_type?.toLowerCase().includes('woven') ? '#1d4ed8' : '#555'

  const fields = [
    ['Article No', fabric.article_no],
    ['Fabric Type', fabric.fabric_type],
    ['Content', fabric.content],
    ['Weight (GSM)', fabric.weight_gsm],
    ['Width (in)', fabric.width_inches],
    ['Construction', fabric.construction],
    ['Finish', fabric.finish],
    ['Shrinkage', fabric.shrinkage],
    ['Dye Method', fabric.dye_method],
    ['Bulk MOQ (yds)', fabric.bulk_moq_yards],
    ['Bulk Price (USD)', fabric.bulk_price_usd ? '$' + fabric.bulk_price_usd : ''],
    ['Bulk Lead Time', fabric.bulk_lead_time],
    ['SMS MOQ (yds)', fabric.sms_moq_yards],
    ['SMS Price (USD)', fabric.sms_price_usd ? '$' + fabric.sms_price_usd : ''],
    ['SMS Lead Time', fabric.sms_lead_time],
    ['SMS Upcharge', fabric.sms_upcharge ? fabric.sms_upcharge + '%' : ''],
    ['Certifications', fabric.certifications],
    ['Care Instructions', fabric.care_instructions],
    ['COO', fabric.coo],
    ['Mill', fabric.company_name],
    ['Notes', fabric.additional_comments],
  ]

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#1c1c1e', border: '1px solid #2a2a2a', borderRadius: 14, width: '100%', maxWidth: 560, maxHeight: '85vh', overflowY: 'auto', padding: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h2 style={{ color: '#e5e5e5', margin: 0, fontSize: 17 }}>{fabric.article_no || 'Fabric Detail'}</h2>
            <span style={{ background: typeColor + '22', color: typeColor, fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>
              {fabric.fabric_type}
            </span>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#888', fontSize: 20, cursor: 'pointer' }}>✕</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px' }}>
          {fields.filter(([, v]) => v).map(([k, v]) => (
            <div key={k}>
              <p style={{ color: '#666', fontSize: 11, margin: '0 0 2px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{k}</p>
              <p style={{ color: '#e5e5e5', fontSize: 13, margin: 0 }}>{v}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function FabricCard({ fabric, onClick }) {
  const typeColor = fabric.fabric_type?.toLowerCase().includes('knit') ? '#16a34a'
    : fabric.fabric_type?.toLowerCase().includes('woven') ? '#1d4ed8' : '#555'
  return (
    <div onClick={onClick} style={{ background: '#1c1c1e', border: '1px solid #2a2a2a', borderRadius: 10, padding: 14, cursor: 'pointer', transition: 'border-color 0.15s' }}
      onMouseEnter={e => e.currentTarget.style.borderColor = '#7C6DED'}
      onMouseLeave={e => e.currentTarget.style.borderColor = '#2a2a2a'}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <span style={{ color: '#e5e5e5', fontWeight: 600, fontSize: 13 }}>{fabric.article_no}</span>
        <span style={{ background: typeColor + '22', color: typeColor, fontSize: 10, padding: '2px 7px', borderRadius: 4, fontWeight: 600 }}>
          {fabric.fabric_type?.split('(')[0].trim()}
        </span>
      </div>
      <p style={{ color: '#888', fontSize: 12, margin: '0 0 8px' }}>{fabric.company_name} · {fabric.country_flag} {fabric.coo}</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '3px 10px', fontSize: 11 }}>
        {[['Content', fabric.content], ['GSM', fabric.weight_gsm], ['MOQ', fabric.bulk_moq_yards && fabric.bulk_moq_yards + ' yds'], ['Price', fabric.bulk_price_usd && '$' + fabric.bulk_price_usd]].map(([k, v]) => v && (
          <div key={k} style={{ display: 'flex', gap: 4 }}>
            <span style={{ color: '#555' }}>{k}:</span>
            <span style={{ color: '#ccc' }}>{v}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function FabricsPage() {
  const { token } = useAuth()
  const [fabrics, setFabrics]       = useState([])
  const [loading, setLoading]       = useState(true)
  const [error, setError]           = useState(null)
  const [view, setView]             = useState('table')
  const [selected, setSelected]     = useState(null)
  const [types, setTypes]           = useState([])
  const [fibers, setFibers]         = useState([])
  const [minGsm, setMinGsm]         = useState('')
  const [maxGsm, setMaxGsm]         = useState('')
  const [maxMoq, setMaxMoq]         = useState('')
  const [cooFilter, setCooFilter]   = useState([])
  const [certFilter, setCertFilter] = useState([])
  const [allCoo, setAllCoo]         = useState([])
  const [allCerts, setAllCerts]     = useState([])

  // Populate filter options from all fabrics (runs once on mount)
  useEffect(() => {
    fetch('/api/fabrics', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(data => {
        const rows = Array.isArray(data) ? data : (Array.isArray(data?.fabrics) ? data.fabrics : [])
        const cooSet  = new Set(rows.map(f => f.coo).filter(Boolean))
        const certSet = new Set(rows.flatMap(f => (f.certifications || '').split(',').map(c => c.trim())).filter(Boolean))
        setAllCoo([...cooSet])
        setAllCerts([...certSet])
      })
      .catch(err => console.warn('[FabricsPage] filter options fetch failed:', err.message))
  }, [token])

  const fetchFabrics = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (types[0])      params.set('type',   types.join(','))
      if (fibers[0])     params.set('fiber',  fibers.join(','))
      if (cooFilter[0])  params.set('coo',    cooFilter.join(','))
      if (certFilter[0]) params.set('cert',   certFilter.join(','))
      if (maxMoq)        params.set('maxMoq', maxMoq)
      if (minGsm)        params.set('minGsm', minGsm)
      if (maxGsm)        params.set('maxGsm', maxGsm)

      console.log('[FabricsPage] fetching /api/fabrics?' + params.toString())

      const res = await fetch(`/api/fabrics?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      })

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
        throw new Error(errBody.error || `HTTP ${res.status}`)
      }

      const data = await res.json()
      console.log('[FabricsPage] response:', Array.isArray(data) ? `${data.length} fabrics` : data)

      // Support both plain array [] and wrapped { fabrics: [], total: N }
      const rows = Array.isArray(data) ? data : (Array.isArray(data?.fabrics) ? data.fabrics : [])
      setFabrics(rows)
    } catch (err) {
      console.error('[FabricsPage] fetch error:', err.message)
      setError(err.message)
      setFabrics([])
    } finally {
      setLoading(false)
    }
  }, [token, types, fibers, cooFilter, certFilter, maxMoq, minGsm, maxGsm])

  useEffect(() => { fetchFabrics() }, [fetchFabrics])

  function toggle(arr, setArr, val) {
    setArr(prev => prev.includes(val) ? prev.filter(x => x !== val) : [...prev, val])
  }

  function clearAll() {
    setTypes([]); setFibers([]); setMinGsm(''); setMaxGsm(''); setMaxMoq(''); setCooFilter([]); setCertFilter([])
  }

  const Check = ({ checked, label, onChange }) => (
    <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', marginBottom: 5 }}>
      <input type="checkbox" checked={checked} onChange={onChange} style={{ accentColor: '#7C6DED' }} />
      <span style={{ color: '#ccc', fontSize: 12 }}>{label}</span>
    </label>
  )

  return (
    <div style={{ display: 'flex', height: 'calc(100vh - 52px)', overflow: 'hidden' }}>
      {/* Left filter panel */}
      <div style={{ width: 190, flexShrink: 0, borderRight: '1px solid #2a2a2a', overflowY: 'auto', padding: '16px 14px' }}>
        <p style={{ color: '#888', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 10px' }}>Fabric Type</p>
        {TYPE_OPTIONS.map(t => (
          <Check key={t} checked={types.includes(t)} label={t} onChange={() => toggle(types, setTypes, t)} />
        ))}

        <p style={{ color: '#888', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '14px 0 10px' }}>Fiber Content</p>
        {FIBER_OPTIONS.map(f => (
          <Check key={f} checked={fibers.includes(f)} label={f} onChange={() => toggle(fibers, setFibers, f)} />
        ))}

        <p style={{ color: '#888', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '14px 0 10px' }}>Weight (GSM)</p>
        <div style={{ display: 'flex', gap: 6 }}>
          <input value={minGsm} onChange={e => setMinGsm(e.target.value)} placeholder="Min" style={{ ...miniInput, width: '50%' }} />
          <input value={maxGsm} onChange={e => setMaxGsm(e.target.value)} placeholder="Max" style={{ ...miniInput, width: '50%' }} />
        </div>

        {allCoo.length > 0 && (<>
          <p style={{ color: '#888', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '14px 0 10px' }}>COO</p>
          {allCoo.map(c => (
            <Check key={c} checked={cooFilter.includes(c)} label={c} onChange={() => toggle(cooFilter, setCooFilter, c)} />
          ))}
        </>)}

        {allCerts.length > 0 && (<>
          <p style={{ color: '#888', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '14px 0 10px' }}>Certifications</p>
          {allCerts.map(c => (
            <Check key={c} checked={certFilter.includes(c)} label={c} onChange={() => toggle(certFilter, setCertFilter, c)} />
          ))}
        </>)}

        <p style={{ color: '#888', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '14px 0 10px' }}>Max MOQ (yds)</p>
        <input value={maxMoq} onChange={e => setMaxMoq(e.target.value)} placeholder="e.g. 1000" style={miniInput} />

        <button onClick={clearAll} style={{ color: '#7C6DED', fontSize: 12, background: 'none', border: 'none', cursor: 'pointer', padding: 0, marginTop: 16 }}>
          Clear all filters
        </button>
      </div>

      {/* Right content */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 20 }}>
        {error && (
          <div style={{ background: '#2a1515', border: '1px solid #7f1d1d', borderRadius: 8, padding: '10px 14px', marginBottom: 16, color: '#fca5a5', fontSize: 13 }}>
            ⚠ Failed to load fabrics: {error}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h2 style={{ color: '#e5e5e5', fontSize: 15, fontWeight: 600, margin: 0 }}>
            {loading ? 'Loading…' : `${fabrics.length} fabrics found`}
          </h2>
          <div style={{ display: 'flex', gap: 4 }}>
            {['table', 'card'].map(v => (
              <button key={v} onClick={() => setView(v)} style={{
                padding: '4px 12px', borderRadius: 6, fontSize: 12, cursor: 'pointer',
                background: view === v ? '#1e1a3a' : 'transparent',
                border: `1px solid ${view === v ? '#7C6DED' : '#2a2a2a'}`,
                color: view === v ? '#AFA9EC' : '#888',
              }}>
                {v === 'table' ? '☰ Table' : '⊞ Cards'}
              </button>
            ))}
          </div>
        </div>

        {view === 'table' ? (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #2a2a2a' }}>
                  {['Article', 'Mill', 'COO', 'Type', 'Content', 'GSM', 'Finish', 'MOQ', 'Price', 'Certs'].map(h => (
                    <th key={h} style={{ color: '#666', padding: '6px 10px', textAlign: 'left', fontWeight: 500, whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fabrics.map((f, i) => (
                  <tr key={f.id} onClick={() => setSelected(f)} style={{
                    background: i % 2 === 0 ? 'transparent' : '#1c1c1e',
                    cursor: 'pointer',
                    transition: 'background 0.1s',
                  }}
                    onMouseEnter={e => e.currentTarget.style.background = '#1e1a3a'}
                    onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? 'transparent' : '#1c1c1e'}
                  >
                    {[f.article_no, f.company_name, `${f.country_flag||''} ${f.coo||''}`.trim(), f.fabric_type, f.content, f.weight_gsm, f.finish, f.bulk_moq_yards, f.bulk_price_usd && `$${f.bulk_price_usd}`, f.certifications].map((v, ci) => (
                      <td key={ci} style={{ color: '#ccc', padding: '7px 10px', whiteSpace: 'nowrap', maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' }}>{v || '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {fabrics.length === 0 && !loading && (
              <p style={{ color: '#555', textAlign: 'center', marginTop: 40 }}>No fabrics match the current filters</p>
            )}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {fabrics.map(f => <FabricCard key={f.id} fabric={f} onClick={() => setSelected(f)} />)}
          </div>
        )}
      </div>

      {selected && <FabricDetailModal fabric={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

const miniInput = {
  background: '#111111',
  border: '1px solid #2a2a2a',
  borderRadius: 6,
  padding: '5px 8px',
  color: '#e5e5e5',
  fontSize: 12,
  outline: 'none',
  width: '100%',
}
