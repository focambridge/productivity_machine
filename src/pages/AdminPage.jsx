import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { runSynthesis, toneLabel } from '../context/synthesis'
import { makeRoleId } from '../context/roles'
import { inviteRoleUser } from '../context/cognitoAdmin'
import './AdminPage.css'

const PRESETS = {
  'Equal':     { ux: 17, eng: 17, ped: 17, pm: 17, biz: 16, sales: 16 },
  'Startup':   { ux: 10, eng: 12, ped:  5, pm: 10, biz: 35, sales: 28 },
  'Academic':  { ux: 22, eng: 10, ped: 35, pm:  8, biz: 15, sales: 10 },
  'Technical': { ux: 12, eng: 32, ped: 10, pm: 28, biz: 12, sales:  6 },
  'Sales-led': { ux:  8, eng: 10, ped:  5, pm: 10, biz: 27, sales: 40 },
}

const FLAG_ICONS = { red: '🔴', amber: '🟡', green: '🟢' }
const SWATCHES = ['#8B5CF6', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#EC4899']

export default function AdminPage() {
  const navigate = useNavigate()
  const {
    roles, rolesLocked, addRole, updateRole, removeRole,
    inputs, weights, saveWeights, weightMode, setWeightMode,
    tone, saveTone,
    projectContext, projectId, submittedCount, iteration,
    resetSession, addSynthesis,
  } = useApp()

  const [locks, setLocks]               = useState({ ux: false, eng: false, ped: false, pm: false, biz: false, sales: false })
  const [expandedRole, setExpandedRole] = useState(null)
  const [activePreset, setActivePreset] = useState('Equal')
  const [isSynthesising, setIsSynthesising] = useState(false)
  const [progressEvents, setProgressEvents] = useState([])
  const [newRoleLabel, setNewRoleLabel] = useState('')
  const [newRoleEmail, setNewRoleEmail] = useState('')
  const [newRoleColor, setNewRoleColor] = useState(SWATCHES[0])
  const [roleBusy, setRoleBusy]         = useState(false)
  const [roleActionError, setRoleActionError] = useState(null)
  const [inviteDrafts, setInviteDrafts] = useState({})    // { [roleId]: email being typed for an existing, un-invited role }
  const [invitingRoleId, setInvitingRoleId] = useState(null)

  // Presets are hardcoded to the original six role ids — only show the
  // ones whose keys actually match this project's current roles.
  const roleIdKey = roles.map(r => r.id).sort().join(',')
  const availablePresets = Object.keys(PRESETS).filter(
    name => Object.keys(PRESETS[name]).sort().join(',') === roleIdKey
  )

  const total        = Object.values(weights).reduce((a, b) => a + b, 0)
  const allSubmitted = roles.every(r => !!inputs[r.id]?.extracted)

  const handleSlide = (id, val) => {
    const newVal = parseInt(val)
    const delta  = newVal - (weights[id] || 0)
    const others = roles.map(r => r.id).filter(i => i !== id && !locks[i])
    const updated = { ...weights, [id]: newVal }
    if (others.length && delta !== 0) {
      let rem = -delta
      others.forEach((oid, i) => {
        const share = i === others.length - 1 ? rem : Math.round(rem / (others.length - i))
        updated[oid] = Math.max(0, (updated[oid] || 0) + share)
        rem -= share
      })
    }
    saveWeights(updated)
    setActivePreset(null)
  }

  const applyPreset = (name) => {
    saveWeights({ ...PRESETS[name] })
    setLocks({ ux: false, eng: false, ped: false, pm: false, biz: false, sales: false })
    setActivePreset(name)
  }

  const toggleLock = (id) => setLocks(l => ({ ...l, [id]: !l[id] }))

  const handleAddRole = async () => {
    if (!newRoleLabel.trim() || rolesLocked) return
    setRoleBusy(true)
    setRoleActionError(null)

    // Computed here (not left to roles.jsx's default) so we know the exact
    // id up front and can use it for the Cognito invite below.
    const roleId = makeRoleId(newRoleLabel.trim(), roles)
    const email  = newRoleEmail.trim()

    const created = await addRole({ id: roleId, label: newRoleLabel.trim(), color: newRoleColor, opening: '' })

    if (created && email) {
      const result = await inviteRoleUser(email, projectId, roleId)
      if (result.ok) {
        await updateRole(roleId, { assigned_email: email })
      } else {
        setRoleActionError(result.error)
      }
    }

    setNewRoleLabel('')
    setNewRoleEmail('')
    setRoleBusy(false)
  }

  // For a role that was added without an email (or predates this feature) —
  // invite someone to it after the fact.
  const handleInviteExisting = async (roleId) => {
    const email = (inviteDrafts[roleId] || '').trim()
    if (!email) return

    setInvitingRoleId(roleId)
    setRoleActionError(null)

    const result = await inviteRoleUser(email, projectId, roleId)
    if (result.ok) {
      await updateRole(roleId, { assigned_email: email })
      setInviteDrafts(prev => { const { [roleId]: _omit, ...rest } = prev; return rest })
    } else {
      setRoleActionError(result.error)
    }
    setInvitingRoleId(null)
  }

  const handleRemoveRole = async (roleId) => {
    if (rolesLocked || roles.length <= 1) return
    setRoleBusy(true)
    await removeRole(roleId)
    setRoleBusy(false)
  }

  const handleRunSynthesis = async () => {
    setIsSynthesising(true)
    setProgressEvents([])
    console.log('[AdminPage] handleRunSynthesis → starting synthesis')

    const onProgress = (event) => {
      console.log(`[AdminPage] progress: ${event.stage} — ${event.message}`)
      setProgressEvents(prev => [...prev, { ...event, id: Date.now() + Math.random() }])
    }

    const { analysis, report, error } = await runSynthesis(
      projectContext,
      inputs,
      roles,
      weights,
      tone,
      projectId,
      iteration,
      onProgress,
    )

    if (error) {
      console.error('[AdminPage] handleRunSynthesis → synthesis failed:', error)
      onProgress({ stage: 'error', message: 'Something went wrong', detail: error })
      setTimeout(() => { setIsSynthesising(false); setProgressEvents([]) }, 3000)
      return
    }

    console.log('[AdminPage] handleRunSynthesis → complete, navigating to reports')
    addSynthesis({ analysis, report })
    setTimeout(() => {
      setIsSynthesising(false)
      setProgressEvents([])
      navigate('/reports')
    }, 1200)
  }

  return (
    <div className="page-content fade-up">
      <div className="label accent">Session control</div>

      {/* ── Roles ── */}
      <div className="card fade-up" style={{ marginBottom: 16 }}>
        <div className="card-title-row">
          <span className="card-title">Roles</span>
          <span className={`tag ${rolesLocked ? 'tag-amber' : 'tag-green'}`}>
            {rolesLocked ? 'Locked' : 'Editable'}
          </span>
        </div>
        {rolesLocked && (
          <div className="progress-note" style={{ marginBottom: 10 }}>
            Roles lock once the team starts submitting — this project has begun.
          </div>
        )}

        <div className="sub-list">
          {roles.map(r => (
            <div key={r.id} className="sub-item">
              <div className="sub-item-header">
                <span className="sub-dot" style={{ background: r.color }} />
                <span className="sub-name">{r.label}</span>
                {r.assigned_email ? (
                  <span className="sub-empty" style={{ marginLeft: 8 }}>→ {r.assigned_email}</span>
                ) : (
                  <span className="sub-empty" style={{ marginLeft: 8, color: 'var(--amber)' }}>not invited yet</span>
                )}
                {!rolesLocked && (
                  <button
                    className="pc-delete-btn"
                    style={{ marginLeft: 'auto' }}
                    disabled={roleBusy || roles.length <= 1}
                    onClick={() => handleRemoveRole(r.id)}
                  >Remove</button>
                )}
              </div>

              {!rolesLocked && !r.assigned_email && (
                <div className="npf-row" style={{ marginTop: 8, marginLeft: 20 }}>
                  <input
                    type="email"
                    className="npf-input"
                    placeholder="Invite by email…"
                    value={inviteDrafts[r.id] || ''}
                    onChange={e => setInviteDrafts(prev => ({ ...prev, [r.id]: e.target.value }))}
                    disabled={invitingRoleId === r.id}
                  />
                  <button
                    className="btn btn-sm"
                    disabled={invitingRoleId === r.id || !(inviteDrafts[r.id] || '').trim()}
                    onClick={() => handleInviteExisting(r.id)}
                  >
                    {invitingRoleId === r.id ? 'Sending…' : 'Invite'}
                  </button>
                </div>
              )}
            </div>
          ))}
          {roles.length === 0 && (
            <div className="progress-note">No roles yet — add one below to get started.</div>
          )}
        </div>

        {!rolesLocked && (
          <div className="npf-row" style={{ marginTop: 12 }}>
            <input
              type="text"
              className="npf-input"
              placeholder="New role name…"
              value={newRoleLabel}
              onChange={e => setNewRoleLabel(e.target.value)}
              disabled={roleBusy}
            />
            <input
              type="email"
              className="npf-input"
              placeholder="Invite by email (optional)…"
              value={newRoleEmail}
              onChange={e => setNewRoleEmail(e.target.value)}
              disabled={roleBusy}
            />
            <div style={{ display: 'flex', gap: 6 }}>
              {SWATCHES.map(c => (
                <button
                  key={c}
                  onClick={() => setNewRoleColor(c)}
                  style={{
                    width: 20, height: 20, borderRadius: '50%', background: c,
                    border: newRoleColor === c ? '2px solid var(--text)' : '2px solid transparent',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
            <button className="btn btn-primary btn-sm" disabled={roleBusy || !newRoleLabel.trim()} onClick={handleAddRole}>
              {roleBusy ? 'Adding…' : '+ Add'}
            </button>
          </div>
        )}

        {roleActionError && (
          <div className="npf-error" style={{ marginTop: 10 }}>{roleActionError}</div>
        )}
      </div>

      {/* ── Report tone ── */}
      <div className="card fade-up" style={{ marginBottom: 16 }}>
        <div className="card-title-row">
          <span className="card-title">Report tone</span>
          <span className="tag tag-gold">{toneLabel(tone)}</span>
        </div>
        <div className="progress-note" style={{ marginBottom: 10 }}>
          Controls the register of the narrative report and synthesis — relaxed and informal at one end, businesslike and formal at the other.
        </div>
        <input
          type="range" min={0} max={100} step={10}
          value={tone}
          onChange={e => saveTone(parseInt(e.target.value))}
          style={{ width: '100%' }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontFamily: 'var(--font-mono)', fontSize: 9, color: 'var(--card-txt-4)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          <span>Relaxed &amp; informal</span>
          <span>Businesslike &amp; formal</span>
        </div>
      </div>

      <div className="admin-grid">

        {/* ── Submissions ── */}
        <div className="card fade-up">
          <div className="card-title-row">
            <span className="card-title">Submissions</span>
            <span className={`tag ${allSubmitted ? 'tag-green' : 'tag-amber'}`}>
              {submittedCount} / {roles.length}
            </span>
          </div>
          <div className="progress-track" style={{ marginTop: 10 }}>
            <div className="progress-fill" style={{ width: `${(submittedCount / roles.length) * 100}%` }} />
          </div>
          <div className="progress-note">{submittedCount} of {roles.length} roles submitted · Iter {iteration}</div>

          <div className="sub-list">
            {roles.map(r => {
              const s  = inputs[r.id]
              const ex = s?.extracted || {}
              return (
                <div key={r.id} className={`sub-item${expandedRole === r.id ? ' open' : ''}`}>
                  <div
                    className="sub-item-header"
                    onClick={() => s && setExpandedRole(expandedRole === r.id ? null : r.id)}
                  >
                    <span className="sub-dot" style={{ background: r.color }} />
                    <span className="sub-name">{r.label}</span>
                    {s?.extracted ? (
                      <>
                        <span className="sub-flag">{FLAG_ICONS[s.flag] || '🟡'}</span>
                        <span className="sub-goal">{ex.concern || 'submitted'}</span>
                        <span className="sub-chevron">{expandedRole === r.id ? '▴' : '▾'}</span>
                      </>
                    ) : s ? (
                      <span className="sub-empty">Input saved — not yet validated</span>
                    ) : (
                      <span className="sub-empty">No submission yet</span>
                    )}
                  </div>
                  {expandedRole === r.id && s?.extracted && (
                    <div className="sub-detail">
                      {[
                        { k: 'concern',   l: 'Concern'   },
                        { k: 'need',      l: 'Need'      },
                        { k: 'solution',  l: 'Solution'  },
                        { k: 'rationale', l: 'Rationale' },
                      ].map(f => (
                        <div key={f.k} className="sub-detail-field">
                          <div className="sdf-label">{f.l}</div>
                          <div className="sdf-value">{ex[f.k] || '—'}</div>
                        </div>
                      ))}
                      <div className="sub-raw">
                        <div className="sdf-label">Raw input</div>
                        <div className="sub-raw-val">{s.raw || '—'}</div>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* ── Weights ── */}
        <div className="card fade-up fade-up-1">
          <div className="card-title-row">
            <span className="card-title">Stakeholder weights</span>
          </div>

          <div className="mode-row">
            <button
              className={`mode-btn${weightMode === 'actual' ? ' active' : ''}`}
              onClick={() => setWeightMode('actual')}
            >Actual</button>
            <button
              className={`mode-btn${weightMode === 'experiment' ? ' active' : ''}`}
              onClick={() => setWeightMode('experiment')}
            >Experiment</button>
          </div>

          <div className="preset-row">
            {availablePresets.map(name => (
              <button
                key={name}
                className={`preset-btn${activePreset === name ? ' active' : ''}`}
                onClick={() => applyPreset(name)}
              >{name}</button>
            ))}
          </div>

          <div className="weight-list">
            {roles.map(r => (
              <div key={r.id} className="weight-row">
                <span className="wr-dot" style={{ background: r.color }} />
                <span className="wr-name">{r.label}</span>
                <input
                  type="range" min={0} max={100} step={1}
                  value={weights[r.id] || 0}
                  onChange={e => handleSlide(r.id, e.target.value)}
                />
                <span className="wr-pct">{weights[r.id] || 0}%</span>
                <button
                  className={`wr-lock${locks[r.id] ? ' locked' : ''}`}
                  onClick={() => toggleLock(r.id)}
                  title="Lock weight"
                >
                  {locks[r.id] ? '🔒' : '○'}
                </button>
              </div>
            ))}
          </div>

          <div className="weight-bar">
            {roles.map(r => (
              <div
                key={r.id}
                className="wb-seg"
                style={{ width: `${weights[r.id] || 0}%`, background: r.color }}
                title={`${r.label}: ${weights[r.id]}%`}
              >
                {(weights[r.id] || 0) > 8 ? r.id : ''}
              </div>
            ))}
          </div>

          <div className="weight-total">
            Total:&nbsp;
            <span className={total === 100 ? 'total-ok' : 'total-bad'}>{total}%</span>
            {total !== 100 && <span className="total-warn">&nbsp;⚠ must equal 100</span>}
          </div>
        </div>
      </div>

      {/* ── Context summary ── */}
      <div className="card fade-up fade-up-2" style={{ marginBottom: 10 }}>
        <div className="card-title-row" style={{ marginBottom: 10 }}>
          <span className="card-title">Context summary</span>
          <span className="tag tag-gold">Iter {iteration}</span>
        </div>
        <div className="ctx-summary">
          {[
            { k: 'problem',  color: 'var(--blue)',  l: 'Problem'  },
            { k: 'ideal',    color: 'var(--green)', l: 'Ideal'    },
            { k: 'expected', color: 'var(--amber)', l: 'Expected' },
          ].map(f => (
            <div key={f.k} className="ctx-sum-row">
              <span className="ctx-sum-label" style={{ color: f.color }}>{f.l}</span>
              <span className="ctx-sum-val">{projectContext[f.k]}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ── Run band ── */}
      <div className="run-band fade-up fade-up-3">
        <div className="run-text">
          <div className="run-title">
            {allSubmitted
              ? 'All perspectives captured — ready to synthesise'
              : submittedCount === 0
              ? 'No inputs yet — add perspectives on the Inputs page'
              : `${roles.length - submittedCount} perspective${roles.length - submittedCount > 1 ? 's' : ''} still need completing`}
          </div>
          <div className="run-sub">
            {submittedCount} of {roles.length} submitted · {activePreset || 'Custom'} weights
            · {weightMode} mode · Iteration {iteration}
          </div>
        </div>
        <div className="run-actions">
          <button
            className="btn btn-sm btn-danger"
            onClick={() => { if (window.confirm('Reset the entire session?')) resetSession() }}
          >Reset</button>
          <button
            className="btn btn-primary"
            disabled={!allSubmitted || isSynthesising || total !== 100}
            onClick={handleRunSynthesis}
          >
            {isSynthesising
              ? <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className="spinner" />Running…</span>
              : 'Run synthesis ↗'}
          </button>
        </div>
      </div>

      {/* ── Synthesis progress overlay ── */}
      {isSynthesising && (
        <div className="synthesis-overlay">
          <div className="synthesis-modal">
            <div className="synthesis-modal-header">
              <span className="spinner" />
              <span className="synthesis-modal-title">Running synthesis</span>
            </div>
            <div className="synthesis-modal-body">
              {progressEvents.map((e, i) => (
                <div
                  key={e.id}
                  className={`synthesis-event${e.stage === 'error' ? ' synthesis-event-error' : i === progressEvents.length - 1 ? ' synthesis-event-active' : ' synthesis-event-done'}`}
                >
                  <span className="se-icon">
                    {e.stage === 'error' ? '✕' : i === progressEvents.length - 1 ? '◎' : '✓'}
                  </span>
                  <div className="se-text">
                    <div className="se-message">{e.message}</div>
                    {e.detail && <div className="se-detail">{e.detail}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}