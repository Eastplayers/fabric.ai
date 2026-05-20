import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

// ── Helpers ──────────────────────────────────────────────────────────────────

function initials(name = '') {
  const words = name.split(/\s+/).filter(Boolean)
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + (words[1][0] || '')).toUpperCase()
}

const CARD_COLORS = ['#7C6DED','#4F9EF5','#22c55e','#f97316','#ec4899','#14b8a6','#6366f1','#eab308']
function cardColor(name = '') {
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) & 0xffffff
  return CARD_COLORS[Math.abs(h) % CARD_COLORS.length]
}

function safeNotes(str) {
  if (!str) return {}
  try { return JSON.parse(str) } catch { return {} }
}

function CapPill({ text }) {
  return (
    <span style={{ background:'#1e1a3a', border:'1px solid #7C6DED33', color:'#AFA9EC',
      fontSize:10, padding:'2px 7px', borderRadius:20, whiteSpace:'nowrap' }}>
      {text}
    </span>
  )
}

// ── Fabric Detail Modal ───────────────────────────────────────────────────────

function FabricDetailModal({ fabric, onClose }) {
  if (!fabric) return null
  const rows = [
    ['Article No', fabric.article_no], ['Fabric Type', fabric.fabric_type],
    ['Content', fabric.content], ['Weight', fabric.weight_gsm ? fabric.weight_gsm+' gsm' : null],
    ['Width', fabric.width_inches ? fabric.width_inches+'"' : null],
    ['Construction', fabric.construction], ['Finish', fabric.finish],
    ['Dye Method', fabric.dye_method], ['Shrinkage', fabric.shrinkage],
    ['Bulk MOQ', fabric.bulk_moq_yards ? fabric.bulk_moq_yards+' yds' : null],
    ['Bulk Price', fabric.bulk_price_usd ? '$'+fabric.bulk_price_usd : null],
    ['Bulk Lead Time', fabric.bulk_lead_time],
    ['SMS MOQ', fabric.sms_moq_yards ? fabric.sms_moq_yards+' yds' : null],
    ['SMS Price', fabric.sms_price_usd ? '$'+fabric.sms_price_usd : null],
    ['SMS Lead Time', fabric.sms_lead_time], ['Certifications', fabric.certifications],
    ['Care', fabric.care_instructions], ['Notes', fabric.additional_comments],
  ].filter(([, v]) => v)

  return (
    <div onClick={onClose} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.75)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center' }}>
      <div onClick={e=>e.stopPropagation()} style={{ background:'#1c1c1e', border:'1px solid #2a2a2a', borderRadius:12, padding:24, width:480, maxHeight:'80vh', overflowY:'auto' }}>
        <div style={{ display:'flex', justifyContent:'space-between', marginBottom:16 }}>
          <div>
            <h3 style={{ color:'#e5e5e5', margin:0, fontSize:16 }}>{fabric.article_no||'Fabric'}</h3>
            <p style={{ color:'#888', fontSize:12, margin:'2px 0 0' }}>{fabric.coo} {fabric.country_flag}</p>
          </div>
          <button onClick={onClose} style={{ background:'none', border:'none', color:'#666', fontSize:20, cursor:'pointer' }}>×</button>
        </div>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'6px 16px' }}>
          {rows.map(([k,v]) => (
            <div key={k}><span style={{ color:'#555', fontSize:11 }}>{k}: </span><span style={{ color:'#ccc', fontSize:12 }}>{v}</span></div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ── Mill Detail Modal ─────────────────────────────────────────────────────────

function MillDetailModal({ mill, token, onClose }) {
  const [tab, setTab]                 = useState('overview')
  const [allFabrics, setAllFabrics]   = useState(null)
  const [selectedFabric, setSelectedFabric] = useState(null)

  // Aggregate caps + certs across all locations
  const allCaps  = [...new Set(mill.locations.flatMap(l => (l.capabilities||'').split(',').map(c=>c.trim()).filter(Boolean)))]
  const allCerts = [...new Set(mill.locations.flatMap(l => (l.certifications||'').split(',').map(c=>c.trim()).filter(Boolean)))]

  // Pull best contact from locations (Vietnamese-imported mills store it there)
  const firstLoc = mill.locations[0]
  const contactPerson = mill.contact_person || firstLoc?.contact_person || ''
  const contactEmail  = mill.contact_email  || firstLoc?.contact_email  || ''
  const contactPhone  = mill.phone          || firstLoc?.phone          || ''
  const contactAddr   = mill.address        || firstLoc?.address        || ''

  // Parse additional_notes from first location that has one
  const notes = useMemo(() => {
    for (const loc of mill.locations) {
      const n = safeNotes(loc.additional_notes)
      if (Object.keys(n).length) return n
    }
    return {}
  }, [mill])

  function loadFabrics() {
    if (allFabrics !== null) return
    setAllFabrics([])
    fetch(`/api/mills/${mill.id}/all-fabrics`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json()).then(d => setAllFabrics(Array.isArray(d) ? d : [])).catch(() => setAllFabrics([]))
  }

  const TABS = ['overview','locations','fabrics']

  return (
    <>
      <div onClick={onClose} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.75)', zIndex:200 }} />
      <div style={{ position:'fixed', top:'50%', left:'50%', transform:'translate(-50%,-50%)',
        zIndex:201, background:'#1c1c1e', border:'1px solid #2a2a2a', borderRadius:14,
        width:'90vw', maxWidth:900, maxHeight:'88vh', display:'flex', flexDirection:'column', overflow:'hidden' }}>

        <button onClick={onClose} style={{ position:'absolute', top:12, right:14, background:'none', border:'none', color:'#666', fontSize:22, cursor:'pointer', zIndex:1 }}>×</button>

        <div style={{ display:'flex', flex:1, overflow:'hidden' }}>

          {/* LEFT */}
          <div style={{ width:240, flexShrink:0, background:'#141416', borderRight:'1px solid #2a2a2a', padding:'28px 20px', overflowY:'auto' }}>
            <div style={{ width:64, height:64, borderRadius:14, background:cardColor(mill.company_name),
              display:'flex', alignItems:'center', justifyContent:'center',
              color:'#fff', fontSize:20, fontWeight:700, marginBottom:14 }}>
              {mill.initials || initials(mill.company_name)}
            </div>
            <h2 style={{ color:'#e5e5e5', fontSize:15, fontWeight:700, margin:'0 0 4px', lineHeight:1.3 }}>{mill.company_name}</h2>
            {mill.website && (
              <a href={mill.website.startsWith('http') ? mill.website : 'https://'+mill.website}
                target="_blank" rel="noreferrer"
                style={{ color:'#7C6DED', fontSize:12, display:'block', marginBottom:16, wordBreak:'break-all' }}>
                {mill.website}
              </a>
            )}
            <div style={{ fontSize:12, color:'#888', lineHeight:1.8 }}>
              {mill.country && <div>🌍 {mill.country}</div>}
              {mill.city    && <div>🏙 {mill.city}</div>}
            </div>
            <div style={{ marginTop:20, display:'flex', gap:16 }}>
              {[['Fabrics', mill.total_fabrics],['Locations', mill.locations.length]].map(([label, val]) => (
                <div key={label} style={{ textAlign:'center' }}>
                  <div style={{ color:'#e5e5e5', fontSize:18, fontWeight:700 }}>{val}</div>
                  <div style={{ color:'#666', fontSize:10 }}>{label}</div>
                </div>
              ))}
            </div>
          </div>

          {/* RIGHT */}
          <div style={{ flex:1, display:'flex', flexDirection:'column', overflow:'hidden' }}>
            {/* Tab bar */}
            <div style={{ display:'flex', borderBottom:'1px solid #2a2a2a', padding:'0 20px', background:'#141416' }}>
              {TABS.map(t => (
                <button key={t} onClick={() => { setTab(t); if (t==='fabrics') loadFabrics() }} style={{
                  background:'none', border:'none',
                  borderBottom:`2px solid ${tab===t ? '#7C6DED' : 'transparent'}`,
                  color: tab===t ? '#AFA9EC' : '#666', fontSize:13, fontWeight: tab===t ? 600 : 400,
                  padding:'12px 16px', cursor:'pointer', textTransform:'capitalize',
                }}>{t}</button>
              ))}
            </div>

            <div style={{ flex:1, overflowY:'auto', padding:20 }}>

              {/* OVERVIEW */}
              {tab==='overview' && (
                <div>
                  {/* Contact */}
                  <section style={{ marginBottom:20 }}>
                    <h4 style={{ color:'#888', fontSize:11, textTransform:'uppercase', letterSpacing:'0.06em', margin:'0 0 10px' }}>Contact</h4>
                    {(contactPerson || contactEmail || contactPhone || contactAddr) ? (
                      <div style={{ display:'grid', gridTemplateColumns:'auto 1fr', gap:'5px 12px', fontSize:12, alignItems:'start' }}>
                        {contactPerson && <><span style={{ color:'#555' }}>👤</span><span style={{ color:'#ccc' }}>{contactPerson}</span></>}
                        {contactEmail  && <><span style={{ color:'#555' }}>✉</span><a href={`mailto:${contactEmail}`} style={{ color:'#7C6DED' }}>{contactEmail}</a></>}
                        {contactPhone  && <><span style={{ color:'#555' }}>📞</span><a href={`tel:${contactPhone}`} style={{ color:'#AFA9EC' }}>{contactPhone}</a></>}
                        {contactAddr   && <><span style={{ color:'#555' }}>📍</span><span style={{ color:'#888' }}>{contactAddr}</span></>}
                      </div>
                    ) : (
                      <p style={{ color:'#444', fontSize:12 }}>No contact info on file</p>
                    )}
                  </section>

                  {/* Additional info from notes */}
                  {(notes.customers || notes.category || notes.source_type) && (
                    <section style={{ marginBottom:20 }}>
                      <h4 style={{ color:'#888', fontSize:11, textTransform:'uppercase', letterSpacing:'0.06em', margin:'0 0 10px' }}>Additional Info</h4>
                      <div style={{ display:'grid', gridTemplateColumns:'auto 1fr', gap:'5px 12px', fontSize:12 }}>
                        {notes.customers    && <><span style={{ color:'#555' }}>Customers:</span><span style={{ color:'#ccc' }}>{notes.customers}</span></>}
                        {notes.category     && <><span style={{ color:'#555' }}>Category:</span><span style={{ color:'#ccc' }}>{notes.category}</span></>}
                        {notes.source_type  && <><span style={{ color:'#555' }}>Source:</span><span style={{ color:'#ccc' }}>{notes.source_type}</span></>}
                      </div>
                    </section>
                  )}

                  {/* Capabilities */}
                  {allCaps.length > 0 && (
                    <section style={{ marginBottom:20 }}>
                      <h4 style={{ color:'#888', fontSize:11, textTransform:'uppercase', letterSpacing:'0.06em', margin:'0 0 8px' }}>Capabilities</h4>
                      <div style={{ display:'flex', flexWrap:'wrap', gap:5 }}>
                        {allCaps.map(c => <CapPill key={c} text={c} />)}
                      </div>
                    </section>
                  )}

                  {/* Certifications */}
                  {allCerts.length > 0 && (
                    <section>
                      <h4 style={{ color:'#888', fontSize:11, textTransform:'uppercase', letterSpacing:'0.06em', margin:'0 0 8px' }}>Certifications</h4>
                      <div style={{ display:'flex', flexWrap:'wrap', gap:5 }}>
                        {allCerts.map(c => (
                          <span key={c} style={{ background:'#1a2e1a', border:'1px solid #2d5a2d', color:'#5cb85c', fontSize:10, padding:'2px 7px', borderRadius:20 }}>{c}</span>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}

              {/* LOCATIONS */}
              {tab==='locations' && (
                <div>
                  {mill.locations.length===0 && <p style={{ color:'#555' }}>No locations on file</p>}
                  {mill.locations.map(loc => {
                    const locCaps  = (loc.capabilities||'').split(',').map(c=>c.trim()).filter(Boolean)
                    const locCerts = (loc.certifications||'').split(',').map(c=>c.trim()).filter(Boolean)
                    const locNotes = safeNotes(loc.additional_notes)
                    return (
                      <div key={loc.id} style={{ background:'#141416', border:'1px solid #2a2a2a', borderRadius:10, padding:16, marginBottom:12 }}>
                        <div style={{ display:'flex', justifyContent:'space-between', marginBottom:10 }}>
                          <div>
                            <p style={{ color:'#e5e5e5', fontSize:14, fontWeight:600, margin:0 }}>{loc.country_flag} {loc.coo}</p>
                            {loc.address && <p style={{ color:'#888', fontSize:12, margin:'2px 0 0' }}>{loc.address}</p>}
                          </div>
                          <span style={{ background:'#242426', color:'#888', fontSize:11, padding:'2px 8px', borderRadius:20, height:'fit-content' }}>{loc.fabric_count} fabrics</span>
                        </div>
                        {(loc.contact_person||loc.contact_email||loc.phone) && (
                          <div style={{ fontSize:12, color:'#888', marginBottom:8, lineHeight:1.7 }}>
                            {loc.contact_person && <span>👤 {loc.contact_person}</span>}
                            {loc.contact_email  && <span style={{ marginLeft:12 }}>✉ <a href={`mailto:${loc.contact_email}`} style={{ color:'#7C6DED' }}>{loc.contact_email}</a></span>}
                            {loc.phone          && <span style={{ marginLeft:12 }}>📞 {loc.phone}</span>}
                          </div>
                        )}
                        {(locNotes.customers||locNotes.category||locNotes.source_type) && (
                          <div style={{ fontSize:11, color:'#666', marginBottom:8 }}>
                            {locNotes.customers   && <span>Customers: {locNotes.customers} · </span>}
                            {locNotes.category    && <span>{locNotes.category} · </span>}
                            {locNotes.source_type && <span>{locNotes.source_type}</span>}
                          </div>
                        )}
                        <div style={{ display:'flex', gap:16, fontSize:11, flexWrap:'wrap', marginBottom:locCaps.length?8:0 }}>
                          {[['Lead', loc.lead_time_bulk],['MOQ', loc.moq_yards], ['From', loc.price_from && '$'+loc.price_from]].filter(([,v])=>v).map(([k,v])=>(
                            <span key={k} style={{ color:'#888' }}><span style={{ color:'#555' }}>{k}: </span>{v}</span>
                          ))}
                        </div>
                        {locCaps.length>0 && (
                          <div style={{ display:'flex', flexWrap:'wrap', gap:4, marginBottom:locCerts.length?6:0 }}>
                            {locCaps.map(c=><CapPill key={c} text={c} />)}
                          </div>
                        )}
                        {locCerts.length>0 && (
                          <div style={{ display:'flex', flexWrap:'wrap', gap:4 }}>
                            {locCerts.map(c=>(
                              <span key={c} style={{ background:'#1a2e1a', border:'1px solid #2d5a2d', color:'#5cb85c', fontSize:10, padding:'2px 7px', borderRadius:20 }}>{c}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              {/* FABRICS */}
              {tab==='fabrics' && (
                <div>
                  {allFabrics===null ? (
                    <p style={{ color:'#555' }}>Loading…</p>
                  ) : allFabrics.length===0 ? (
                    <p style={{ color:'#555' }}>No fabrics found for this mill</p>
                  ) : (
                    <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
                      <thead><tr style={{ borderBottom:'1px solid #2a2a2a' }}>
                        {['Article','Type','Content','GSM','Finish','COO','MOQ','Price'].map(h=>(
                          <th key={h} style={{ color:'#555', fontSize:11, fontWeight:600, textAlign:'left', padding:'4px 8px 8px', textTransform:'uppercase', letterSpacing:'0.04em' }}>{h}</th>
                        ))}
                      </tr></thead>
                      <tbody>
                        {allFabrics.map(f=>(
                          <tr key={f.id} onClick={()=>setSelectedFabric(f)}
                            style={{ borderBottom:'1px solid #1a1a1a', cursor:'pointer' }}
                            onMouseEnter={e=>e.currentTarget.style.background='#242426'}
                            onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
                            <td style={{ padding:'7px 8px', color:'#e5e5e5', fontWeight:600 }}>{f.article_no||'—'}</td>
                            <td style={{ padding:'7px 8px', color:'#aaa' }}>{f.fabric_type?.split('(')[0].trim()||'—'}</td>
                            <td style={{ padding:'7px 8px', color:'#aaa', maxWidth:120, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{f.content||'—'}</td>
                            <td style={{ padding:'7px 8px', color:'#aaa' }}>{f.weight_gsm||'—'}</td>
                            <td style={{ padding:'7px 8px', color:'#aaa' }}>{f.finish||'—'}</td>
                            <td style={{ padding:'7px 8px', color:'#aaa' }}>{f.country_flag} {f.coo}</td>
                            <td style={{ padding:'7px 8px', color:'#aaa' }}>{f.bulk_moq_yards ? f.bulk_moq_yards+' yds' : '—'}</td>
                            <td style={{ padding:'7px 8px', color:'#aaa' }}>{f.bulk_price_usd ? '$'+f.bulk_price_usd : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {selectedFabric && <FabricDetailModal fabric={selectedFabric} onClose={()=>setSelectedFabric(null)} />}
    </>
  )
}

// ── Filter Panel ──────────────────────────────────────────────────────────────

function FilterPanel({ mills, filters, onChange, onClear }) {
  // Derive filter options from data
  const allCoos  = useMemo(() => [...new Set(mills.flatMap(m=>m.locations.map(l=>l.coo)).filter(Boolean))].sort(), [mills])
  const allCaps  = useMemo(() => [...new Set(mills.flatMap(m=>m.locations.flatMap(l=>(l.capabilities||'').split(',').map(c=>c.trim()))).filter(Boolean))].sort(), [mills])
  const allCats  = useMemo(() => [...new Set(mills.flatMap(m=>m.locations.map(l=>safeNotes(l.additional_notes).category)).filter(Boolean))].sort(), [mills])
  const allSrcs  = useMemo(() => [...new Set(mills.flatMap(m=>m.locations.map(l=>safeNotes(l.additional_notes).source_type)).filter(Boolean))].sort(), [mills])

  function toggle(key, val) {
    const cur = filters[key] || []
    onChange({ ...filters, [key]: cur.includes(val) ? cur.filter(x=>x!==val) : [...cur, val] })
  }

  const sections = [
    ['coos',  'Country / COO',   allCoos],
    ['caps',  'Capabilities',    allCaps],
    ['cats',  'Category',        allCats],
    ['srcs',  'Source',          allSrcs],
  ]

  return (
    <div style={{ background:'#141416', border:'1px solid #2a2a2a', borderRadius:10, padding:'14px 18px', marginBottom:16 }}>
      <div style={{ display:'flex', flexWrap:'wrap', gap:20 }}>
        {sections.map(([key, label, opts]) => opts.length > 0 && (
          <div key={key} style={{ minWidth:140 }}>
            <p style={{ color:'#666', fontSize:11, fontWeight:600, margin:'0 0 6px', textTransform:'uppercase', letterSpacing:'0.05em' }}>{label}</p>
            <div style={{ display:'flex', flexWrap:'wrap', gap:4 }}>
              {opts.map(val => {
                const active = (filters[key]||[]).includes(val)
                return (
                  <button key={val} onClick={()=>toggle(key, val)} style={{
                    padding:'2px 9px', borderRadius:20, fontSize:11, cursor:'pointer',
                    border:`1px solid ${active ? '#7C6DED' : '#2a2a2a'}`,
                    background: active ? '#1e1a3a' : 'transparent',
                    color: active ? '#AFA9EC' : '#666', transition:'all 0.12s',
                  }}>{val}</button>
                )
              })}
            </div>
          </div>
        ))}

        {/* Has fabrics toggle */}
        <div style={{ minWidth:120 }}>
          <p style={{ color:'#666', fontSize:11, fontWeight:600, margin:'0 0 6px', textTransform:'uppercase', letterSpacing:'0.05em' }}>Has Fabrics</p>
          <button onClick={()=>onChange({...filters, hasFabrics: !filters.hasFabrics})} style={{
            padding:'2px 9px', borderRadius:20, fontSize:11, cursor:'pointer',
            border:`1px solid ${filters.hasFabrics ? '#7C6DED' : '#2a2a2a'}`,
            background: filters.hasFabrics ? '#1e1a3a' : 'transparent',
            color: filters.hasFabrics ? '#AFA9EC' : '#666',
          }}>Only mills with fabrics</button>
        </div>
      </div>

      <button onClick={onClear} style={{ marginTop:10, background:'none', border:'none', color:'#555', fontSize:12, cursor:'pointer', padding:0 }}>
        Clear all filters
      </button>
    </div>
  )
}

// ── Grid Card ─────────────────────────────────────────────────────────────────

function GridCard({ mill, onDetail }) {
  const caps     = [...new Set(mill.locations.flatMap(l=>(l.capabilities||'').split(',').map(c=>c.trim()).filter(Boolean)))]
  const countries = [...new Set(mill.locations.map(l=>`${l.country_flag||''} ${l.coo||''}`.trim()).filter(Boolean))]
  const contact  = mill.contact_person || mill.locations.find(l=>l.contact_person)?.contact_person || ''
  const email    = mill.contact_email  || mill.locations.find(l=>l.contact_email)?.contact_email  || ''
  const color    = cardColor(mill.company_name)

  return (
    <div style={{ background:'#1c1c1e', border:'1px solid #2a2a2a', borderRadius:12, padding:16, display:'flex', flexDirection:'column', gap:10 }}>
      {/* Initials */}
      <div style={{ display:'flex', alignItems:'center', gap:10 }}>
        <div style={{ width:48, height:48, borderRadius:12, background:color, flexShrink:0,
          display:'flex', alignItems:'center', justifyContent:'center',
          color:'#fff', fontSize:16, fontWeight:700 }}>
          {mill.initials || initials(mill.company_name)}
        </div>
        <div style={{ minWidth:0 }}>
          <p style={{ color:'#e5e5e5', fontWeight:600, fontSize:13, margin:0, lineHeight:1.3,
            overflow:'hidden', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical' }}>
            {mill.company_name}
          </p>
        </div>
      </div>

      {/* Countries */}
      <div style={{ display:'flex', flexWrap:'wrap', gap:4 }}>
        {countries.slice(0, 3).map(c=>(
          <span key={c} style={{ background:'#242426', border:'1px solid #3a3a3a', color:'#aaa', fontSize:11, padding:'1px 7px', borderRadius:20 }}>{c}</span>
        ))}
      </div>

      {/* Capability tags */}
      {caps.length > 0 && (
        <div style={{ display:'flex', flexWrap:'wrap', gap:4 }}>
          {caps.slice(0, 2).map(c=><CapPill key={c} text={c} />)}
          {caps.length > 2 && <CapPill text={`+${caps.length-2} more`} />}
        </div>
      )}

      {/* Stats */}
      <div style={{ display:'flex', gap:16, fontSize:11 }}>
        <span style={{ color:'#888' }}><span style={{ color:'#e5e5e5', fontWeight:600 }}>{mill.total_fabrics}</span> fabrics</span>
        <span style={{ color:'#888' }}><span style={{ color:'#e5e5e5', fontWeight:600 }}>{mill.locations.length}</span> location{mill.locations.length!==1?'s':''}</span>
      </div>

      {/* Contact */}
      {(contact || email) && (
        <div style={{ fontSize:11, color:'#666', lineHeight:1.6 }}>
          {contact && <div>👤 {contact}</div>}
          {email   && <div>✉ <span style={{ color:'#7C6DED' }}>{email.length>28 ? email.slice(0,26)+'…' : email}</span></div>}
        </div>
      )}

      <button onClick={onDetail} style={{ marginTop:'auto', background:'#7C6DED22', border:'1px solid #7C6DED44', color:'#AFA9EC',
        borderRadius:8, padding:'7px 0', fontSize:12, cursor:'pointer', width:'100%' }}>
        View Details ↗
      </button>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

const EMPTY_FILTERS = { coos:[], caps:[], cats:[], srcs:[], hasFabrics:false }

export default function MillsPage() {
  const { token }  = useAuth()
  const navigate   = useNavigate()

  const [mills, setMills]           = useState([])
  const [search, setSearch]         = useState('')
  const [loading, setLoading]       = useState(true)
  const [view, setView]             = useState('list')      // 'list' | 'grid'
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filters, setFilters]       = useState(EMPTY_FILTERS)
  const [detailMill, setDetailMill] = useState(null)

  useEffect(() => {
    fetch('/api/mills', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => setMills(Array.isArray(d) ? d : []))
      .catch(() => setMills([]))
      .finally(() => setLoading(false))
  }, [token])

  // Count active filters
  const activeFilterCount = useMemo(() => {
    return (filters.coos?.length||0)+(filters.caps?.length||0)+
           (filters.cats?.length||0)+(filters.srcs?.length||0)+
           (filters.hasFabrics?1:0)
  }, [filters])

  // Apply search + filters
  const filtered = useMemo(() => {
    return mills.filter(m => {
      const q = search.toLowerCase()
      if (q && !m.company_name?.toLowerCase().includes(q) &&
          !m.locations?.some(l => l.coo?.toLowerCase().includes(q) ||
                                  l.capabilities?.toLowerCase().includes(q) ||
                                  l.contact_person?.toLowerCase().includes(q)))
        return false

      if (filters.hasFabrics && m.total_fabrics === 0) return false

      if (filters.coos?.length) {
        if (!m.locations.some(l => filters.coos.includes(l.coo))) return false
      }
      if (filters.caps?.length) {
        const millCaps = m.locations.flatMap(l=>(l.capabilities||'').split(',').map(c=>c.trim()).filter(Boolean))
        if (!filters.caps.some(c => millCaps.includes(c))) return false
      }
      if (filters.cats?.length) {
        const millCats = m.locations.map(l=>safeNotes(l.additional_notes).category).filter(Boolean)
        if (!filters.cats.some(c => millCats.includes(c))) return false
      }
      if (filters.srcs?.length) {
        const millSrcs = m.locations.map(l=>safeNotes(l.additional_notes).source_type).filter(Boolean)
        if (!filters.srcs.some(s => millSrcs.includes(s))) return false
      }
      return true
    })
  }, [mills, search, filters])

  if (loading) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:'calc(100vh - 52px)', color:'#555' }}>
      Loading mills…
    </div>
  )

  return (
    <div style={{ padding:24, maxWidth:1100, margin:'0 auto' }}>

      {/* ── TOP BAR ── */}
      <div style={{ display:'flex', gap:8, marginBottom:12, alignItems:'center' }}>
        <input
          value={search} onChange={e=>setSearch(e.target.value)}
          placeholder="Search by company, country, capability…"
          style={{ flex:1, background:'#1c1c1e', border:'1px solid #2a2a2a', borderRadius:10,
            padding:'9px 16px', color:'#e5e5e5', fontSize:14, outline:'none' }}
        />

        {/* View toggle */}
        <div style={{ display:'flex', background:'#1c1c1e', border:'1px solid #2a2a2a', borderRadius:8, overflow:'hidden' }}>
          {[['list','☰ List'],['grid','⊞ Grid'],['map','🗺 Map']].map(([v,label])=>(
            <button key={v} onClick={()=>v!=='map' && setView(v)} style={{
              padding:'8px 12px', border:'none', borderRight:'1px solid #2a2a2a',
              background: view===v ? '#7C6DED22' : 'transparent',
              color: v==='map' ? '#444' : view===v ? '#AFA9EC' : '#888',
              fontSize:12, cursor: v==='map' ? 'not-allowed' : 'pointer',
            }} title={v==='map' ? 'Map view (coming soon)' : undefined}>{label}</button>
          ))}
        </div>

        {/* Filters button */}
        <button onClick={()=>setFiltersOpen(o=>!o)} style={{
          padding:'8px 14px', borderRadius:8, border:`1px solid ${filtersOpen||activeFilterCount ? '#7C6DED' : '#2a2a2a'}`,
          background: filtersOpen ? '#1e1a3a' : 'transparent', color: activeFilterCount ? '#AFA9EC' : '#888',
          fontSize:12, cursor:'pointer', display:'flex', gap:6, alignItems:'center',
        }}>
          ⚙ Filters
          {activeFilterCount > 0 && (
            <span style={{ background:'#7C6DED', color:'#fff', borderRadius:20, padding:'0 6px', fontSize:10, fontWeight:700 }}>{activeFilterCount}</span>
          )}
        </button>
      </div>

      {/* ── FILTER PANEL ── */}
      {filtersOpen && (
        <FilterPanel
          mills={mills}
          filters={filters}
          onChange={setFilters}
          onClear={()=>setFilters(EMPTY_FILTERS)}
        />
      )}

      {/* Results count */}
      <p style={{ color:'#555', fontSize:12, margin:'0 0 12px' }}>
        {filtered.length} mill{filtered.length!==1?'s':''}{activeFilterCount ? ' (filtered)' : ''}
      </p>

      {filtered.length===0 && (
        <p style={{ color:'#555', textAlign:'center', marginTop:60 }}>No mills found</p>
      )}

      {/* ── GRID VIEW ── */}
      {view==='grid' && (
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(270px, 1fr))', gap:16 }}>
          {filtered.map(mill => (
            <GridCard key={mill.id} mill={mill} onDetail={()=>setDetailMill(mill)} />
          ))}
        </div>
      )}

      {/* ── LIST VIEW ── */}
      {view==='list' && filtered.map(mill => {
        const countries = [...new Set(mill.locations.map(l=>`${l.country_flag||''} ${l.coo||''}`.trim()))]
        return (
          <div key={mill.id} style={{ background:'#1c1c1e', border:'1px solid #2a2a2a', borderRadius:12, marginBottom:12, overflow:'hidden' }}>
            {/* Header → opens modal */}
            <div onClick={()=>setDetailMill(mill)}
              style={{ display:'flex', alignItems:'center', gap:12, padding:'14px 18px', cursor:'pointer', userSelect:'none' }}>
              <div style={{ width:36, height:36, borderRadius:8, background:cardColor(mill.company_name), flexShrink:0,
                display:'flex', alignItems:'center', justifyContent:'center', color:'#fff', fontSize:12, fontWeight:700 }}>
                {mill.initials || initials(mill.company_name)}
              </div>
              <div style={{ flex:1, minWidth:0 }}>
                <p style={{ color:'#e5e5e5', fontWeight:600, fontSize:14, margin:0 }}>{mill.company_name}</p>
                <div style={{ display:'flex', gap:5, flexWrap:'wrap', marginTop:4 }}>
                  {countries.map(c=>(
                    <span key={c} style={{ background:'#242426', border:'1px solid #3a3a3a', color:'#aaa', fontSize:11, padding:'1px 7px', borderRadius:20 }}>{c}</span>
                  ))}
                </div>
              </div>
              <span style={{ color:'#666', fontSize:12, flexShrink:0 }}>{mill.total_fabrics} fabrics</span>
              <span style={{ color:'#555', fontSize:12 }}>↗</span>
            </div>

            {/* Location rows */}
            {mill.locations.map(loc => {
              const locCaps = (loc.capabilities||'').split(',').map(c=>c.trim()).filter(Boolean)
              const shown   = locCaps.slice(0, 3)
              const extra   = locCaps.length - 3
              return (
                <div key={loc.id} style={{ borderTop:'1px solid #2a2a2a', padding:'11px 18px 11px 66px',
                  display:'grid', gridTemplateColumns:'180px 1fr auto', gap:'0 16px', alignItems:'center' }}>
                  {/* Left: flag + COO + contact */}
                  <div>
                    <p style={{ color:'#e5e5e5', fontSize:13, fontWeight:500, margin:'0 0 2px' }}>
                      {loc.country_flag} {loc.coo}
                    </p>
                    {loc.contact_person && <p style={{ color:'#666', fontSize:11, margin:'0 0 1px' }}>👤 {loc.contact_person.split(',')[0]}</p>}
                    {loc.contact_email  && <p style={{ color:'#7C6DED', fontSize:11, margin:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', maxWidth:170 }}>{loc.contact_email}</p>}
                  </div>

                  {/* Middle: caps + stats */}
                  <div>
                    {shown.length>0 && (
                      <div style={{ display:'flex', flexWrap:'wrap', gap:4, marginBottom:5 }}>
                        {shown.map(c=><CapPill key={c} text={c} />)}
                        {extra>0 && <CapPill text={`+${extra} more`} />}
                      </div>
                    )}
                    <div style={{ display:'flex', gap:12, fontSize:11, flexWrap:'wrap' }}>
                      {[['Lead', loc.lead_time_bulk], ['MOQ', loc.moq_yards], ['From', loc.price_from && '$'+loc.price_from]].filter(([,v])=>v).map(([k,v])=>(
                        <span key={k} style={{ color:'#888' }}><span style={{ color:'#555' }}>{k}: </span>{v}</span>
                      ))}
                    </div>
                  </div>

                  {/* Right: badge + button */}
                  <div style={{ display:'flex', flexDirection:'column', alignItems:'flex-end', gap:5 }}>
                    <span style={{ background:'#242426', color:'#888', fontSize:11, padding:'2px 8px', borderRadius:20 }}>{loc.fabric_count} fabrics</span>
                    <button onClick={e=>{e.stopPropagation(); navigate(`/fabrics?locationId=${loc.id}`)}}
                      style={{ background:'transparent', border:'1px solid #2a2a2a', color:'#AFA9EC', fontSize:11, padding:'3px 8px', borderRadius:6, cursor:'pointer' }}>
                      View →
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )
      })}

      {/* Detail modal */}
      {detailMill && (
        <MillDetailModal mill={detailMill} token={token} onClose={()=>setDetailMill(null)} />
      )}
    </div>
  )
}
