import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import './ReportsPage.css'

const METRIC_CLASS = (v) => v >= 65 ? 'good' : v >= 40 ? 'warn' : 'bad'

const TENSION_LABELS = {
  zero_sum:   'zero-sum',
  resolvable: 'resolvable',
  deferred:   'deferred',
}

const URGENCY_COLOUR = {
  immediate:      'var(--red)',
  this_sprint:    'var(--amber)',
  this_quarter:   'var(--green)',
}

const METRIC_EXPLAINERS = {
  agreement:  `How much the team's positions align on core goals and priorities. Derived from the overlap between role needs, solutions, and stated non-negotiables.`,
  tension:    `The volume and severity of unresolved conflict between roles. High tension isn't always bad — it flags decisions that need to be made.`,
  momentum:   `The team's collective capacity to move forward. Reflects clarity of ownership, absence of blockers, and willingness to act.`,
  clarity:    `How well-defined the path forward is. Low clarity means decisions are outstanding or scope is still contested.`,
}

// ── Charts ────────────────────────────────────────────────────

function RoleAlignmentRadar({ roleAlignment, roles }) {
  if (!roleAlignment) return null
  const entries = roles.map(r => ({
    label: r.label,
    score: roleAlignment[r.label]?.score ?? 50,
    color: r.color,
    id:    r.id,
  }))

  const cx = 120, cy = 120, r = 90
  const levels = [20, 40, 60, 80, 100]
  const n = entries.length
  const angle = (i) => (i * 2 * Math.PI / n) - Math.PI / 2

  const point = (val, i) => {
    const a = angle(i)
    const d = (val / 100) * r
    return { x: cx + d * Math.cos(a), y: cy + d * Math.sin(a) }
  }

  const labelPoint = (i) => {
    const a = angle(i)
    return { x: cx + (r + 22) * Math.cos(a), y: cy + (r + 22) * Math.sin(a) }
  }

  const polygon = entries.map((e, i) => point(e.score, i))
  const polyStr = polygon.map(p => `${p.x},${p.y}`).join(' ')

  const gridPolygons = levels.map(l =>
    entries.map((_, i) => point(l, i)).map(p => `${p.x},${p.y}`).join(' ')
  )

  const spokes = entries.map((_, i) => point(100, i))

  return (
    <div className="chart-card">
      <div className="chart-title">Role alignment</div>
      <div className="chart-sub">How strongly each role is aligned with the overall project direction</div>
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <svg width={240} height={240} viewBox="0 0 240 240">
          {/* Grid polygons */}
          {gridPolygons.map((pts, i) => (
            <polygon key={i} points={pts} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={0.5} />
          ))}
          {/* Spokes */}
          {spokes.map((p, i) => (
            <line key={i} x1={cx} y1={cy} x2={p.x} y2={p.y} stroke="rgba(255,255,255,0.08)" strokeWidth={0.5} />
          ))}
          {/* Data polygon */}
          <polygon points={polyStr} fill="rgba(200,160,64,0.15)" stroke="var(--gold)" strokeWidth={1.5} />
          {/* Data points */}
          {polygon.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={3.5} fill={entries[i].color} stroke="var(--bg-3)" strokeWidth={1.5} />
          ))}
          {/* Labels */}
          {entries.map((e, i) => {
            const lp = labelPoint(i)
            return (
              <text
                key={i}
                x={lp.x}
                y={lp.y}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={8}
                fontFamily="var(--font-mono)"
                fill={e.color}
                opacity={0.9}
              >
                {e.id.toUpperCase()}
              </text>
            )
          })}
          {/* Score labels */}
          {polygon.map((p, i) => (
            <text
              key={i}
              x={p.x + (p.x > cx ? 8 : p.x < cx ? -8 : 0)}
              y={p.y + (p.y > cy ? 8 : p.y < cy ? -8 : 0)}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={7}
              fontFamily="var(--font-mono)"
              fill="rgba(255,255,255,0.5)"
            >
              {entries[i].score}
            </text>
          ))}
        </svg>
      </div>
    </div>
  )
}

function TensionBreakdown({ tensions }) {
  if (!tensions?.length) return null

  const counts = { resolvable: 0, deferred: 0, zero_sum: 0 }
  tensions.forEach(t => { if (counts[t.type] !== undefined) counts[t.type]++ })
  const total = tensions.length

  const bars = [
    { key: 'resolvable', label: 'Resolvable', color: 'var(--amber)' },
    { key: 'deferred',   label: 'Deferred',   color: 'var(--green)' },
    { key: 'zero_sum',   label: 'Zero-sum',   color: 'var(--red)'   },
  ]

  return (
    <div className="chart-card">
      <div className="chart-title">Tension classification</div>
      <div className="chart-sub">How tensions between roles are categorised — zero-sum tensions need explicit decisions, resolvable ones just need agreement</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
        {bars.map(b => {
          const pct = total > 0 ? Math.round((counts[b.key] / total) * 100) : 0
          return (
            <div key={b.key}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9, color: b.color, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  {b.label}
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9, color: 'var(--card-txt-4)' }}>
                  {counts[b.key]} of {total}
                </span>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: 3, height: 8, overflow: 'hidden' }}>
                <div style={{
                  width: `${pct}%`, height: '100%',
                  background: b.color, borderRadius: 3,
                  opacity: 0.8,
                  transition: 'width 0.6s ease',
                }} />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function DecisionUrgency({ decisions }) {
  if (!decisions?.length) return null

  const groups = {
    immediate:    { label: 'Immediate',    color: 'var(--red)',   items: [] },
    this_sprint:  { label: 'This sprint',  color: 'var(--amber)', items: [] },
    this_quarter: { label: 'This quarter', color: 'var(--green)', items: [] },
  }
  decisions.forEach(d => {
    if (groups[d.urgency]) groups[d.urgency].items.push(d)
  })

  return (
    <div className="chart-card">
      <div className="chart-title">Decision urgency</div>
      <div className="chart-sub">Decisions stacked by urgency — immediate decisions are blocking progress right now</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 14, alignItems: 'flex-end', height: 100 }}>
        {Object.values(groups).map(g => {
          const h = g.items.length > 0 ? Math.max(24, g.items.length * 28) : 8
          return (
            <div key={g.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: g.color, fontWeight: 700 }}>
                {g.items.length}
              </span>
              <div style={{
                width: '100%', height: h, background: g.color,
                borderRadius: '4px 4px 0 0', opacity: 0.75,
                transition: 'height 0.5s ease',
              }} />
              <span style={{
                fontFamily: 'var(--font-mono)', fontSize: 8,
                color: 'var(--card-txt-4)', textAlign: 'center',
                textTransform: 'uppercase', letterSpacing: '0.4px',
              }}>
                {g.label}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Metric explainer strip ────────────────────────────────────

function MetricStrip({ metrics }) {
  const [active, setActive] = useState(null)
  if (!metrics) return null

  return (
    <div className="metric-explainer-strip">
      {['agreement', 'tension', 'momentum', 'clarity'].map(k => (
        <div
          key={k}
          className={`mex-item${active === k ? ' mex-open' : ''}`}
          onClick={() => setActive(active === k ? null : k)}
        >
          <div className="mex-header">
            <span className={`metric-value-sm ${METRIC_CLASS(metrics[k] || 0)}`}>{metrics[k] ?? '—'}</span>
            <span className="mex-label">{k}</span>
            <span className="mex-chevron">{active === k ? '▴' : '▾'}</span>
          </div>
          {active === k && (
            <div className="mex-body">{METRIC_EXPLAINERS[k]}</div>
          )}
        </div>
      ))}
    </div>
  )
}

// ── Gap explainer ─────────────────────────────────────────────

function GapExplainer({ gap }) {
  if (!gap) return null
  const colour = gap.magnitude === 'high' ? 'var(--red)' : gap.magnitude === 'medium' ? 'var(--amber)' : 'var(--green)'
  return (
    <div className="gap-explainer">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9, textTransform: 'uppercase', letterSpacing: '0.5px', color: colour, fontWeight: 700 }}>
          Gap: {gap.magnitude}
        </span>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9, color: 'var(--card-txt-4)' }}>
          ideal vs expected outcome
        </span>
      </div>
      <p style={{ fontSize: 11, color: 'var(--card-txt-3)', lineHeight: 1.6, margin: 0 }}>
        {gap.description}
      </p>
      <p style={{ fontSize: 10, color: 'var(--card-txt-4)', lineHeight: 1.5, marginTop: 6 }}>
        This measures the distance between what the team considers the ideal unconstrained outcome and what they realistically expect to deliver. A high gap means institutional buyers or stakeholders may probe this discrepancy — it should be addressed honestly in external communications.
      </p>
    </div>
  )
}

// ── Existing components ───────────────────────────────────────

function EmptyState() {
  const navigate = useNavigate()
  return (
    <div className="empty-state">
      <div className="empty-icon">◎</div>
      <div className="empty-title">No synthesis yet</div>
      <div className="empty-sub">
        Add team perspectives on the Inputs page, then run synthesis from Admin.
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 16 }}>
        <button className="btn" onClick={() => navigate('/inputs')}>Add inputs</button>
        <button className="btn btn-primary" onClick={() => navigate('/admin')}>Go to Admin ↗</button>
      </div>
    </div>
  )
}

function TradeoffMap({ synthesis, roles }) {
  return (
    <div className="synth-card">
      <div className="sc-label">Role alignment</div>
      {roles.map(r => {
        const al    = synthesis.role_alignment?.[r.label] || { score: 50, reason: '—' }
        const inp   = synthesis.roleInputs?.find(x => x.role === r.label)
        const color = al.score >= 65 ? 'var(--green)' : al.score >= 40 ? 'var(--amber)' : 'var(--red)'
        return (
          <div key={r.id} className="tradeoff-row">
            <span className="tr-dot" style={{ background: r.color }} />
            <span className="tr-name">{r.label}</span>
            <span className="tr-goal">{inp?.goal || al.reason || '—'}</span>
            <span className="tr-score" style={{ color }}>{al.score}</span>
          </div>
        )
      })}
    </div>
  )
}

function Tensions({ tensions }) {
  if (!tensions?.length) return <div className="empty-section">No tensions identified</div>
  return (
    <div className="synth-card">
      <div className="sc-label">Tensions</div>
      {tensions.map((t, i) => (
        <div key={i} className={`tension-item ${t.type}`}>
          <div className="tension-type" style={{
            color: t.type === 'zero_sum' ? 'var(--red)' : t.type === 'resolvable' ? 'var(--amber)' : 'var(--green)'
          }}>
            {TENSION_LABELS[t.type] || t.type}
          </div>
          <div className="tension-roles">{(t.roles || []).join(' ↔ ')}</div>
          <div className="tension-desc">{t.description}</div>
          {t.resolution_path && <div className="tension-path">→ {t.resolution_path}</div>}
        </div>
      ))}
    </div>
  )
}

function Decisions({ decisions }) {
  if (!decisions?.length) return <div className="empty-section">No decisions required</div>
  return (
    <div className="synth-card">
      <div className="sc-label">Decisions required</div>
      <div className="decisions-grid">
        {decisions.map((d, i) => (
          <div key={i} className="decision-item">
            <div className="decision-meta">
              <span className="decision-owner">{d.owner}</span>
              <span className="decision-urg" style={{ color: URGENCY_COLOUR[d.urgency] || 'var(--amber)' }}>
                {(d.urgency || '').replace(/_/g, ' ')}
              </span>
              {d.unblocks?.length > 0 && (
                <span className="decision-unblocks">unblocks: {d.unblocks.join(', ')}</span>
              )}
            </div>
            <div className="decision-text">{d.decision}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function RefinedContext({ refined }) {
  if (!refined) return null
  const fields = [
    { key: 'problem',    label: 'Problem',    cls: 'rl-problem'    },
    { key: 'ideal',      label: 'Ideal',      cls: 'rl-ideal'      },
    { key: 'expected',   label: 'Expected',   cls: 'rl-expected'   },
    { key: 'challenges', label: 'Challenges', cls: 'rl-challenges' },
    { key: 'assists',    label: 'Assists',    cls: 'rl-assists'    },
  ]
  return (
    <div className="refined-band">
      <div className="sc-label" style={{ marginBottom: 4 }}>Refined context — next iteration</div>
      <div className="refined-grid">
        {fields.map(f => (
          <div key={f.key} className="refined-field">
            <div className={`refined-label ${f.cls}`}>{f.label}</div>
            <div className="refined-value">{refined[f.key] || '—'}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function NarrativeReport({ report }) {
  if (!report) return <div style={{ color: 'var(--card-txt-4)', fontSize: 13 }}>No narrative report available.</div>
  return (
    <div style={{
      fontFamily: 'var(--font-sans)', fontSize: 14, lineHeight: 1.8,
      color: 'var(--card-txt-2)', whiteSpace: 'pre-wrap',
      background: 'var(--bg-3)', border: '0.5px solid var(--border)',
      borderRadius: 8, padding: '20px 24px',
    }}>
      {report}
    </div>
  )
}

function ComparePanel({ syntheses }) {
  if (syntheses.length < 2) {
    return (
      <div className="compare-empty">
        Run a second synthesis with different weights to compare scenarios here.
      </div>
    )
  }
  const [a, b] = [syntheses[syntheses.length - 2], syntheses[syntheses.length - 1]]
  const delta = (key) => {
    const diff = (b.analysis?.metrics?.[key] || 0) - (a.analysis?.metrics?.[key] || 0)
    return (diff > 0 ? '+' : '') + diff
  }
  return (
    <div className="compare-grid">
      {[a, b].map((s, i) => (
        <div key={i} className="compare-card">
          <div className="cc-title">
            Iter {s.iteration} · {s.mode}
            <span className="cc-weights">
              {Object.entries(s.weights || {}).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k, v]) => `${k}:${v}%`).join(' ')}
            </span>
          </div>
          <div className="cc-scores">
            {['agreement', 'tension', 'momentum', 'clarity'].map(k => {
              const v = s.analysis?.metrics?.[k] || 0
              const color = v >= 65 ? 'var(--green)' : v >= 40 ? 'var(--amber)' : 'var(--red)'
              return <span key={k} style={{ color, fontFamily: 'var(--font-mono)', fontSize: 10 }}>{k[0].toUpperCase()}:{v}</span>
            })}
          </div>
          <div className="cc-ctx">
            {s.analysis?.refined_context?.expected || s.analysis?.narrative?.slice(0, 180) + '…'}
          </div>
        </div>
      ))}
      <div className="compare-delta">
        Δ agreement: <strong>{delta('agreement')}</strong>
        &nbsp;·&nbsp; Δ tension: <strong>{delta('tension')}</strong>
        &nbsp;·&nbsp; Δ momentum: <strong>{delta('momentum')}</strong>
      </div>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────

export default function ReportsPage() {
  const navigate  = useNavigate()
  const { syntheses, latestSynthesis, nextIteration, iteration, roles } = useApp()
  const [view, setView]           = useState('structured')
  const [advancing, setAdvancing] = useState(false)

  if (!latestSynthesis) return (
    <div className="page-content fade-up"><EmptyState /></div>
  )

  const s   = latestSynthesis
  const an  = s.analysis || {}
  const gapMagnitude = an.ideal_expected_gap?.magnitude || null

  return (
    <div className="page-content fade-up">

      {/* ── Iteration tabs ── */}
      <div className="iter-tabs">
        {syntheses.map((syn, i) => (
          <div key={i} className={`iter-tab${i === syntheses.length - 1 ? ' active' : ''}`}>
            Iteration {syn.iteration}
          </div>
        ))}
      </div>

      {/* ── Header ── */}
      <div className="reports-header fade-up">
        <div>
          <div className="reports-iter">ITERATION {s.iteration} · {(s.mode || 'actual').toUpperCase()} WEIGHTS</div>
          <div className="reports-title">
            Team Synthesis
            <em className="reports-sub"> — Digital Examination Assistant</em>
          </div>
        </div>
        {gapMagnitude && (
          <div className="gap-chip">
            <span className="gap-dot" />
            Gap: {gapMagnitude}
          </div>
        )}
      </div>

      {/* ── View toggle ── */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {[['structured', 'Structured view'], ['narrative', 'Narrative report']].map(([id, label]) => (
          <button
            key={id}
            onClick={() => setView(id)}
            style={{
              padding: '6px 16px', fontSize: 13, borderRadius: 6,
              border: '0.5px solid var(--border)',
              background: view === id ? 'var(--gold)' : 'var(--bg-3)',
              color: view === id ? 'var(--cambridge-navy-deep)' : 'var(--card-txt-3)',
              cursor: 'pointer', fontFamily: 'var(--font-sans)',
              fontWeight: view === id ? 600 : 400,
            }}
          >{label}</button>
        ))}
      </div>

      {view === 'narrative' ? <NarrativeReport report={s.report} /> : <>

        {/* ── Metric explainer strip ── */}
        <div className="fade-up fade-up-1">
          <MetricStrip metrics={an.metrics} />
        </div>

        {/* ── Gap explainer ── */}
        {an.ideal_expected_gap && (
          <div className="fade-up fade-up-1" style={{ marginBottom: 14 }}>
            <GapExplainer gap={an.ideal_expected_gap} />
          </div>
        )}

        {/* ── Narrative ── */}
        <div className="narrative fade-up fade-up-1">{an.narrative}</div>

        {/* ── Charts row: radar + tension breakdown ── */}
        <div className="three-col fade-up fade-up-2">
          <RoleAlignmentRadar roleAlignment={an.role_alignment} roles={roles} />
          <TensionBreakdown tensions={an.tensions} />
          <DecisionUrgency decisions={an.decisions_required} />
        </div>

        {/* ── Tradeoff + Tensions ── */}
        <div className="two-col fade-up fade-up-2">
          <TradeoffMap synthesis={an} roles={roles} />
          <Tensions tensions={an.tensions} />
        </div>

        {/* ── Decisions ── */}
        <div className="fade-up fade-up-2">
          <Decisions decisions={an.decisions_required} />
        </div>

        {/* ── Refined context ── */}
        <div className="fade-up fade-up-3" style={{ marginBottom: 12 }}>
          <RefinedContext refined={an.refined_context} />
        </div>

        {/* ── Open questions ── */}
        {an.open_questions?.length > 0 && (
          <div className="fade-up fade-up-3" style={{ marginBottom: 14 }}>
            <div className="label">Open questions for next iteration</div>
            <ul className="oq-list">
              {an.open_questions.map((q, i) => <li key={i}>{q}</li>)}
            </ul>
          </div>
        )}

        {/* ── Compare ── */}
        <div className="fade-up fade-up-4" style={{ marginBottom: 16 }}>
          <div className="label">Weight scenario comparison</div>
          <ComparePanel syntheses={syntheses} />
        </div>

      </>}

      {/* ── Actions ── */}
      <div className="btn-row fade-up fade-up-4">
        <button
          className="btn btn-sm"
          onClick={() => {
            const blob = new Blob([JSON.stringify(syntheses, null, 2)], { type: 'application/json' })
            const a = document.createElement('a'); a.href = URL.createObjectURL(blob)
            a.download = `syntheloop-log.json`; a.click()
          }}
        >Export JSON</button>
        <button
          className="btn btn-primary"
          disabled={advancing}
          onClick={async () => {
            setAdvancing(true)
            const ok = await nextIteration(an.refined_context, an.narrative)
            setAdvancing(false)
            if (ok !== false) navigate('/')
          }}
        >
          {advancing ? 'Starting…' : `Start iteration ${iteration + 1} ↗`}
        </button>
      </div>
    </div>
  )
}