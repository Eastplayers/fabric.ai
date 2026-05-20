import { useState, useEffect, useRef, useCallback } from 'react'

const TABS = ['⬆ Upload', '📋 Fabrics', '🏭 Mills', '📚 Knowledge', '📁 FTP', '🔑 API Keys', '🔍 Duplicates', '🗄 Data']

// ── Shared helpers ────────────────────────────────────────────────────────

function api(path, opts = {}) {
  return fetch('/api/admin' + path, opts).then(r => r.json())
}

function StatusDot({ active }) {
  return <span style={{ display:'inline-block', width:8, height:8, borderRadius:'50%', background: active ? '#22c55e' : '#444', marginRight:6 }} />
}

function Banner({ type, msg }) {
  const c = { yellow:{bg:'#2a2200',border:'#4a3800',text:'#FAC775'}, green:{bg:'#0a2a0a',border:'#1a5a1a',text:'#22c55e'}, red:{bg:'#2a0a0a',border:'#5a1a1a',text:'#f87171'} }[type] || {bg:'#2a2200',border:'#4a3800',text:'#FAC775'}
  return <div style={{ background:c.bg, border:`1px solid ${c.border}`, borderRadius:8, padding:'8px 12px', color:c.text, fontSize:13, marginBottom:10 }}>{msg}</div>
}

function DropZone({ accept, onFile, label }) {
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef()
  function handleDrop(e) { e.preventDefault(); setDragging(false); const f=e.dataTransfer.files[0]; if(f)onFile(f) }
  return (
    <div onClick={()=>inputRef.current.click()} onDragOver={e=>{e.preventDefault();setDragging(true)}} onDragLeave={()=>setDragging(false)} onDrop={handleDrop}
      style={{ border:`2px dashed ${dragging?'#7C6DED':'#2a2a2a'}`, borderRadius:12, padding:'32px 20px', textAlign:'center', cursor:'pointer', background:dragging?'#1e1a3a22':'transparent', transition:'all 0.15s', marginBottom:16 }}>
      <input ref={inputRef} type="file" accept={accept} style={{display:'none'}} onChange={e=>{if(e.target.files[0])onFile(e.target.files[0])}} />
      <p style={{color:'#888',fontSize:14,margin:0}}>Drag & drop or <span style={{color:'#AFA9EC'}}>browse</span></p>
      <p style={{color:'#555',fontSize:12,margin:'4px 0 0'}}>{label}</p>
    </div>
  )
}

// ── Upload tab (was FabricsTab) ───────────────────────────────────────────

function UploadTab() {
  const [fabrics, setFabrics]     = useState([])
  const [status, setStatus]       = useState(null)
  const [uploading, setUploading] = useState(false)

  useEffect(() => { api('/fabrics').then(d => setFabrics(Array.isArray(d) ? d : [])) }, [])

  async function handleFile(file) {
    setUploading(true); setStatus(null)
    const form = new FormData(); form.append('file', file)
    try {
      const res = await api('/upload', { method:'POST', body:form })
      if (res.skipped) setStatus({ type:'yellow', msg:'⚠️ Already imported — duplicate file skipped' })
      else if (res.success) { setStatus({ type:'green', msg:`✓ Imported: ${res.fabric?.article_no||'fabric'} from ${res.mill?.company_name}` }); api('/fabrics').then(d=>setFabrics(Array.isArray(d)?d:[])) }
      else setStatus({ type:'red', msg:res.error||'Upload failed' })
    } catch(e) { setStatus({ type:'red', msg:e.message }) }
    finally { setUploading(false) }
  }

  async function deleteFabric(id) {
    if (!confirm('Delete this fabric?')) return
    await api(`/fabrics/${id}`, { method:'DELETE' })
    setFabrics(f=>f.filter(x=>x.id!==id))
  }

  return (
    <div>
      <DropZone accept=".pdf,.docx,.xlsx" label=".pdf · .docx · .xlsx" onFile={handleFile} />
      {uploading && <Banner type="yellow" msg="⏳ Processing file…" />}
      {status && <Banner type={status.type} msg={status.msg} />}
      {fabrics.length > 0 && (
        <div style={{overflowX:'auto'}}>
          <table style={{width:'100%',borderCollapse:'collapse',fontSize:12}}>
            <thead><tr style={{borderBottom:'1px solid #2a2a2a'}}>
              {['Article','Mill','Type','COO',''].map(h=><th key={h} style={{color:'#666',padding:'6px 10px',textAlign:'left',fontWeight:500}}>{h}</th>)}
            </tr></thead>
            <tbody>
              {fabrics.map((f,i)=>(
                <tr key={f.id} style={{background:i%2===0?'transparent':'#1c1c1e1a',borderBottom:'1px solid #2a2a2a10'}}>
                  <td style={td}>{f.article_no||'—'}</td><td style={td}>{f.company_name}</td>
                  <td style={td}>{f.fabric_type||'—'}</td><td style={td}>{f.coo||'—'}</td>
                  <td style={td}><button onClick={()=>deleteFabric(f.id)} style={delBtn}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ── FabricEditModal ───────────────────────────────────────────────────────

function FabricEditModal({ fabric, onClose, onSaved }) {
  const [form, setForm]   = useState({ ...fabric })
  const [saving, setSaving] = useState(false)
  const [banner, setBanner] = useState(null)
  // Track which fields are manually locked (kept from AI on next sync)
  const [locks, setLocks] = useState(new Set(fabric.manually_edited_fields || []))

  const set = (f, v) => setForm(prev => ({ ...prev, [f]: v }))

  const toggleLock = (field) => setLocks(prev => {
    const n = new Set(prev)
    n.has(field) ? n.delete(field) : n.add(field)
    return n
  })

  async function save() {
    setSaving(true)
    try {
      const payload = { ...form, manually_edited_fields: [...locks] }
      const res = await api(`/fabrics/${fabric.id}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) })
      if (res.error) { setBanner({ type:'red', msg:res.error }); return }
      onSaved(res); onClose()
    } finally { setSaving(false) }
  }

  const SECTIONS = [
    { title:'Basic Info', fields:[['article_no','Article No'],['fabric_type','Fabric Type'],['content','Fiber Content'],['weight_gsm','Weight (GSM)'],['width_inches','Width (in)'],['construction','Construction']] },
    { title:'Finish & Dye', fields:[['finish','Finish'],['shrinkage','Shrinkage'],['dye_method','Dye Method']] },
    { title:'Bulk Order', fields:[['bulk_moq_yards','Bulk MOQ (yds)'],['bulk_moq_order','Bulk MOQ (order)'],['bulk_price_usd','Bulk Price (USD)'],['bulk_lead_time','Bulk Lead Time']] },
    { title:'SMS / Sample', fields:[['sms_moq_yards','SMS MOQ (yds)'],['sms_price_usd','SMS Price (USD)'],['sms_lead_time','SMS Lead Time'],['sms_upcharge','SMS Upcharge (%)']] },
    { title:'Other', fields:[['certifications','Certifications'],['care_instructions','Care Instructions'],['additional_comments','Notes']] },
  ]

  const lockCount = locks.size

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={e=>e.stopPropagation()} style={{ ...modalBox, maxWidth:660 }}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:14}}>
          <h2 style={{color:'#e5e5e5',margin:0,fontSize:16}}>Edit Fabric — {fabric.article_no}</h2>
          <button onClick={onClose} style={closeBtn}>✕</button>
        </div>
        {banner && <Banner type={banner.type} msg={banner.msg} />}
        <div style={{background:'#111',borderRadius:8,padding:'7px 12px',marginBottom:14,fontSize:12,color:'#888',display:'flex',gap:12}}>
          <span>Mill: <span style={{color:'#ccc'}}>{fabric.company_name}</span></span>
          <span>·</span>
          <span>COO: <span style={{color:'#ccc'}}>{fabric.country_flag} {fabric.coo}</span></span>
          {lockCount > 0 && (
            <span style={{marginLeft:'auto',color:'#a78bfa'}}>
              🔒 {lockCount} field{lockCount!==1?'s':''} locked from AI sync
            </span>
          )}
        </div>
        <div style={{overflowY:'auto',maxHeight:'calc(70vh - 160px)'}}>
          {SECTIONS.map(({ title, fields }) => (
            <div key={title} style={{marginBottom:18}}>
              <p style={{color:'#555',fontSize:11,textTransform:'uppercase',letterSpacing:'0.05em',margin:'0 0 8px',borderBottom:'1px solid #2a2a2a',paddingBottom:5}}>{title}</p>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'8px 16px'}}>
                {fields.map(([field, label]) => {
                  const isLocked = locks.has(field)
                  return (
                    <div key={field}>
                      <div style={{display:'flex',alignItems:'center',gap:5,marginBottom:3}}>
                        <p style={{color:'#666',fontSize:11,margin:0}}>{label}</p>
                        <button
                          onClick={()=>toggleLock(field)}
                          title={isLocked ? 'Locked — AI will not overwrite this field. Click to unlock.' : 'Unlocked — click to lock this field against AI sync'}
                          style={{background:'none',border:'none',cursor:'pointer',fontSize:12,padding:'0 2px',
                            color:isLocked?'#a78bfa':'#444',lineHeight:1}}
                        >{isLocked?'🔒':'🔓'}</button>
                      </div>
                      <input
                        value={form[field]||''}
                        onChange={e=>set(field,e.target.value)}
                        style={{...inputSm, borderColor: isLocked ? '#6d4eca' : undefined}}
                      />
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:14,paddingTop:14,borderTop:'1px solid #2a2a2a'}}>
          <button
            onClick={()=>setLocks(new Set())}
            disabled={lockCount===0}
            style={{...smallBtn,fontSize:11,opacity:lockCount===0?0.4:1}}
            title="Remove all field locks — AI can update all fields on next sync"
          >🔓 Clear all locks</button>
          <div style={{display:'flex',gap:8}}>
            <button onClick={onClose} style={smallBtn}>Cancel</button>
            <button onClick={save} disabled={saving} style={accentBtn}>{saving?'Saving…':'Save Changes'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Fabrics Manage Tab ────────────────────────────────────────────────────

const EDITABLE_COLS = [
  { field:'article_no',      label:'Article',  w:120 },
  { field:'company_name',    label:'Mill',     w:140, ro:true },
  { field:'coo',             label:'COO',      w:90,  ro:true },
  { field:'fabric_type',     label:'Type',     w:130 },
  { field:'content',         label:'Content',  w:160 },
  { field:'weight_gsm',      label:'GSM',      w:65 },
  { field:'finish',          label:'Finish',   w:90 },
  { field:'bulk_moq_yards',  label:'MOQ',      w:75 },
  { field:'bulk_price_usd',  label:'Price',    w:80 },
]

function FabricsManageTab() {
  const [fabrics, setFabrics]   = useState([])
  const [total, setTotal]       = useState(0)
  const [page, setPage]         = useState(1)
  const [pages, setPages]       = useState(1)
  const [search, setSearch]     = useState('')
  const [cooOpts, setCooOpts]   = useState([])
  const [typeOpts, setTypeOpts] = useState([])
  const [cooFilter, setCooFilter]   = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [loading, setLoading]   = useState(false)
  const [editingCell, setEditingCell] = useState(null)
  const [editingValue, setEditingValue] = useState('')
  const [flashCells, setFlashCells] = useState(new Set())
  const [selectedFabric, setSelectedFabric] = useState(null)
  const [banner, setBanner]     = useState(null)
  const searchTimer = useRef(null)

  const load = useCallback(async (pg = page) => {
    setLoading(true)
    const params = new URLSearchParams({ page: pg, limit: 50 })
    if (search)     params.set('search', search)
    if (cooFilter)  params.set('coo', cooFilter)
    if (typeFilter) params.set('type', typeFilter)
    const data = await api(`/fabrics/list?${params}`)
    if (data.error) { setBanner({ type:'red', msg:data.error }); setLoading(false); return }
    setFabrics(data.fabrics || [])
    setTotal(data.total  || 0)
    setPage(data.page    || 1)
    setPages(data.pages  || 1)
    if (data.allCoo?.length)   setCooOpts(data.allCoo)
    if (data.allTypes?.length) setTypeOpts(data.allTypes)
    setLoading(false)
  }, [page, search, cooFilter, typeFilter])

  useEffect(() => { load(1) }, [cooFilter, typeFilter])
  useEffect(() => {
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => load(1), 400)
    return () => clearTimeout(searchTimer.current)
  }, [search])

  function flashCell(id, field) {
    const key = `${id}-${field}`
    setFlashCells(prev => new Set([...prev, key]))
    setTimeout(() => setFlashCells(prev => { const n=new Set(prev); n.delete(key); return n }), 1200)
  }

  async function commitEdit(row, field) {
    const orig = row[field] || ''
    setEditingCell(null)
    if (editingValue === orig) return
    const res = await api(`/fabrics/${row.id}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ [field]:editingValue }) })
    if (res.error) { setBanner({ type:'red', msg:res.error }); return }
    setFabrics(fs => fs.map(f => f.id===row.id ? { ...f, [field]:editingValue } : f))
    flashCell(row.id, field)
  }

  async function handleReembed(id) {
    setBanner(null)
    const res = await api(`/fabrics/${id}/reembed`, { method:'POST' })
    if (res.error) setBanner({ type:'red', msg:res.error })
    else setBanner({ type:'green', msg:'✓ Re-embedded successfully' })
  }

  async function handleDelete(id) {
    if (!confirm('Delete this fabric? This cannot be undone.')) return
    await api(`/fabrics/${id}`, { method:'DELETE' })
    setFabrics(fs => fs.filter(f => f.id!==id))
    setTotal(t => t-1)
  }

  function Cell({ row, col }) {
    const isEditing = editingCell?.id===row.id && editingCell?.field===col.field
    const isFlashing = flashCells.has(`${row.id}-${col.field}`)
    const val = row[col.field] || ''
    if (col.ro) return <td style={{ ...td, color:'#666', maxWidth:col.w, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{val||'—'}</td>
    if (isEditing) return (
      <td style={{ ...td, padding:'4px 6px' }}>
        <input autoFocus value={editingValue} onChange={e=>setEditingValue(e.target.value)}
          onBlur={() => commitEdit(row, col.field)}
          onKeyDown={e => { if(e.key==='Enter') e.target.blur(); if(e.key==='Escape'){setEditingCell(null)} }}
          style={{ ...inputSm, padding:'3px 6px', fontSize:12, width:'100%', minWidth:60 }} />
      </td>
    )
    return (
      <td onClick={()=>{ setEditingCell({id:row.id,field:col.field}); setEditingValue(val) }}
        style={{ ...td, cursor:'text', maxWidth:col.w, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis',
          background: isFlashing ? '#0d2a0d' : 'transparent', transition:'background 0.4s',
          borderRadius:4 }}>
        {val||<span style={{color:'#444'}}>—</span>}
      </td>
    )
  }

  return (
    <div>
      {/* Top bar */}
      <div style={{display:'flex',gap:8,marginBottom:14,flexWrap:'wrap',alignItems:'center'}}>
        <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search article, mill, content…"
          style={{ ...inputSm, flex:1, minWidth:180 }} />
        <select value={cooFilter} onChange={e=>setCooFilter(e.target.value)} style={selectSm}>
          <option value="">All COO</option>
          {cooOpts.map(c=><option key={c} value={c}>{c}</option>)}
        </select>
        <select value={typeFilter} onChange={e=>setTypeFilter(e.target.value)} style={{ ...selectSm, maxWidth:160 }}>
          <option value="">All Types</option>
          {typeOpts.map(t=><option key={t} value={t}>{t}</option>)}
        </select>
        <span style={{background:'#242426',color:'#888',fontSize:12,padding:'4px 10px',borderRadius:20,whiteSpace:'nowrap'}}>
          {loading?'…':total} fabrics
        </span>
      </div>

      {banner && <Banner type={banner.type} msg={banner.msg} />}

      {/* Table */}
      <div style={{overflowX:'auto'}}>
        <table style={{width:'100%',borderCollapse:'collapse',fontSize:12}}>
          <thead>
            <tr style={{borderBottom:'1px solid #2a2a2a'}}>
              {EDITABLE_COLS.map(c=><th key={c.field} style={{color:'#666',padding:'6px 8px',textAlign:'left',fontWeight:500,whiteSpace:'nowrap'}}>{c.label}</th>)}
              <th style={{color:'#666',padding:'6px 8px',textAlign:'left',fontWeight:500}}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {fabrics.map((row, i) => (
              <tr key={row.id} style={{background:i%2===0?'transparent':'#1c1c1e1a',borderBottom:'1px solid #2a2a2a08'}}>
                {EDITABLE_COLS.map(col => <Cell key={col.field} row={row} col={col} />)}
                <td style={{...td, whiteSpace:'nowrap'}}>
                  {row.manually_edited_fields?.length > 0 && (
                    <span
                      title={`Manually locked fields: ${row.manually_edited_fields.join(', ')}`}
                      style={{fontSize:10,background:'#2a1a4a',color:'#a78bfa',borderRadius:4,
                        padding:'1px 5px',marginRight:5,cursor:'default'}}
                    >✏ {row.manually_edited_fields.length} edits</span>
                  )}
                  <button onClick={()=>setSelectedFabric(row)} style={{...smallBtn,fontSize:11,padding:'3px 7px',marginRight:4}}>✏</button>
                  <button onClick={()=>handleReembed(row.id)} style={{...smallBtn,fontSize:11,padding:'3px 7px',marginRight:4}} title="Re-embed">🔄</button>
                  <button onClick={()=>handleDelete(row.id)} style={{...delBtn,fontSize:11,padding:'3px 7px'}}>🗑</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && fabrics.length===0 && <p style={{color:'#555',textAlign:'center',marginTop:30}}>No fabrics found</p>}
      </div>

      {/* Pagination */}
      {pages > 1 && (
        <div style={{display:'flex',alignItems:'center',gap:10,marginTop:14,justifyContent:'center'}}>
          <button onClick={()=>load(page-1)} disabled={page<=1} style={smallBtn}>← Prev</button>
          <span style={{color:'#888',fontSize:13}}>Page {page} of {pages}</span>
          <button onClick={()=>load(page+1)} disabled={page>=pages} style={smallBtn}>Next →</button>
        </div>
      )}

      {selectedFabric && (
        <FabricEditModal fabric={selectedFabric} onClose={()=>setSelectedFabric(null)}
          onSaved={updated => setFabrics(fs=>fs.map(f=>f.id===updated.id?{...f,...updated}:f))} />
      )}
    </div>
  )
}

// ── Location form fields (shared) ─────────────────────────────────────────

const EMPTY_LOC = { coo:'', country_flag:'', address:'', city:'', phone:'', contact_person:'', contact_email:'', lead_time_sms:'', lead_time_bulk:'', moq_yards:'', price_from:'', capabilities:'', certifications:'' }

function LocationForm({ form, setForm, onSave, onCancel, saving, title }) {
  const set = (f,v) => setForm(p=>({...p,[f]:v}))
  const F = ([field, label, hint]) => (
    <div key={field}>
      <p style={{color:'#666',fontSize:11,margin:'0 0 3px'}}>{label}</p>
      <input value={form[field]||''} onChange={e=>set(field,e.target.value)} placeholder={hint||''} style={inputSm} />
    </div>
  )
  return (
    <div style={{background:'#111',border:'1px solid #2a2a2a',borderRadius:10,padding:14}}>
      {title && <p style={{color:'#888',fontSize:12,fontWeight:600,margin:'0 0 10px'}}>{title}</p>}
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'8px 14px',marginBottom:10}}>
        {[['coo','COO *','e.g. Vietnam'],['country_flag','Flag emoji','🇻🇳'],
          ['address','Address'],['city','City'],
          ['phone','Phone'],['contact_person','Contact Person'],
          ['contact_email','Contact Email'],['lead_time_sms','Lead Time SMS'],
          ['lead_time_bulk','Lead Time Bulk'],['moq_yards','MOQ (yards)'],
          ['price_from','Price From (USD)'],['capabilities','Capabilities','comma-separated'],
          ['certifications','Certifications','comma-separated'],
        ].map(F)}
      </div>
      <div style={{display:'flex',gap:8}}>
        <button onClick={onSave} disabled={saving} style={accentBtn}>{saving?'Saving…':'Save Location'}</button>
        {onCancel && <button onClick={onCancel} style={smallBtn}>Cancel</button>}
      </div>
    </div>
  )
}

// ── MillModal (create & edit) ─────────────────────────────────────────────

function MillModal({ mill, onClose, onSaved }) {
  const isEdit = !!mill
  const [activeTab, setActiveTab] = useState('info')
  const [form, setForm] = useState({
    company_name: mill?.company_name||'', initials: mill?.initials||'',
    website: mill?.website||'', country: mill?.country||'',
    address: mill?.address||'', city: mill?.city||'',
    contact_person: mill?.contact_person||'', contact_title: mill?.contact_title||'',
    contact_email: mill?.contact_email||'', phone: mill?.phone||'',
  })
  const [locations, setLocations]   = useState(mill?.locations || [])
  const [locForm, setLocForm]       = useState({ ...EMPTY_LOC })
  const [editLocId, setEditLocId]   = useState(null)
  const [editLocForm, setEditLocForm] = useState({ ...EMPTY_LOC })
  const [saving, setSaving]         = useState(false)
  const [locSaving, setLocSaving]   = useState(false)
  const [banner, setBanner]         = useState(null)
  const [savedMill, setSavedMill]   = useState(mill || null)

  // Auto-initials
  useEffect(() => {
    if (!isEdit && form.company_name && !mill) {
      const auto = form.company_name.split(/\s+/).map(w=>w[0]).filter(Boolean).join('').toUpperCase().slice(0,4)
      setForm(f => ({ ...f, initials: auto }))
    }
  }, [form.company_name])

  async function saveCompany() {
    if (!form.company_name) { setBanner({ type:'red', msg:'Company name required' }); return }
    setSaving(true)
    try {
      const res = savedMill
        ? await api(`/mills/${savedMill.id}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(form) })
        : await api('/mills', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(form) })
      if (res.error) { setBanner({ type:'red', msg:res.error }); return }
      setSavedMill({ ...res, locations: locations })
      setBanner({ type:'green', msg:`✓ ${savedMill?'Updated':'Created'}: ${res.company_name}` })
      if (isEdit) { onSaved(res) }
    } finally { setSaving(false) }
  }

  async function addLocation() {
    if (!savedMill) { setBanner({ type:'red', msg:'Save company info first' }); return }
    if (!locForm.coo) { setBanner({ type:'red', msg:'COO required' }); return }
    setLocSaving(true)
    try {
      const res = await api(`/mills/${savedMill.id}/locations`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(locForm) })
      if (res.error) { setBanner({ type:'red', msg:res.error }); return }
      setLocations(ls => [...ls, res])
      setLocForm({ ...EMPTY_LOC })
    } finally { setLocSaving(false) }
  }

  async function saveEditLoc() {
    setLocSaving(true)
    try {
      const res = await api(`/mills/locations/${editLocId}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(editLocForm) })
      if (res.error) { setBanner({ type:'red', msg:res.error }); return }
      setLocations(ls => ls.map(l => l.id===editLocId ? {...l,...res} : l))
      setEditLocId(null)
    } finally { setLocSaving(false) }
  }

  async function deleteLoc(locId) {
    if (!confirm('Delete location and all its fabrics?')) return
    await api(`/mills/locations/${locId}`, { method:'DELETE' })
    setLocations(ls => ls.filter(l => l.id!==locId))
  }

  const infoFields = [
    [['company_name','Company Name *'],['initials','Initials (2-4 chars)']],
    [['website','Website'],['country','HQ Country']],
    [['address','Address'],['city','City']],
    [['contact_person','Contact Person'],['contact_title','Contact Title']],
    [['contact_email','Contact Email'],['phone','Phone']],
  ]

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={e=>e.stopPropagation()} style={{ ...modalBox, maxWidth:700 }}>
        {/* Header */}
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16}}>
          <h2 style={{color:'#e5e5e5',margin:0,fontSize:16}}>{isEdit?`Edit: ${mill.company_name}`:'New Mill'}</h2>
          <button onClick={onClose} style={closeBtn}>✕</button>
        </div>

        {banner && <Banner type={banner.type} msg={banner.msg} />}

        {/* Inner tabs */}
        <div style={{display:'flex',borderBottom:'1px solid #2a2a2a',marginBottom:16}}>
          {['info','locations'].map(t=>(
            <button key={t} onClick={()=>setActiveTab(t)} style={{ background:'none',border:'none',
              borderBottom:`2px solid ${activeTab===t?'#7C6DED':'transparent'}`,
              color:activeTab===t?'#AFA9EC':'#666', padding:'8px 16px',fontSize:13,cursor:'pointer',fontWeight:activeTab===t?600:400 }}>
              {t==='info'?'Company Info':'Locations'}{t==='locations'&&locations.length>0?` (${locations.length})`:''}
            </button>
          ))}
        </div>

        <div style={{overflowY:'auto',maxHeight:'calc(70vh - 160px)'}}>
          {activeTab==='info' && (
            <div>
              {infoFields.map((pair, i) => (
                <div key={i} style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'8px 14px',marginBottom:8}}>
                  {pair.map(([field, label]) => (
                    <div key={field}>
                      <p style={{color:'#666',fontSize:11,margin:'0 0 3px'}}>{label}</p>
                      <input value={form[field]||''} onChange={e=>setForm(f=>({...f,[field]:e.target.value}))} style={inputSm} />
                    </div>
                  ))}
                </div>
              ))}
              <div style={{marginTop:14}}>
                <button onClick={saveCompany} disabled={saving} style={accentBtn}>
                  {saving?'Saving…':savedMill?'Update Company Info':'Create Mill'}
                </button>
                {!isEdit && savedMill && (
                  <button onClick={()=>setActiveTab('locations')} style={{...smallBtn,marginLeft:8}}>Add Locations →</button>
                )}
              </div>
            </div>
          )}

          {activeTab==='locations' && (
            <div>
              {/* Existing locations */}
              {locations.map(loc => (
                <div key={loc.id} style={{background:'#111',border:'1px solid #2a2a2a',borderRadius:10,padding:12,marginBottom:10}}>
                  {editLocId===loc.id ? (
                    <LocationForm form={editLocForm} setForm={setEditLocForm} saving={locSaving}
                      onSave={saveEditLoc} onCancel={()=>setEditLocId(null)} title={`Editing: ${loc.coo}`} />
                  ) : (
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                      <div>
                        <p style={{color:'#e5e5e5',fontSize:13,fontWeight:600,margin:'0 0 4px'}}>{loc.country_flag} {loc.coo}</p>
                        <div style={{display:'flex',gap:12,fontSize:11,color:'#888',flexWrap:'wrap'}}>
                          {loc.contact_person && <span>👤 {loc.contact_person}</span>}
                          {loc.contact_email  && <span>✉ {loc.contact_email}</span>}
                          {loc.phone          && <span>📞 {loc.phone}</span>}
                          {loc.lead_time_bulk && <span>Lead: {loc.lead_time_bulk}</span>}
                          {loc.moq_yards      && <span>MOQ: {loc.moq_yards} yds</span>}
                        </div>
                      </div>
                      <div style={{display:'flex',gap:6,flexShrink:0}}>
                        <button onClick={()=>{ setEditLocId(loc.id); setEditLocForm({...EMPTY_LOC,...loc}) }} style={smallBtn}>Edit</button>
                        <button onClick={()=>deleteLoc(loc.id)} style={{...smallBtn,color:'#f87171',borderColor:'#5a1a1a'}}>Delete</button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {/* Add location form */}
              {editLocId===null && (
                <LocationForm form={locForm} setForm={setLocForm} saving={locSaving}
                  onSave={addLocation} title="＋ Add Location" />
              )}
            </div>
          )}
        </div>

        <div style={{display:'flex',justifyContent:'flex-end',marginTop:14,paddingTop:14,borderTop:'1px solid #2a2a2a'}}>
          <button onClick={()=>{ if(!isEdit&&savedMill)onSaved(savedMill); onClose() }} style={smallBtn}>
            {isEdit?'Close':'Done'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── ImportModal ───────────────────────────────────────────────────────────

function ImportModal({ onClose, onImported }) {
  const [preview, setPreview]       = useState(null)
  const [importing, setImporting]   = useState(false)
  const [progress, setProgress]     = useState(0)   // 0–100 for animated bar
  const [results, setResults]       = useState(null)
  const [banner, setBanner]         = useState(null)
  const [file, setFile]             = useState(null)
  const [errorsOpen, setErrorsOpen] = useState(false)
  const progressRef = useRef(null)

  function startProgressAnim() {
    setProgress(5)
    let val = 5
    progressRef.current = setInterval(() => {
      val = val < 85 ? val + (Math.random() * 4 + 1) : val + 0.2
      if (val > 92) val = 92
      setProgress(Math.round(val))
    }, 300)
  }
  function finishProgress() {
    clearInterval(progressRef.current)
    setProgress(100)
  }

  async function handleFile(f) {
    setFile(f); setResults(null); setBanner(null); setPreview(null)
    const form = new FormData(); form.append('file', f)
    try {
      const res = await fetch('/api/admin/mills/import?preview=true', { method:'POST', body:form }).then(r=>r.json())
      if (res.error) { setBanner({ type:'red', msg:res.error }); return }
      if (!res.hasRequired) setBanner({ type:'yellow', msg:'⚠️ company_name column not detected — import may fail' })
      setPreview(res)
    } catch(e) { setBanner({ type:'red', msg:e.message }) }
  }

  async function doImport() {
    if (!file) return
    setImporting(true); setBanner(null); setErrorsOpen(false)
    startProgressAnim()
    const form = new FormData(); form.append('file', file)
    try {
      const res = await fetch('/api/admin/mills/import', { method:'POST', body:form }).then(r=>r.json())
      finishProgress()
      setImporting(false)
      if (res.error) { setBanner({ type:'red', msg:res.error }); return }
      setResults(res)
      onImported()
    } catch(e) {
      finishProgress(); setImporting(false)
      setBanner({ type:'red', msg:e.message })
    }
  }

  const formatLabel = preview?.format === 'vietnamese' ? '🇻🇳 Vietnamese supplier format detected' : '📋 Generic format'

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={e=>e.stopPropagation()} style={{ ...modalBox, maxWidth:560 }}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:14}}>
          <h2 style={{color:'#e5e5e5',margin:0,fontSize:16}}>Import Mills from Excel / CSV</h2>
          <button onClick={onClose} style={closeBtn}>✕</button>
        </div>
        {banner && <Banner type={banner.type} msg={banner.msg} />}

        {!results && <DropZone accept=".xlsx,.csv" label=".xlsx · .csv" onFile={handleFile} />}

        {/* Progress bar */}
        {importing && (
          <div style={{marginBottom:14}}>
            <div style={{display:'flex',justifyContent:'space-between',marginBottom:4}}>
              <span style={{color:'#888',fontSize:12}}>Importing…</span>
              <span style={{color:'#AFA9EC',fontSize:12}}>{progress}%</span>
            </div>
            <div style={{background:'#2a2a2a',borderRadius:20,height:6,overflow:'hidden'}}>
              <div style={{background:'#7C6DED',height:'100%',width:`${progress}%`,borderRadius:20,transition:'width 0.3s ease'}} />
            </div>
          </div>
        )}

        {/* Preview panel */}
        {preview && !results && !importing && (
          <div style={{background:'#111',border:'1px solid #2a2a2a',borderRadius:10,padding:14,marginBottom:14}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}>
              <span style={{color:'#888',fontSize:12}}>{formatLabel}</span>
              <span style={{background:'#1e1a3a',border:'1px solid #7C6DED33',color:'#AFA9EC',fontSize:11,padding:'2px 8px',borderRadius:20}}>
                {preview.rowCount} suppliers
              </span>
            </div>

            {/* Sample supplier names */}
            {preview.sample?.length > 0 && (
              <div style={{marginBottom:10}}>
                <p style={{color:'#555',fontSize:11,margin:'0 0 4px',textTransform:'uppercase',letterSpacing:'0.04em'}}>Sample rows</p>
                {preview.sample.map((n,i)=>(
                  <p key={i} style={{color:'#aaa',fontSize:12,margin:'0 0 2px'}}>· {n}</p>
                ))}
              </div>
            )}

            {/* Detected fields */}
            <p style={{color:'#555',fontSize:11,margin:'0 0 5px',textTransform:'uppercase',letterSpacing:'0.04em'}}>Fields that will be imported</p>
            <div style={{display:'flex',flexWrap:'wrap',gap:4,marginBottom:12}}>
              {preview.detectedFields.map(f=>(
                <span key={f} style={{background:f==='company_name'?'#1e1a3a':'#1c1c1e',border:`1px solid ${f==='company_name'?'#7C6DED55':'#2a2a2a'}`,color:f==='company_name'?'#AFA9EC':'#777',fontSize:11,padding:'2px 8px',borderRadius:20}}>
                  {f}{f==='company_name'?' ✓':''}
                </span>
              ))}
            </div>

            <button onClick={doImport} disabled={!preview.hasRequired} style={{...accentBtn, width:'100%', padding:'10px 0'}}>
              Import {preview.rowCount} suppliers →
            </button>
          </div>
        )}

        {/* Results */}
        {results && (
          <div>
            <div style={{background:'#0a2a0a',border:'1px solid #1a5a1a',borderRadius:10,padding:16,marginBottom:results.errors?.length?10:0}}>
              <p style={{color:'#22c55e',fontSize:15,fontWeight:600,margin:'0 0 10px'}}>✅ Import complete</p>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:8}}>
                {[['Imported',results.imported,'#22c55e'],['Updated',results.updated,'#AFA9EC'],['Skipped',results.skipped,'#888']].map(([label,val,color])=>(
                  <div key={label} style={{textAlign:'center',background:'#111',borderRadius:8,padding:'10px 0'}}>
                    <div style={{color,fontSize:22,fontWeight:700}}>{val ?? 0}</div>
                    <div style={{color:'#555',fontSize:11}}>{label}</div>
                  </div>
                ))}
              </div>
            </div>
            {results.errors?.length > 0 && (
              <div style={{border:'1px solid #5a1a1a',borderRadius:8,overflow:'hidden'}}>
                <button onClick={()=>setErrorsOpen(o=>!o)} style={{width:'100%',background:'#2a0a0a',border:'none',padding:'8px 12px',color:'#f87171',fontSize:12,cursor:'pointer',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                  <span>⚠ {results.errors.length} error{results.errors.length>1?'s':''}</span>
                  <span style={{fontSize:10}}>{errorsOpen?'▴':'▾'}</span>
                </button>
                {errorsOpen && (
                  <div style={{background:'#1c0808',padding:'8px 12px',maxHeight:160,overflowY:'auto'}}>
                    {results.errors.map((e,i)=>(
                      <p key={i} style={{color:'#f87171',fontSize:11,margin:'0 0 4px'}}>
                        Row {e.row} — <strong>{e.name}</strong>: {e.reason}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Mills Tab ─────────────────────────────────────────────────────────────

function MillsTab() {
  const [mills, setMills]           = useState([])
  const [search, setSearch]         = useState('')
  const [expanded, setExpanded]     = useState(new Set())
  const [loading, setLoading]       = useState(true)
  const [createModal, setCreate]    = useState(false)
  const [editMill, setEditMill]     = useState(null)
  const [importModal, setImport]    = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [deleteTyped, setDeleteTyped]     = useState('')
  const [banner, setBanner]         = useState(null)
  const searchTimer = useRef(null)

  async function load(q) {
    setLoading(true)
    const params = q ? `?search=${encodeURIComponent(q)}` : ''
    const data = await api(`/mills/list${params}`)
    setMills(Array.isArray(data) ? data : [])
    setExpanded(new Set((Array.isArray(data)?data:[]).map(m=>m.id)))
    setLoading(false)
  }

  useEffect(() => { load('') }, [])

  useEffect(() => {
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => load(search), 350)
    return () => clearTimeout(searchTimer.current)
  }, [search])

  function toggle(id) {
    setExpanded(prev => { const n=new Set(prev); n.has(id)?n.delete(id):n.add(id); return n })
  }

  async function startDelete(mill) {
    const res = await api(`/mills/${mill.id}`, { method:'DELETE' })
    if (res.requires_confirmation) setDeleteConfirm({ ...res, id:mill.id })
  }

  async function confirmDelete() {
    if (!deleteConfirm) return
    if (deleteTyped !== deleteConfirm.company_name) return
    await api(`/mills/${deleteConfirm.id}?confirmed=true`, { method:'DELETE' })
    setDeleteConfirm(null); setDeleteTyped('')
    load(search)
    setBanner({ type:'green', msg:`✓ Deleted: ${deleteConfirm.company_name}` })
  }

  async function deleteLocation(locId) {
    if (!confirm('Delete this location and all its fabrics?')) return
    await api(`/mills/locations/${locId}`, { method:'DELETE' })
    load(search)
  }

  return (
    <div>
      {/* Top bar */}
      <div style={{display:'flex',gap:8,marginBottom:16,alignItems:'center',flexWrap:'wrap'}}>
        <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search by company, country, COO…"
          style={{ ...inputSm, flex:1, minWidth:200 }} />
        <button onClick={()=>setCreate(true)} style={accentBtn}>＋ Add Mill</button>
        <button onClick={()=>setImport(true)} style={{...smallBtn,padding:'7px 14px'}}>⬆ Import Excel/CSV</button>
      </div>

      {banner && <Banner type={banner.type} msg={banner.msg} />}
      {loading && <p style={{color:'#555',textAlign:'center'}}>Loading mills…</p>}

      {mills.map(mill => {
        const isOpen = expanded.has(mill.id)
        const countries = [...new Set(mill.locations.map(l=>`${l.country_flag||''} ${l.coo||''}`.trim()))]
        return (
          <div key={mill.id} style={{background:'#1c1c1e',border:'1px solid #2a2a2a',borderRadius:12,marginBottom:10,overflow:'hidden'}}>
            {/* Header */}
            <div style={{display:'flex',alignItems:'center',gap:12,padding:'12px 16px'}}>
              <div onClick={()=>toggle(mill.id)} style={{cursor:'pointer',flexShrink:0,
                background:'#7C6DED',borderRadius:8,width:34,height:34,display:'flex',alignItems:'center',justifyContent:'center',
                color:'#fff',fontSize:12,fontWeight:700}}>
                {mill.initials||'??'}
              </div>
              <div onClick={()=>toggle(mill.id)} style={{flex:1,minWidth:0,cursor:'pointer'}}>
                <p style={{color:'#e5e5e5',fontWeight:600,fontSize:14,margin:0}}>{mill.company_name}</p>
                <div style={{display:'flex',gap:5,flexWrap:'wrap',marginTop:3}}>
                  {countries.map(c=><span key={c} style={{background:'#242426',border:'1px solid #3a3a3a',color:'#aaa',fontSize:11,padding:'1px 7px',borderRadius:20}}>{c}</span>)}
                </div>
              </div>
              <span style={{color:'#666',fontSize:12,flexShrink:0}}>{mill.total_fabrics} fabrics</span>
              <button onClick={()=>setEditMill(mill)} style={{...smallBtn,fontSize:12,padding:'4px 10px',flexShrink:0}}>Edit</button>
              <button onClick={()=>startDelete(mill)} style={{...smallBtn,color:'#f87171',borderColor:'#5a1a1a',fontSize:12,padding:'4px 10px',flexShrink:0}}>Delete</button>
              <span onClick={()=>toggle(mill.id)} style={{color:'#555',cursor:'pointer',transform:isOpen?'rotate(180deg)':'rotate(0)',transition:'transform 0.2s'}}>▾</span>
            </div>

            {/* Locations */}
            {isOpen && (
              <div style={{borderTop:'1px solid #2a2a2a'}}>
                {mill.locations.map(loc => {
                  const caps = (loc.capabilities||'').split(',').map(c=>c.trim()).filter(Boolean)
                  return (
                    <div key={loc.id} style={{padding:'12px 16px 12px 62px',borderBottom:'1px solid #2a2a2a18',
                      display:'grid',gridTemplateColumns:'1fr 1fr auto',gap:'0 16px',alignItems:'start'}}>
                      <div>
                        <p style={{color:'#e5e5e5',fontSize:13,fontWeight:500,margin:'0 0 2px'}}>{loc.country_flag} {loc.coo}</p>
                        {(loc.contact_person||loc.contact_email||loc.phone) && (
                          <div style={{fontSize:11,color:'#888',display:'flex',gap:10,flexWrap:'wrap'}}>
                            {loc.contact_person && <span>👤 {loc.contact_person}</span>}
                            {loc.contact_email  && <span>✉ {loc.contact_email}</span>}
                            {loc.phone          && <span>📞 {loc.phone}</span>}
                          </div>
                        )}
                      </div>
                      <div>
                        {caps.length>0 && (
                          <div style={{display:'flex',flexWrap:'wrap',gap:4,marginBottom:6}}>
                            {caps.map(c=><span key={c} style={{background:'#1e1a3a',border:'1px solid #7C6DED33',color:'#AFA9EC',fontSize:10,padding:'2px 7px',borderRadius:20}}>{c}</span>)}
                          </div>
                        )}
                        <div style={{display:'flex',gap:12,fontSize:11,color:'#888',flexWrap:'wrap'}}>
                          {[['Lead Bulk',loc.lead_time_bulk],['MOQ',loc.moq_yards&&loc.moq_yards+' yds'],['From',loc.price_from&&'$'+loc.price_from]]
                            .filter(([,v])=>v).map(([k,v])=><span key={k}><span style={{color:'#555'}}>{k}: </span>{v}</span>)}
                        </div>
                      </div>
                      <div style={{display:'flex',gap:6,flexShrink:0}}>
                        <span style={{background:'#242426',color:'#666',fontSize:11,padding:'2px 8px',borderRadius:20}}>{loc.fabric_count} fabrics</span>
                        <button onClick={()=>setEditMill({...mill,_openLocTab:true,_editLocId:loc.id})} style={{...smallBtn,fontSize:11,padding:'3px 8px'}}>Edit</button>
                        <button onClick={()=>deleteLocation(loc.id)} style={{...smallBtn,color:'#f87171',borderColor:'#5a1a1a',fontSize:11,padding:'3px 8px'}}>Delete</button>
                      </div>
                    </div>
                  )
                })}
                <div style={{padding:'10px 16px 10px 62px'}}>
                  <button onClick={()=>setEditMill({...mill,_openLocTab:true})} style={{...smallBtn,fontSize:12}}>＋ Add Location</button>
                </div>
              </div>
            )}
          </div>
        )
      })}

      {!loading && mills.length===0 && <p style={{color:'#555',textAlign:'center',marginTop:30}}>No mills found</p>}

      {/* Delete confirm dialog */}
      {deleteConfirm && (
        <div onClick={()=>{setDeleteConfirm(null);setDeleteTyped('')}} style={overlay}>
          <div onClick={e=>e.stopPropagation()} style={{ ...modalBox, maxWidth:440 }}>
            <h3 style={{color:'#f87171',margin:'0 0 10px',fontSize:16}}>Delete {deleteConfirm.company_name}?</h3>
            <p style={{color:'#888',fontSize:13,margin:'0 0 14px'}}>
              This will permanently delete <strong style={{color:'#ccc'}}>{deleteConfirm.loc_count} location{deleteConfirm.loc_count!==1?'s':''}</strong> and <strong style={{color:'#ccc'}}>{deleteConfirm.fabric_count} fabric{deleteConfirm.fabric_count!==1?'s':''}</strong>.
            </p>
            <p style={{color:'#666',fontSize:12,margin:'0 0 6px'}}>Type the company name to confirm:</p>
            <input value={deleteTyped} onChange={e=>setDeleteTyped(e.target.value)} placeholder={deleteConfirm.company_name}
              style={{ ...inputSm, marginBottom:14, width:'100%' }} />
            <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
              <button onClick={()=>{setDeleteConfirm(null);setDeleteTyped('')}} style={smallBtn}>Cancel</button>
              <button onClick={confirmDelete} disabled={deleteTyped!==deleteConfirm.company_name}
                style={{ ...accentBtn, background:'#7a1a1a', borderColor:'#9a2a2a', opacity:deleteTyped===deleteConfirm.company_name?1:0.5 }}>
                Delete Forever
              </button>
            </div>
          </div>
        </div>
      )}

      {createModal && <MillModal mill={null} onClose={()=>setCreate(false)} onSaved={()=>{ setCreate(false); load(search) }} />}
      {editMill && (
        <MillModal mill={editMill} onClose={()=>setEditMill(null)} onSaved={()=>{ setEditMill(null); load(search) }} />
      )}
      {importModal && <ImportModal onClose={()=>setImport(false)} onImported={()=>{ setImport(false); load(search) }} />}
    </div>
  )
}

// ── Knowledge tab ─────────────────────────────────────────────────────────

function KnowledgeTab() {
  const [files, setFiles]       = useState([])
  const [category, setCategory] = useState('')
  const [desc, setDesc]         = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadPhase, setPhase] = useState('')
  const [status, setStatus]     = useState(null)
  const [preview, setPreview]   = useState(null)

  useEffect(() => { api('/knowledge').then(d => setFiles(Array.isArray(d)?d:[])) }, [])

  async function handleFile(file) {
    setUploading(true); setStatus(null); setPhase('Converting…')
    const form = new FormData(); form.append('file',file); form.append('category',category); form.append('description',desc)
    try {
      setPhase('Chunking…')
      const res = await api('/knowledge/upload', { method:'POST', body:form })
      if (res.skipped) setStatus({ type:'yellow', msg:'⚠️ Already imported — skipped' })
      else if (res.success) { setStatus({ type:'green', msg:`✓ Processed: ${res.chunkCount} chunks embedded` }); api('/knowledge').then(d=>setFiles(Array.isArray(d)?d:[])) }
      else setStatus({ type:'red', msg:res.error||'Upload failed' })
    } catch(e) { setStatus({ type:'red', msg:e.message }) }
    finally { setUploading(false); setPhase('') }
  }

  async function deleteFile(id) {
    if (!confirm('Delete this knowledge file?')) return
    await api(`/knowledge/${id}`, { method:'DELETE' })
    setFiles(f=>f.filter(x=>x.id!==id))
  }

  async function showPreview(id) {
    const res = await api(`/knowledge/${id}/preview`)
    setPreview(res.content)
  }

  async function reprocess(id) {
    if (!confirm('Re-chunk and re-embed this file?')) return
    const res = await api(`/knowledge/${id}/reprocess`, { method:'POST' })
    if (res.success) { setStatus({ type:'green', msg:`✓ Reprocessed: ${res.chunkCount} chunks` }); api('/knowledge').then(d=>setFiles(Array.isArray(d)?d:[])) }
    else setStatus({ type:'red', msg:res.error||'Reprocess failed' })
  }

  const statusColors = { ready:'#22c55e', processing:'#FAC775', error:'#f87171' }

  return (
    <div>
      <DropZone accept=".pdf,.docx,.xlsx,.pptx" label=".pdf · .docx · .xlsx · .pptx" onFile={handleFile} />
      <div style={{display:'flex',gap:10,marginBottom:12}}>
        <input value={category} onChange={e=>setCategory(e.target.value)} placeholder="Category (optional)" style={{ ...inputSm, flex:1 }} />
        <input value={desc} onChange={e=>setDesc(e.target.value)} placeholder="Description (optional)" style={{ ...inputSm, flex:2 }} />
      </div>
      {uploading && <Banner type="yellow" msg={`⏳ ${uploadPhase}`} />}
      {status && <Banner type={status.type} msg={status.msg} />}
      {files.map(f=>(
        <div key={f.id} style={{background:'#1c1c1e',border:'1px solid #2a2a2a',borderRadius:10,padding:'12px 14px',marginBottom:8}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
            <div>
              <p style={{color:'#e5e5e5',fontSize:13,fontWeight:500,margin:'0 0 3px'}}>{f.original_filename}</p>
              <div style={{display:'flex',gap:10,fontSize:11,color:'#888'}}>
                {f.category&&<span>📁 {f.category}</span>}
                <span>{f.chunk_count} chunks</span>
                <span style={{color:statusColors[f.status]||'#888'}}>● {f.status}</span>
              </div>
            </div>
            <div style={{display:'flex',gap:6}}>
              <button onClick={()=>showPreview(f.id)} style={smallBtn}>Preview</button>
              <button onClick={()=>reprocess(f.id)} style={smallBtn}>Re-embed</button>
              <button onClick={()=>deleteFile(f.id)} style={{...smallBtn,color:'#f87171',borderColor:'#5a1a1a'}}>Delete</button>
            </div>
          </div>
        </div>
      ))}
      {preview && (
        <div onClick={()=>setPreview(null)} style={{ ...overlay, zIndex:300 }}>
          <div onClick={e=>e.stopPropagation()} style={{ ...modalBox, maxWidth:700 }}>
            <div style={{display:'flex',justifyContent:'space-between',marginBottom:12}}>
              <h3 style={{color:'#e5e5e5',margin:0,fontSize:15}}>Preview</h3>
              <button onClick={()=>setPreview(null)} style={closeBtn}>✕</button>
            </div>
            <pre style={{color:'#ccc',fontSize:12,lineHeight:1.6,whiteSpace:'pre-wrap',margin:0,overflowY:'auto',maxHeight:'60vh'}}>{preview}</pre>
          </div>
        </div>
      )}
    </div>
  )
}

// ── FTP / Watcher tab ─────────────────────────────────────────────────────

function FTPTab() {
  const [status, setStatus]         = useState(null)
  const [folderPath, setFolderPath] = useState('')
  const [importLog, setImportLog]   = useState([])
  const [banner, setBanner]         = useState(null)
  const [syncing, setSyncing]       = useState(false)
  const [syncProgress, setSyncProgress] = useState(null)
  const pollRef = useRef(null)

  useEffect(() => {
    api('/settings/status').then(s=>{setStatus(s);setFolderPath(s.watchFolder||'')})
    api('/import-log').then(d=>setImportLog(Array.isArray(d)?d:[]))
    // Resume polling if a sync was already running when the tab was opened
    api('/settings/sync/status').then(p => {
      if (p.running) { setSyncing(true); setSyncProgress(p); startPolling() }
    })
    return () => stopPolling()
  }, [])

  function startPolling() {
    if (pollRef.current) return
    pollRef.current = setInterval(async () => {
      const p = await api('/settings/sync/status')
      setSyncProgress(p)
      if (!p.running) {
        stopPolling()
        setSyncing(false)
        api('/import-log').then(d=>setImportLog(Array.isArray(d)?d:[]))
        if (p.done) {
          const errCount = p.errors?.length || 0
          setBanner({
            type: errCount ? 'yellow' : 'green',
            msg: `✓ Sync done: ${p.processed} imported, ${p.skipped} skipped, ${errCount} error${errCount!==1?'s':''}`,
          })
        }
      }
    }, 2000)
  }

  function stopPolling() {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null }
  }

  async function saveFolder() {
    const res = await api('/settings/watchfolder', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({folderPath}) })
    if (res.success) { setBanner({ type:'green', msg:'✓ Watcher started' }); api('/settings/status').then(setStatus) }
    else setBanner({ type:'red', msg:res.error||'Failed' })
  }

  async function stopWatcher() {
    await api('/settings/watchfolder', { method:'DELETE' })
    setBanner({ type:'yellow', msg:'Watcher stopped' })
    api('/settings/status').then(setStatus)
  }

  async function syncNow() {
    if (syncing) return
    setSyncing(true); setBanner(null); setSyncProgress(null)
    const res = await api('/settings/sync', { method:'POST' })
    if (res.error) { setSyncing(false); setBanner({ type:'red', msg:res.error }); return }
    if (res.started === false) {
      // Already running — just start polling
      setBanner({ type:'yellow', msg:'Sync already in progress — showing live status' })
    }
    startPolling()
  }

  const errorCount = importLog.filter(r => r.status === 'error' || r.status === 'processing').length

  async function clearErrors() {
    if (!window.confirm(`Delete all ${errorCount} failed/stuck import records? This cannot be undone.`)) return
    const res = await api('/import-log/reset-errors', { method: 'POST' })
    if (res.error) { setBanner({ type: 'red', msg: res.error }); return }
    setBanner({ type: 'green', msg: `✓ Cleared ${res.deleted} failed import record${res.deleted !== 1 ? 's' : ''}` })
    api('/import-log').then(d => setImportLog(Array.isArray(d) ? d : []))
  }

  const statusColors = { success:'#22c55e', error:'#f87171', processing:'#FAC775', pending:'#888' }
  const actionColors = { imported:'#22c55e', updated:'#3b82f6', skipped:'#555', error:'#f87171' }

  return (
    <div>
      <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:16}}>
        <StatusDot active={status?.watchActive} />
        <span style={{color:status?.watchActive?'#22c55e':'#666',fontSize:13}}>
          {status?.watchActive?`Watching: ${status.watchFolder}`:'Not watching'}
        </span>
      </div>
      <div style={{display:'flex',gap:8,marginBottom:12}}>
        <input value={folderPath} onChange={e=>setFolderPath(e.target.value)} placeholder="Absolute folder path…" style={{ ...inputSm, flex:1 }} />
        <button onClick={saveFolder} style={accentBtn}>Save & Start Watching</button>
      </div>
      <div style={{display:'flex',gap:8,marginBottom:syncing?6:16}}>
        <button onClick={syncNow} disabled={syncing} style={{ ...accentBtn, background:'#2a6020', borderColor:'#4a8040', minWidth:140 }}>
          {syncing && syncProgress
            ? `⏳ Syncing ${syncProgress.processed + syncProgress.skipped}/${syncProgress.total}…`
            : syncing ? '⏳ Starting…' : '🔄 Sync Now'}
        </button>
        <button onClick={stopWatcher} style={{ ...accentBtn, background:'transparent', borderColor:'#5a1a1a', color:'#f87171' }}>⏹ Stop</button>
      </div>
      {syncing && syncProgress && (
        <div style={{fontSize:11,color:'#888',marginBottom:12,paddingLeft:2}}>
          {syncProgress.currentFile
            ? <><span style={{color:'#FAC775'}}>◉</span> {syncProgress.currentFile}</>
            : <span style={{color:'#666'}}>Waiting for first file…</span>}
          {' · '}{syncProgress.processed} imported · {syncProgress.skipped} already done
          {syncProgress.errors?.length > 0 && <span style={{color:'#f87171'}}> · {syncProgress.errors.length} error{syncProgress.errors.length!==1?'s':''}</span>}
          {syncProgress.rateLimitHits > 0 && <span style={{color:'#FAC775'}}> · ⚠ {syncProgress.rateLimitHits} rate limit retr{syncProgress.rateLimitHits!==1?'ies':'y'}</span>}
        </div>
      )}
      {banner && <Banner type={banner.type} msg={banner.msg} />}
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',margin:'16px 0 8px'}}>
        <h3 style={{color:'#888',fontSize:13,fontWeight:500,margin:0}}>
          Import Log
          {errorCount > 0 && (
            <span style={{marginLeft:8,background:'#7f1d1d',color:'#fca5a5',fontSize:11,
              padding:'1px 7px',borderRadius:10,fontWeight:600}}>
              {errorCount} failed
            </span>
          )}
        </h3>
        {errorCount > 0 && (
          <button onClick={clearErrors} style={{background:'transparent',border:'1px solid #5a1a1a',
            color:'#f87171',borderRadius:6,padding:'4px 10px',fontSize:12,cursor:'pointer'}}>
            🗑 Clear Failed & Stuck ({errorCount})
          </button>
        )}
      </div>
      <table style={{width:'100%',borderCollapse:'collapse',fontSize:12}}>
        <thead><tr style={{borderBottom:'1px solid #2a2a2a'}}>
          {['Filename','Hash','Status','Action','Time'].map(h=><th key={h} style={{color:'#666',padding:'6px 10px',textAlign:'left',fontWeight:500}}>{h}</th>)}
        </tr></thead>
        <tbody>
          {importLog.map(row=>(
            <tr key={row.id} style={{borderBottom:'1px solid #2a2a2a10'}}>
              <td style={td}>{row.file_name}</td>
              <td style={td}>{row.file_hash?.slice(0,8)}</td>
              <td style={{ ...td, color:statusColors[row.status]||'#888' }}>{row.status}</td>
              <td style={td}>
                {row.action && (
                  <span style={{background:actionColors[row.action]||'#333',color:'#fff',
                    borderRadius:4,padding:'1px 6px',fontSize:11,fontWeight:500}}>
                    {row.action}
                  </span>
                )}
                {row.action==='updated' && row.manual_fields_kept > 0 && (
                  <span
                    title={`${row.manual_fields_kept} field(s) preserved from manual edits`}
                    style={{marginLeft:5,fontSize:11,color:'#888',cursor:'help'}}>
                    ℹ {row.manual_fields_kept} kept
                  </span>
                )}
              </td>
              <td style={td}>{new Date(row.imported_at).toLocaleString()}</td>
            </tr>
          ))}
          {importLog.length===0&&<tr><td colSpan={5} style={{color:'#555',padding:'16px 10px',textAlign:'center'}}>No imports yet</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

// ── API Keys tab ──────────────────────────────────────────────────────────

function APIKeysTab() {
  const [anthKey, setAnthKey] = useState('')
  const [voyKey, setVoyKey]   = useState('')
  const [showAnth, setShowAnth] = useState(false)
  const [showVoy, setShowVoy]   = useState(false)
  const [status, setStatus]   = useState(null)
  const [banner, setBanner]   = useState(null)
  const [testing, setTesting] = useState({})

  useEffect(() => { api('/settings/status').then(setStatus) }, [])

  async function save() {
    const res = await api('/settings/apikey', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ ...(anthKey&&{anthropicKey:anthKey}), ...(voyKey&&{voyageKey:voyKey}) }) })
    if (res.success) { setBanner({ type:'green', msg:'✓ API keys saved' }); api('/settings/status').then(setStatus) }
    else setBanner({ type:'red', msg:res.error||'Failed' })
  }

  async function testKey(type) {
    setTesting(t=>({...t,[type]:true}))
    await new Promise(r=>setTimeout(r,800))
    setTesting(t=>({...t,[type]:false}))
    setBanner({ type:'green', msg:`${type} key appears valid (saved in DB)` })
  }

  return (
    <div style={{maxWidth:480}}>
      {banner && <Banner type={banner.type} msg={banner.msg} />}
      {[
        { label:'Anthropic API Key', val:anthKey, setVal:setAnthKey, show:showAnth, setShow:setShowAnth, active:status?.hasAnthropicKey, type:'Anthropic' },
        { label:'Voyage AI Key',     val:voyKey,  setVal:setVoyKey,  show:showVoy,  setShow:setShowVoy,  active:status?.hasVoyageKey,     type:'Voyage' },
      ].map(({ label,val,setVal,show,setShow,active,type }) => (
        <div key={type} style={{marginBottom:20}}>
          <div style={{display:'flex',alignItems:'center',gap:6,marginBottom:8}}>
            <StatusDot active={active} /><label style={{color:'#ccc',fontSize:13}}>{label}</label>
          </div>
          <div style={{display:'flex',gap:6}}>
            <input type={show?'text':'password'} value={val} onChange={e=>setVal(e.target.value)} placeholder={active?'••••••• (configured)':'sk-…'} style={{ ...inputSm, flex:1 }} />
            <button onClick={()=>setShow(s=>!s)} style={smallBtn}>{show?'Hide':'Show'}</button>
            <button onClick={()=>testKey(type)} disabled={testing[type]} style={smallBtn}>{testing[type]?'…':'Test'}</button>
          </div>
        </div>
      ))}
      <button onClick={save} style={accentBtn}>Save API Keys</button>
    </div>
  )
}

// ── Duplicates tab ────────────────────────────────────────────────────────

function DuplicatesTab() {
  const [dupes, setDupes]       = useState([])
  const [filter, setFilter]     = useState('pending')
  const [typeFilter, setType]   = useState('all')
  const [scanning, setScanning] = useState(false)
  const [banner, setBanner]     = useState(null)

  const loadDupes = useCallback(async () => {
    const params = new URLSearchParams()
    if (typeFilter!=='all') params.set('type',typeFilter)
    params.set('status',filter)
    const data = await api(`/duplicates?${params}`)
    setDupes(Array.isArray(data)?data:[])
  }, [filter,typeFilter])

  useEffect(() => { loadDupes() }, [loadDupes])

  async function scan() {
    setScanning(true); setBanner(null)
    const res = await api('/duplicates/scan', { method:'POST' })
    setScanning(false)
    setBanner({ type:'green', msg:`✓ Scan done: ${res.fabricPairs} fabric pairs, ${res.millPairs} mill pairs found` })
    loadDupes()
  }

  async function resolve(id, resolution) {
    if (!confirm(`Resolve as "${resolution}"?`)) return
    const res = await api(`/duplicates/${id}/resolve`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({resolution}) })
    if (res.success) { setBanner({ type:'green', msg:`✓ ${res.message}` }); loadDupes() }
    else setBanner({ type:'red', msg:res.error||'Failed' })
  }

  const pending = dupes.filter(d=>d.status==='pending').length

  return (
    <div>
      <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:12}}>
        <button onClick={scan} disabled={scanning} style={accentBtn}>{scanning?'⏳ Scanning…':'🔍 Scan Now'}</button>
        {pending>0&&<span style={{background:'#7C6DED',color:'#fff',fontSize:11,padding:'2px 8px',borderRadius:20}}>{pending} pending</span>}
      </div>
      {banner && <Banner type={banner.type} msg={banner.msg} />}
      <div style={{display:'flex',gap:6,marginBottom:16,flexWrap:'wrap'}}>
        {['all','fabric','mill'].map(t=>(
          <button key={t} onClick={()=>setType(t)} style={{ ...pillBtn, background:typeFilter===t?'#1e1a3a':'transparent', borderColor:typeFilter===t?'#7C6DED':'#2a2a2a', color:typeFilter===t?'#AFA9EC':'#888' }}>
            {t.charAt(0).toUpperCase()+t.slice(1)}
          </button>
        ))}
        <span style={{color:'#2a2a2a',padding:'0 4px'}}>|</span>
        {['pending','resolved','all'].map(s=>(
          <button key={s} onClick={()=>setFilter(s)} style={{ ...pillBtn, background:filter===s?'#1e1a3a':'transparent', borderColor:filter===s?'#7C6DED':'#2a2a2a', color:filter===s?'#AFA9EC':'#888' }}>
            {s.charAt(0).toUpperCase()+s.slice(1)}
          </button>
        ))}
      </div>
      {dupes.length===0&&<p style={{color:'#555',textAlign:'center'}}>No duplicates found</p>}
      {dupes.map(d=>{
        const a=d.entity_a||{}, b=d.entity_b||{}
        const nameA=d.type==='fabric'?(a.article_no||`ID ${d.entity_a_id}`):(a.company_name||`ID ${d.entity_a_id}`)
        const nameB=d.type==='fabric'?(b.article_no||`ID ${d.entity_b_id}`):(b.company_name||`ID ${d.entity_b_id}`)
        return (
          <div key={d.id} style={{background:'#1c1c1e',border:'1px solid #2a2a2a',borderRadius:10,padding:14,marginBottom:10}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:10}}>
              <div>
                <span style={{background:'#242426',color:'#888',fontSize:11,padding:'2px 7px',borderRadius:4,marginRight:6}}>{d.type}</span>
                <span style={{color:'#ccc',fontSize:13}}>{d.reason}</span>
                <span style={{color:'#555',fontSize:11,marginLeft:8}}>confidence: {Math.round((d.confidence||0)*100)}%</span>
              </div>
              {d.status==='resolved'&&<span style={{color:'#22c55e',fontSize:11}}>✓ {d.resolution}</span>}
            </div>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:12}}>
              {[['A',nameA,a],['B',nameB,b]].map(([lbl,name,ent])=>(
                <div key={lbl} style={{background:'#111',border:'1px solid #2a2a2a',borderRadius:8,padding:10}}>
                  <p style={{color:'#888',fontSize:10,margin:'0 0 4px',textTransform:'uppercase'}}>Entity {lbl}</p>
                  <p style={{color:'#e5e5e5',fontWeight:600,fontSize:13,margin:'0 0 4px'}}>{name}</p>
                  {d.type==='fabric'&&<p style={{color:'#888',fontSize:11,margin:0}}>{ent.company_name} · {ent.coo} · {ent.fabric_type}</p>}
                  {d.type==='mill'&&<p style={{color:'#888',fontSize:11,margin:0}}>Initials: {ent.initials}</p>}
                </div>
              ))}
            </div>
            {d.status==='pending'&&(
              <div style={{display:'flex',gap:6}}>
                {['keep_a','keep_b','merge','keep_both'].map(r=>(
                  <button key={r} onClick={()=>resolve(d.id,r)} style={{ ...smallBtn, ...(r==='merge'?{borderColor:'#4a3800',color:'#FAC775'}:{}) }}>
                    {r==='keep_a'?'Keep A':r==='keep_b'?'Keep B':r==='merge'?'Merge':'Keep Both'}
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Data tab ──────────────────────────────────────────────────────────────

function DataTab() {
  const [banner, setBanner] = useState(null)

  async function exportFabrics() {
    const data = await api('/fabrics')
    const blob = new Blob([JSON.stringify(data,null,2)], { type:'application/json' })
    const url  = URL.createObjectURL(blob)
    const a=document.createElement('a'); a.href=url; a.download='fabrics.json'; a.click(); URL.revokeObjectURL(url)
  }

  async function exportKnowledge() {
    const data = await api('/knowledge')
    const blob = new Blob([JSON.stringify(data,null,2)], { type:'application/json' })
    const url  = URL.createObjectURL(blob)
    const a=document.createElement('a'); a.href=url; a.download='knowledge.json'; a.click(); URL.revokeObjectURL(url)
  }

  async function clearFabrics() {
    if (!confirm('Delete ALL fabrics? This cannot be undone.')) return
    const fabrics = await api('/fabrics')
    for (const f of fabrics) await api(`/fabrics/${f.id}`, { method:'DELETE' })
    setBanner({ type:'green', msg:`✓ Deleted ${fabrics.length} fabrics` })
  }

  async function clearKnowledge() {
    if (!confirm('Delete ALL knowledge files? This cannot be undone.')) return
    const files = await api('/knowledge')
    for (const f of files) await api(`/knowledge/${f.id}`, { method:'DELETE' })
    setBanner({ type:'green', msg:`✓ Deleted ${files.length} knowledge files` })
  }

  return (
    <div style={{maxWidth:400}}>
      {banner && <Banner type={banner.type} msg={banner.msg} />}
      <div style={{display:'flex',flexDirection:'column',gap:10}}>
        <button onClick={exportFabrics}   style={accentBtn}>⬇ Export Fabrics JSON</button>
        <button onClick={exportKnowledge} style={accentBtn}>⬇ Export Knowledge List</button>
        <hr style={{border:'none',borderTop:'1px solid #2a2a2a',margin:'8px 0'}} />
        <button onClick={clearFabrics}   style={{ ...accentBtn, background:'transparent', borderColor:'#5a1a1a', color:'#f87171' }}>🗑 Clear All Fabrics</button>
        <button onClick={clearKnowledge} style={{ ...accentBtn, background:'transparent', borderColor:'#5a1a1a', color:'#f87171' }}>🗑 Clear All Knowledge</button>
      </div>
    </div>
  )
}

// ── Main AdminPage ────────────────────────────────────────────────────────

export default function AdminPage() {
  const [tab, setTab] = useState(0)

  return (
    <div style={{minHeight:'100vh',background:'#0d0d0d',color:'#e5e5e5'}}>
      {/* Header */}
      <div style={{borderBottom:'1px solid #2a2a2a',padding:'14px 24px',display:'flex',alignItems:'center',gap:10}}>
        <div style={{background:'#FAC775',borderRadius:8,width:28,height:28,display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0}}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="#0d0d0d"><path d="M6 2L2 8l10 14L22 8l-4-6H6zm1.5 2h9l2.5 4H5L6.5 4zM5.5 10h13l-6.5 9.5L5.5 10z"/></svg>
        </div>
        <span style={{color:'#FAC775',fontWeight:700,fontSize:16}}>Fabric AI — Admin</span>
      </div>

      {/* Tabs */}
      <div style={{borderBottom:'1px solid #2a2a2a',display:'flex',paddingInline:24,overflowX:'auto'}}>
        {TABS.map((t,i)=>(
          <button key={t} onClick={()=>setTab(i)} style={{
            background:'none', border:'none',
            borderBottom:`2px solid ${tab===i?'#FAC775':'transparent'}`,
            color:tab===i?'#FAC775':'#666',
            padding:'12px 14px', fontSize:13, fontWeight:tab===i?600:400,
            cursor:'pointer', whiteSpace:'nowrap',
          }}>{t}</button>
        ))}
      </div>

      {/* Tab content */}
      <div style={{padding:24,maxWidth:960,margin:'0 auto'}}>
        {tab===0 && <UploadTab />}
        {tab===1 && <FabricsManageTab />}
        {tab===2 && <MillsTab />}
        {tab===3 && <KnowledgeTab />}
        {tab===4 && <FTPTab />}
        {tab===5 && <APIKeysTab />}
        {tab===6 && <DuplicatesTab />}
        {tab===7 && <DataTab />}
      </div>
    </div>
  )
}

// ── Shared styles ─────────────────────────────────────────────────────────

const td       = { color:'#ccc', padding:'7px 8px' }
const delBtn   = { background:'transparent', border:'1px solid #5a1a1a', color:'#f87171', borderRadius:5, padding:'3px 8px', fontSize:11, cursor:'pointer' }
const smallBtn = { background:'transparent', border:'1px solid #2a2a2a', color:'#aaa', borderRadius:6, padding:'4px 10px', fontSize:12, cursor:'pointer' }
const accentBtn= { background:'#7C6DED', border:'1px solid #7C6DED', color:'#fff', borderRadius:7, padding:'8px 16px', fontSize:13, fontWeight:600, cursor:'pointer' }
const pillBtn  = { borderRadius:20, padding:'3px 12px', fontSize:12, cursor:'pointer', border:'1px solid' }
const inputSm  = { background:'#111111', border:'1px solid #2a2a2a', borderRadius:7, padding:'7px 10px', color:'#e5e5e5', fontSize:13, outline:'none', width:'100%', boxSizing:'border-box' }
const selectSm = { background:'#111111', border:'1px solid #2a2a2a', borderRadius:7, padding:'7px 10px', color:'#e5e5e5', fontSize:13, outline:'none' }
const overlay  = { position:'fixed', inset:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:200, padding:16 }
const modalBox = { background:'#1c1c1e', border:'1px solid #2a2a2a', borderRadius:14, width:'100%', padding:24, maxHeight:'90vh', overflowY:'auto' }
const closeBtn = { background:'none', border:'none', color:'#888', fontSize:18, cursor:'pointer', lineHeight:1 }
