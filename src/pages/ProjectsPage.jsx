import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { scanProjects, createProject, deleteProject } from '../context/dynamodb'
import { deleteRolesForProject } from '../context/roles'
import './ProjectsPage.css'

function generateProjectId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const rand  = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
  return `P_${rand}`
}

const CONTEXT_FIELDS = [
  { key: 'problem',    label: 'Problem to be solved',  hint: 'the gap, not the solution',    placeholder: 'What problem does this project address?' },
  { key: 'ideal',      label: 'Ideal outcome',          hint: 'unconstrained success',         placeholder: 'What does complete success look like?' },
  { key: 'expected',   label: 'Expected outcome',       hint: 'be honest about constraints',   placeholder: 'What will realistically be delivered?' },
  { key: 'challenges', label: 'Challenges / risks',     hint: 'known unknowns included',       placeholder: 'What could go wrong or slow things down?' },
  { key: 'assists',    label: 'Assists / benefits',     hint: 'existing advantages',           placeholder: 'What advantages or assets does the team have?' },
]

export default function ProjectsPage() {
  const navigate = useNavigate()
  const { selectProject, newProjectForm, updateNewProjectForm, resetNewProjectForm } = useApp()

  const [projects, setProjects]       = useState([])
  const [loading, setLoading]         = useState(true)
  const [creating, setCreating]       = useState(false)
  const [error, setError]             = useState(null)
  const [deletingId, setDeletingId]   = useState(null)
  const [confirmId, setConfirmId]     = useState(null)

  const { show: showForm, name, description, context } = newProjectForm
  const setShowForm = (v) => updateNewProjectForm({ show: typeof v === 'function' ? v(newProjectForm.show) : v })
  const setName = (v) => updateNewProjectForm({ name: v })
  const setDescription = (v) => updateNewProjectForm({ description: v })
  const setContext = (updater) => updateNewProjectForm({ context: typeof updater === 'function' ? updater(newProjectForm.context) : updater })

  const load = useCallback(async () => {
    console.log('[ProjectsPage] load → scanning projects')
    setLoading(true)
    const list = await scanProjects()
    setProjects(list)
    setLoading(false)
    console.log(`[ProjectsPage] load → ${list.length} projects found`)
  }, [])

  useEffect(() => { load() }, [load])

  const handleSelect = (project) => {
    console.log(`[ProjectsPage] handleSelect → project_id: "${project.project_id}" | iteration: ${project.iteration}`)
    selectProject(project.project_id, project.iteration, project.iteration)
    navigate('/context')
  }

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!name.trim()) return

    const projectId = generateProjectId()
    console.log(`[ProjectsPage] handleCreate → creating project_id: "${projectId}" | name: "${name}"`)
    setCreating(true)
    setError(null)

    const ok = await createProject(projectId, name.trim(), description.trim(), context)

    if (ok) {
      console.log(`[ProjectsPage] handleCreate → success, project "${projectId}" starts with no roles`)
      resetNewProjectForm()
      selectProject(projectId, 1)
      navigate('/context')
    } else {
      console.warn('[ProjectsPage] handleCreate → createProject failed')
      setError('Failed to create project. Please try again.')
      setCreating(false)
    }
  }

  const handleDelete = async (projectId) => {
    console.log(`[ProjectsPage] handleDelete → deleting project_id: "${projectId}"`)
    setDeletingId(projectId)
    setConfirmId(null)

    const ok = await deleteProject(projectId)

    if (ok) {
      console.log(`[ProjectsPage] handleDelete → success, removing from list`)
      await deleteRolesForProject(projectId)
      setProjects(prev => prev.filter(p => p.project_id !== projectId))
    } else {
      console.warn(`[ProjectsPage] handleDelete → failed for project_id: "${projectId}"`)
    }
    setDeletingId(null)
  }

  const allFilled = name.trim() &&
    context.problem.trim() &&
    context.ideal.trim() &&
    context.expected.trim() &&
    context.challenges.trim() &&
    context.assists.trim()

  return (
    <div className="page-content fade-up">
      <div className="projects-header">
        <div className="projects-intro">
          <p className="projects-intro-lead">AI directed synthesis for goal-directed teams — resolving the natural tension between what different roles want, so the team moves faster with less friction.</p>
          <p className="projects-intro-how">Each team member submits their perspective. The app synthesises agreement, surfaces conflicts, and proposes solutions. Repeat across iterations until the team aligns.</p>
        </div>
        <button
          className="btn btn-primary btn-new-project"
          onClick={() => setShowForm(v => !v)}
        >
          {showForm ? '✕ Cancel' : '+ New project'}
        </button>
      </div>

      {/* ── New project form ── */}
      {showForm && (
        <div className="new-project-form fade-up">
          <div className="npf-title">New project</div>
          <form onSubmit={handleCreate}>
            <div className="npf-row">
              <div className="npf-field">
                <label className="npf-label">Project name <span className="npf-required">*</span></label>
                <input
                  type="text"
                  className="npf-input"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="e.g. AI Question Generator"
                  autoFocus
                  disabled={creating}
                />
              </div>
              <div className="npf-field">
                <label className="npf-label">Description</label>
                <input
                  type="text"
                  className="npf-input"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="A short description of the project…"
                  disabled={creating}
                />
              </div>
            </div>

            <div className="npf-divider" />

            <div className="npf-context-title">Project context <span className="npf-required">* all required</span></div>
            {CONTEXT_FIELDS.map(f => (
              <div key={f.key} className="npf-field">
                <label className="npf-label">
                  {f.label}
                  <span className="npf-hint"> — {f.hint}</span>
                </label>
                <textarea
                  className="npf-input"
                  value={context[f.key]}
                  onChange={e => setContext(prev => ({ ...prev, [f.key]: e.target.value }))}
                  placeholder={f.placeholder}
                  rows={2}
                  disabled={creating}
                />
              </div>
            ))}

            {error && <div className="npf-error">{error}</div>}

            <div className="npf-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!allFilled || creating}
              >
                {creating ? 'Creating…' : 'Create project ↗'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Project list ── */}
      {loading ? (
        <div className="projects-loading">
          <span className="spinner" /> Loading projects…
        </div>
      ) : projects.length === 0 ? (
        <div className="projects-empty">
          <div className="pe-icon">◎</div>
          <div className="pe-title">No projects yet</div>
          <div className="pe-sub">Create your first project to get started.</div>
        </div>
      ) : (
        <div className="projects-grid">
          {projects.map(p => (
            <div key={p.project_id} className="project-card-wrap">
              <button
                className="project-card"
                onClick={() => handleSelect(p)}
                disabled={deletingId === p.project_id}
              >
                <div className="pc-header">
                  <span className="pc-name">{p.name}</span>
                  <span className="pc-iter">Iter {p.iteration}</span>
                </div>
                {p.description && (
                  <div className="pc-desc">{p.description}</div>
                )}
                <div className="pc-footer">
                  <span className="pc-id">{p.project_id}</span>
                  <span className="pc-arrow">→</span>
                </div>
              </button>

              {/* ── Delete control ── */}
              <div className="pc-delete-row">
                {confirmId === p.project_id ? (
                  <>
                    <span className="pc-delete-confirm-text">Delete all data for this project?</span>
                    <button
                      className="pc-delete-confirm-btn"
                      onClick={() => handleDelete(p.project_id)}
                      disabled={deletingId === p.project_id}
                    >
                      {deletingId === p.project_id ? 'Deleting…' : 'Yes, delete'}
                    </button>
                    <button
                      className="pc-delete-cancel-btn"
                      onClick={() => setConfirmId(null)}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    className="pc-delete-btn"
                    onClick={() => setConfirmId(p.project_id)}
                    disabled={deletingId === p.project_id}
                  >
                    Delete project
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}