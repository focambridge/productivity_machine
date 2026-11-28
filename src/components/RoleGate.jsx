// ── src/components/RoleGate.jsx ───────────────────────────────
// Wraps the routed app content. For non-admins it does two things:
//   1. Auto-loads the one project they're tied to (custom:project_id on
//      their Cognito account), so they never see the Projects picker.
//   2. Redirects them to /inputs if they land anywhere except /context
//      or /inputs — e.g. a stale bookmark to /admin.
//
// This is a UI-level gate only, not a security boundary — it hides
// pages and picks the right project to display. It does not restrict
// what the underlying AWS credentials can technically read.
// ─────────────────────────────────────────────────────────────

import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { isAdmin, myProjectId } from '../context/awsAuth'
import { scanProjects } from '../context/dynamodb'

const NON_ADMIN_PATHS = ['/context', '/inputs']

export default function RoleGate({ children }) {
  const admin = isAdmin()
  const { projectId, selectProject } = useApp()
  const location = useLocation()
  const navigate = useNavigate()
  const [ready, setReady] = useState(admin)

  // ── 1. Auto-select the non-admin's one project ──────────────
  useEffect(() => {
    if (admin) { setReady(true); return }

    const wanted = myProjectId()
    if (!wanted) {
      console.warn('FALLBACK: RoleGate — signed-in non-admin has no custom:project_id set on their account; nothing to auto-load')
      setReady(true)
      return
    }
    if (projectId === wanted) { setReady(true); return }

    let cancelled = false
    scanProjects().then(projects => {
      if (cancelled) return
      const match = projects.find(p => p.project_id === wanted)
      if (match) {
        console.log(`[RoleGate] auto-selecting project "${wanted}" at iteration ${match.iteration}`)
        selectProject(match.project_id, match.iteration, match.iteration)
      } else {
        console.warn(`FALLBACK: RoleGate — no project found matching custom:project_id="${wanted}"`)
      }
      setReady(true)
    })
    return () => { cancelled = true }
  }, [admin, projectId, selectProject])

  // ── 2. Keep non-admins on their two allowed pages ────────────
  useEffect(() => {
    if (admin) return
    if (!NON_ADMIN_PATHS.includes(location.pathname)) {
      console.warn(`FALLBACK: RoleGate — non-admin hit "${location.pathname}", redirecting to /inputs`)
      navigate('/inputs', { replace: true })
    }
  }, [admin, location.pathname, navigate])

  if (!ready) {
    return (
      <div className="page-content fade-up">
        <span className="spinner" /> Loading your project…
      </div>
    )
  }

  return children
}
