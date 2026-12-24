import React, { useEffect, useState, useMemo } from 'react'
import { Trash2, AlertTriangle, ChevronDown, ChevronUp, CheckSquare, Square } from 'lucide-react'
import type { Trade, JournalEntry } from '../../electron/types'
import { formatDate, riskReward } from '../utils'

interface Row { trade: Trade; journal: JournalEntry | null }

type OutcomeFilter = 'all' | 'win' | 'loss' | 'breakeven' | 'unknown'
type DirectionFilter = 'all' | 'BUY' | 'SELL'
type DisciplineFilter = 'all' | 'broke' | 'clean'

export default function JournalPage() {
  const [rows, setRows]           = useState<Row[]>([])
  const [loading, setLoading]     = useState(true)
  const [selected, setSelected]   = useState<Set<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null)

  // Filters
  const [outcome, setOutcome]       = useState<OutcomeFilter>('all')
  const [direction, setDirection]   = useState<DirectionFilter>('all')
  const [discipline, setDiscipline] = useState<DisciplineFilter>('all')
  const [search, setSearch]         = useState('')

  useEffect(() => {
    load()
    return window.api.onJournalSaved(load)
  }, [])

  async function load() {
    setLoading(true)
    const [trades, journals] = await Promise.all([window.api.getAllTrades(), window.api.getAllJournal()])
    const jMap = new Map(journals.map(j => [j.tradeId, j]))
    setRows(
      trades
        .filter(t => t.status !== 'active')
        .map(t => ({ trade: t, journal: jMap.get(t.id) ?? null }))
    )
    setSelected(new Set())
    setLoading(false)
  }

  const filtered = useMemo(() => rows.filter(({ trade, journal }) => {
    if (outcome !== 'all' && journal?.outcome !== outcome) return false
    if (direction !== 'all' && trade.direction !== direction) return false
    if (discipline === 'broke' && !trade.brokeDisc) return false
    if (discipline === 'clean' && trade.brokeDisc) return false
    if (search && !trade.symbol.toUpperCase().includes(search.toUpperCase())) return false
    return true
  }), [rows, outcome, direction, discipline, search])

  function toggleSelect(id: string) {
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  function toggleAll() {
    if (selected.size === filtered.length) setSelected(new Set())
    else setSelected(new Set(filtered.map(r => r.trade.id)))
  }

  async function doDelete(ids: string[]) {
    await window.api.deleteJournal(ids)
    setConfirmDelete(null)
    load()
  }

  if (loading) return <div className="page-title">Loading...</div>

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <h1 className="page-title" style={{ marginBottom: 0 }}>Journal</h1>
        {selected.size > 0 && (
          <button className="btn btn-danger" onClick={() => setConfirmDelete([...selected])}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Trash2 size={14} /> Delete {selected.size} selected
          </button>
        )}
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 20, alignItems: 'center' }}>
        <input
          placeholder="Search symbol…"
          value={search} onChange={e => setSearch(e.target.value)}
          style={{ background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:8,
            padding:'8px 12px', color:'var(--text-primary)', fontSize:13, outline:'none', width:140 }} />

        <FilterSelect label="Outcome" value={outcome} onChange={v => setOutcome(v as OutcomeFilter)}
          options={['all','win','loss','breakeven','unknown']} />
        <FilterSelect label="Direction" value={direction} onChange={v => setDirection(v as DirectionFilter)}
          options={['all','BUY','SELL']} />
        <FilterSelect label="Discipline" value={discipline} onChange={v => setDiscipline(v as DisciplineFilter)}
          options={['all','broke','clean']} labels={['All','Broke','Clean']} />

        {rows.length > 0 && (
          <button onClick={() => setConfirmDelete(rows.map(r => r.trade.id))}
            style={{ marginLeft:'auto', display:'flex', alignItems:'center', gap:5,
              background:'transparent', border:'1px solid var(--border)', borderRadius:8,
              padding:'7px 12px', color:'var(--text-muted)', fontSize:12, cursor:'pointer' }}>
            <Trash2 size={12} /> Clear all
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign:'center', color:'var(--text-muted)', padding:'48px' }}>
          {rows.length === 0 ? 'No completed trades yet.' : 'No entries match your filters.'}
        </div>
      ) : (
        <>
          {/* Select all row */}
          <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10, padding:'0 4px' }}>
            <button onClick={toggleAll} style={{ background:'none', border:'none', cursor:'pointer',
              color: selected.size === filtered.length ? 'var(--accent)' : 'var(--text-muted)', display:'flex' }}>
              {selected.size === filtered.length
                ? <CheckSquare size={16} /> : <Square size={16} />}
            </button>
            <span style={{ fontSize:12, color:'var(--text-muted)' }}>
              {selected.size > 0 ? `${selected.size} of ${filtered.length} selected` : `${filtered.length} entries`}
            </span>
          </div>

          {filtered.map(({ trade, journal }) => (
            <JournalCard
              key={trade.id}
              trade={trade}
              journal={journal}
              selected={selected.has(trade.id)}
              onSelect={() => toggleSelect(trade.id)}
              onDelete={() => setConfirmDelete([trade.id])}
            />
          ))}
        </>
      )}

      {/* Confirm delete modal */}
      {confirmDelete && (
        <div style={{
          position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', display:'flex',
          alignItems:'center', justifyContent:'center', zIndex:999,
        }}>
          <div style={{ background:'var(--bg-card)', border:'1px solid var(--border)', borderRadius:12,
            padding:28, maxWidth:380, width:'90%' }}>
            <h3 style={{ marginBottom:10 }}>Delete {confirmDelete.length} {confirmDelete.length === 1 ? 'entry' : 'entries'}?</h3>
            <p style={{ color:'var(--text-muted)', fontSize:13, marginBottom:20 }}>
              This removes the trade and journal entry permanently. Cannot be undone.
            </p>
            <div style={{ display:'flex', gap:10 }}>
              <button className="btn btn-ghost" style={{ flex:1 }} onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button className="btn btn-danger" style={{ flex:1 }} onClick={() => doDelete(confirmDelete)}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Journal card ──────────────────────────────────────────────────────────────

function JournalCard({ trade, journal, selected, onSelect, onDelete }: {
  trade: Trade; journal: JournalEntry | null
  selected: boolean; onSelect: () => void; onDelete: () => void
}) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="card" style={{
      marginBottom: 10,
      borderColor: selected ? 'var(--accent)' : 'var(--border)',
      transition: 'border-color 0.15s',
    }}>
      <div style={{ display:'flex', alignItems:'flex-start', gap:10 }}>
        {/* Checkbox */}
        <button onClick={onSelect} style={{ background:'none', border:'none', cursor:'pointer',
          color: selected ? 'var(--accent)' : 'var(--text-muted)', marginTop:2, flexShrink:0 }}>
          {selected ? <CheckSquare size={16} /> : <Square size={16} />}
        </button>

        <div style={{ flex:1, minWidth:0 }}>
          {/* Header row */}
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
            <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
              <span style={{ fontWeight:800, fontSize:17 }}>{trade.symbol}</span>
              <span className={`badge badge-${trade.direction.toLowerCase()}`}>{trade.direction}</span>
              {trade.brokeDisc && (
                <span className="badge badge-broke">
                  <AlertTriangle size={9} style={{ marginRight:3 }} />Broke Discipline
                </span>
              )}
              {journal && (
                <span style={{
                  fontSize:11, fontWeight:700, padding:'2px 8px', borderRadius:999,
                  background: journal.outcome==='win'?'rgba(34,197,94,0.15)':journal.outcome==='loss'?'rgba(239,68,68,0.15)':'rgba(245,158,11,0.15)',
                  color: journal.outcome==='win'?'#22c55e':journal.outcome==='loss'?'#ef4444':'#f59e0b',
                }}>{journal.outcome.toUpperCase()}</span>
              )}
              {journal?.pnl !== null && journal?.pnl !== undefined && (
                <span style={{ fontSize:13, fontWeight:700, color: journal.pnl>=0?'#22c55e':'#ef4444' }}>
                  {journal.pnl>=0?'+':''}{journal.pnl}
                </span>
              )}
            </div>
            <div style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0 }}>
              <span style={{ color:'var(--text-muted)', fontSize:11 }}>{formatDate(trade.lockedAt)}</span>
              <button onClick={() => setExpanded(e => !e)}
                style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text-muted)' }}>
                {expanded ? <ChevronUp size={15}/> : <ChevronDown size={15}/>}
              </button>
              <button onClick={onDelete}
                style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text-muted)' }}>
                <Trash2 size={14}/>
              </button>
            </div>
          </div>

          {/* Always visible: key stats */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:8 }}>
            <Mini label="Entry" value={trade.entryPrice} />
            <Mini label="SL"    value={trade.stopLoss > 0 ? trade.stopLoss : '—'} />
            <Mini label="TP"    value={trade.takeProfit > 0 ? trade.takeProfit : '—'} />
            <Mini label="R:R"   value={trade.stopLoss > 0 && trade.takeProfit > 0
              ? `1:${riskReward(trade.entryPrice, trade.stopLoss, trade.takeProfit)}` : '—'} />
          </div>

          {!journal && trade.status === 'completed' && (
            <button className="btn btn-ghost" onClick={() => window.api.openJournal(trade.id)}
              style={{ marginTop:12, padding:'6px 12px', fontSize:12 }}>
              Add journal entry
            </button>
          )}

          {/* Expanded: notes + reflection */}
          {expanded && (
            <div style={{ marginTop:12, borderTop:'1px solid var(--border)', paddingTop:12, display:'flex', flexDirection:'column', gap:8 }}>
              {trade.notes && (
                <div style={{ fontSize:13, color:'var(--text-secondary)' }}>
                  <strong style={{ color:'var(--text-primary)' }}>Plan: </strong>{trade.notes}
                </div>
              )}
              {trade.unlockNote && (
                <div style={{ fontSize:13, color:'var(--text-secondary)' }}>
                  <strong style={{ color:'var(--text-primary)' }}>Unlock reason: </strong>{trade.unlockNote}
                </div>
              )}
              {journal?.reflection && (
                <div style={{ fontSize:13, color:'var(--text-secondary)' }}>
                  <strong style={{ color:'var(--text-primary)' }}>Reflection: </strong>{journal.reflection}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function Mini({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <div style={{ fontSize:10, color:'var(--text-muted)', fontWeight:600, textTransform:'uppercase', marginBottom:2 }}>{label}</div>
      <div style={{ fontWeight:700, fontSize:13 }}>{value}</div>
    </div>
  )
}

function FilterSelect({ label, value, onChange, options, labels }: {
  label: string; value: string; onChange: (v: string) => void
  options: string[]; labels?: string[]
}) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)}
      style={{ background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:8,
        padding:'7px 10px', color:'var(--text-primary)', fontSize:13, cursor:'pointer', outline:'none' }}>
      {options.map((o, i) => (
        <option key={o} value={o}>{labels?.[i] ?? (o.charAt(0).toUpperCase()+o.slice(1))}</option>
      ))}
    </select>
  )
}
