import { useState } from 'react'
import { useApp } from '../context/AppContext'
import { extractRoleInput } from '../context/bedrock'
import { isAdmin, myRoleId } from '../context/awsAuth'
import './InputsPage.css'

const FLAG_OPTIONS = [
  { value: 'red',   emoji: '🔴', label: 'Blocking' },
  { value: 'amber', emoji: '🟡', label: 'Concern'  },
  { value: 'green', emoji: '🟢', label: 'Aligned'  },
]

function ExtractedFields({ extracted }) {
  if (!extracted) return null
  const fields = [
    { key: 'concern',   label: 'Concern'   },
    { key: 'need',      label: 'Need'      },
    { key: 'solution',  label: 'Solution'  },
    { key: 'rationale', label: 'Rationale' },
  ]
  return (
    <div className="extracted-panel">
      <div className="extracted-title">Extracted from your input</div>
      <div className="extracted-grid">
        {fields.map(f => (
          <div key={f.key} className="extracted-field">
            <div className="ext-lbl">{f.label}</div>
            <div className={`ext-val${!extracted[f.key] ? ' ext-missing' : ''}`}>
              {extracted[f.key] || 'Not captured'}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ChatPanel({ role }) {
  const { inputs, updateInput, saveRoleInput, saveAssessment } = useApp()
  const existing = inputs[role.id] || {}
  const flag     = existing.flag || 'amber'

  const [text, setText]           = useState(existing.raw || '')
  const [saving, setSaving]       = useState(false)
  const [validating, setValidating] = useState(false)
  const [feedback, setFeedback]   = useState(null)   // string | null — shown when extraction finds gaps
  const [saveError, setSaveError] = useState(null)

  const setFlag = (f) => updateInput(role.id, { flag: f })

  const handleSend = async () => {
    if (!text.trim()) return

    setSaveError(null)
    setFeedback(null)
    setSaving(true)

    // ── Step 1: save raw text to DB regardless of validation outcome ──
    await saveRoleInput(role.id, { raw: text.trim() })
    setSaving(false)

    // ── Step 2: validate and extract via Bedrock ──────────────────────
    setValidating(true)
    const result = await extractRoleInput(role.label, text.trim())
    setValidating(false)

    if (result.error) {
      // Bedrock unavailable — save succeeded, validation skipped
      setSaveError(result.error)
      return
    }

    if (result.valid) {
      // All four fields present — mark perspective as complete and persist assessment
      updateInput(role.id, { extracted: result })
      const { concern, need, solution, rationale } = result
      saveAssessment(role.id, { concern, need, solution, rationale })
      setFeedback(null)
    } else {
      // Some fields missing — show specific feedback, do not mark complete
      updateInput(role.id, { extracted: null })
      setFeedback(result.feedback)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend() }
  }

  const isBusy = saving || validating

  return (
    <div className="convo-panel">
      <div className="convo-header">
        <span className="convo-dot" style={{ background: role.color }} />
        <div>
          <div className="convo-name">{role.label}</div>
          <div className="convo-hint">{role.opening}</div>
        </div>
        {saving    && <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-faint)' }}>Saving…</span>}
        {validating && <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-faint)' }}>Checking…</span>}
        {saveError && !saving && !validating && (
          <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--color-text-danger)' }}>⚠ {saveError}</span>
        )}
      </div>

      <div className="flag-strip">
        <span className="flag-label">Flag</span>
        {FLAG_OPTIONS.map(f => (
          <button
            key={f.value}
            className={`flag-btn${flag === f.value ? ` sel-${f.value}` : ''}`}
            onClick={() => setFlag(f.value)}
          >
            {f.emoji} {f.label}
          </button>
        ))}
      </div>

      <div className="chat-input-row">
        <textarea
          className="chat-ta"
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Describe your concerns, what the project needs, what you recommend, and why…"
          rows={6}
          disabled={isBusy}
        />
        <button className="chat-send" onClick={handleSend} disabled={isBusy || !text.trim()}>
          {saving ? 'Saving…' : validating ? 'Checking…' : 'Submit ↗'}
        </button>
      </div>

      {feedback && (
        <div className="feedback-panel">
          <span className="feedback-icon">💬</span>
          <span className="feedback-text">{feedback}</span>
        </div>
      )}

      <ExtractedFields extracted={existing.extracted} />

      <div className="btn-row" style={{ marginTop: 12 }}>
        <span style={{ flex: 1, fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-faint)' }}>
          {existing.extracted ? '✓ Perspective captured' : feedback ? '⚠ Please revise your input' : 'Submit your input above'}
        </span>
        <button
          className="btn btn-primary btn-sm"
          disabled={!existing.extracted}
          onClick={() => {}}
        >
          Save perspective ✓
        </button>
      </div>
    </div>
  )
}

export default function InputsPage() {
  const { inputs, roles: allRoles } = useApp()
  const admin = isAdmin()

  // Non-admins only ever see the one role their account is tied to
  // (custom:role_id) — admins see and can switch between every role,
  // exactly as before.
  const visibleRoles = admin ? allRoles : allRoles.filter(r => r.id === myRoleId())

  const [activeRole, setActiveRole] = useState(visibleRoles[0]?.id)
  const role = visibleRoles.find(r => r.id === activeRole) ?? visibleRoles[0]

  if (!role) {
    return (
      <div className="page-content fade-up">
        <div className="label accent">Team perspectives</div>
        <div className="progress-note">No role is assigned to your account yet — contact an admin.</div>
      </div>
    )
  }

  return (
    <div className="page-content fade-up">
      <div className="label accent">Team perspectives</div>

      {admin && (
        <div className="role-tabs">
          {allRoles.map(r => {
            const done = !!inputs[r.id]?.extracted
            return (
              <button
                key={r.id}
                className={`role-tab${activeRole === r.id ? ' active' : ''}${done ? ' done' : ''}`}
                onClick={() => setActiveRole(r.id)}
              >
                <span className="role-tab-dot" style={{ background: r.color }} />
                {r.label}
                {done && <span className="role-tab-check">✓</span>}
              </button>
            )
          })}
        </div>
      )}

      <ChatPanel key={role.id} role={role} />
    </div>
  )
}
