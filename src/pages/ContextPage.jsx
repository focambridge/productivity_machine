import { useApp } from '../context/AppContext'
import './ContextPage.css'

const FIELDS = [
  { key: 'problem',    label: 'Problem to be solved',  hint: 'the gap, not the solution',      tagClass: 'ct-problem',   tagText: 'Problem'   },
  { key: 'ideal',      label: 'Ideal outcome',          hint: 'unconstrained success',           tagClass: 'ct-ideal',     tagText: 'Ideal'     },
  { key: 'expected',   label: 'Expected outcome',       hint: 'be honest about constraints',     tagClass: 'ct-expected',  tagText: 'Expected'  },
  { key: 'challenges', label: 'Challenges / risks',     hint: 'known unknowns included',         tagClass: 'ct-challenge', tagText: 'Challenges' },
  { key: 'assists',    label: 'Assists / benefits',     hint: 'existing advantages',             tagClass: 'ct-assist',    tagText: 'Assists'   },
]

function wordCount(str) {
  return str.trim().split(/\s+/).filter(Boolean).length
}

export default function ContextPage() {
  const { projectContext, setProjectContext } = useApp()

  const handleChange = (key, value) => {
    setProjectContext(prev => ({ ...prev, [key]: value }))
  }

  // Simple gap heuristics
  const idealWc    = wordCount(projectContext.ideal)
  const expectedWc = wordCount(projectContext.expected)
  const scopeGap   = Math.min(100, Math.max(0, Math.round(((idealWc - expectedWc) / Math.max(idealWc, 1)) * 100)))
  const riskDepth  = Math.min(100, wordCount(projectContext.challenges) * 4)
  const assetDepth = Math.min(100, wordCount(projectContext.assists) * 5)

  const gapColor = (v) => v > 60 ? 'var(--red)' : v > 35 ? 'var(--amber)' : 'var(--green)'

  return (
    <div className="page-content fade-up">
      <div className="label accent">Project</div>

      <div className="ctx-grid">
        {FIELDS.map(f => (
          <div key={f.key} className="ctx-field fade-up">
            <span className={`ctx-tag ${f.tagClass}`}>{f.tagText}</span>
            <div className="ctx-field-header">
              <span className="ctx-field-name">{f.label}</span>
              <span className="ctx-field-hint">{f.hint}</span>
            </div>
            <textarea
              rows={2}
              value={projectContext[f.key]}
              onChange={e => handleChange(f.key, e.target.value)}
            />
          </div>
        ))}
      </div>

      <div className="gap-section fade-up fade-up-3">
        <div className="label no-rule" style={{ marginTop: 20 }}>Ideal → expected gap</div>
        {[
          { label: 'Scope gap',    pct: scopeGap,   color: gapColor(scopeGap)  },
          { label: 'Risk depth',   pct: riskDepth,  color: 'var(--purple)'     },
          { label: 'Asset depth',  pct: assetDepth, color: 'var(--green)'      },
        ].map(g => (
          <div key={g.label} className="gap-row">
            <span className="gap-label">{g.label}</span>
            <div className="gap-bar-wrap">
              <div className="gap-bar" style={{ width: `${g.pct}%`, background: g.color }} />
            </div>
            <span className="gap-val" style={{ color: g.color }}>{g.pct}%</span>
          </div>
        ))}
      </div>

      <div className="btn-row fade-up fade-up-4">
        <span className="hint-text">Context auto-saves as you type</span>
        <button className="btn btn-primary" onClick={() => {}}>
          Context saved ✓
        </button>
      </div>
    </div>
  )
}
