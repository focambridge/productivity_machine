import { useState, useRef, useEffect } from 'react'
import { NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { isAdmin } from '../context/awsAuth'
import './Nav.css'

function IterBadge({ iteration, maxIteration, projectId, selectProject }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  // Build list of all iterations from 1 to maxIteration
  const iterations = Array.from({ length: maxIteration }, (_, i) => i + 1)

  return (
    <div className="iter-dropdown" ref={ref}>
      <button
        className="nav-badge nav-badge-btn"
        onClick={() => setOpen(v => !v)}
      >
        ITER {iteration} {open ? '▴' : '▾'}
      </button>
      {open && (
        <div className="iter-menu">
          {iterations.map(i => (
            <button
              key={i}
              className={`iter-menu-item${i === iteration ? ' active' : ''}`}
              onClick={() => {
                selectProject(projectId, i, maxIteration)
                setOpen(false)
              }}
            >
              Iteration {i}
              {i === iteration && <span className="iter-menu-current">current</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Only Context and Inputs are ever shown to non-admins — everything else
// (Projects, Admin, Reports, Hackathon) is admin-only. RoleGate enforces
// this at the route level too, so a non-admin can't get there even by
// typing the URL or using a stale bookmark; this just keeps the nav bar
// consistent with that.
const NAV_LINKS = [
  { to: '/',          label: 'Projects',                  end: true,  adminOnly: true  },
  { to: '/context',   label: 'Context',                   end: false, adminOnly: false },
  { to: '/inputs',    label: 'Inputs',                    end: false, adminOnly: false },
  { to: '/admin',     label: 'Admin',                     end: false, adminOnly: true  },
  { to: '/reports',   label: 'Reports',                   end: false, adminOnly: true  }
]

export default function Nav({ onSignOut }) {
  const { iteration, weightMode, latestSynthesis, projectId, selectProject, maxIteration } = useApp()
  const navigate = useNavigate()
  const location = useLocation()
  const admin = isAdmin()

  const onHome = location.pathname === '/'
  const links = NAV_LINKS.filter(l => admin || !l.adminOnly)

  return (
    <nav className="nav">
      <div className="nav-logo">
        The Progress <span>Machine</span>
      </div>
      <div className="nav-links">
        {links.map(({ to, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
          >
            {label}
          </NavLink>
        ))}
      </div>
      <div className="nav-right">
        {!onHome && projectId && (
          <IterBadge
            iteration={iteration}
            maxIteration={maxIteration}
            projectId={projectId}
            selectProject={selectProject}
          />
        )}
        {!onHome && weightMode === 'experiment' && (
          <span className="nav-badge experiment">EXPERIMENT</span>
        )}
        {!onHome && admin && latestSynthesis && (
          <button className="btn btn-sm btn-primary" onClick={() => navigate('/reports')}>
            View results
          </button>
        )}
        {onSignOut && (
          <button className="btn btn-sm" onClick={onSignOut}>
            Sign out
          </button>
        )}
      </div>
    </nav>
  )
}
