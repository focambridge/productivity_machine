import { useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AppProvider } from './context/AppContext'
import { isSignedIn, signOut } from './context/awsAuth'
import Nav from './components/Nav'
import RoleGate from './components/RoleGate'
import LoginPage     from './pages/LoginPage'
import ProjectsPage  from './pages/ProjectsPage'
import ContextPage   from './pages/ContextPage'
import InputsPage    from './pages/InputsPage'
import AdminPage     from './pages/AdminPage'
import ReportsPage   from './pages/ReportsPage'
import HackathonPage from './pages/HackathonPage'
import './styles/global.css'

export default function App() {
  // Single BrowserRouter for the whole app lifecycle, signed in or not —
  // avoids remounting the router (and losing the URL navigate() from the
  // login form just pushed) when this flips.
  const [signedIn, setSignedIn] = useState(isSignedIn())

  return (
    <BrowserRouter>
      {signedIn ? (
        <AppProvider>
          <div className="app-shell">
            <Nav onSignOut={() => { signOut(); setSignedIn(false) }} />
            <div className="page-scroll">
              <RoleGate>
                <Routes>
                  <Route path="/"          element={<ProjectsPage  />} />
                  <Route path="/context"   element={<ContextPage   />} />
                  <Route path="/inputs"    element={<InputsPage    />} />
                  <Route path="/admin"     element={<AdminPage     />} />
                  <Route path="/reports"   element={<ReportsPage   />} />
                  <Route path="/hackathon" element={<HackathonPage />} />
                  <Route path="*"          element={<Navigate to="/" replace />} />
                </Routes>
              </RoleGate>
            </div>
          </div>
        </AppProvider>
      ) : (
        <LoginPage onSignedIn={() => setSignedIn(true)} />
      )}
    </BrowserRouter>
  )
}
