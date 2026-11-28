import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { signIn, completeNewPassword, isAdmin } from '../context/awsAuth'
import './LoginPage.css'

export default function LoginPage({ onSignedIn }) {
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [error, setError]       = useState(null)
  const [loading, setLoading]   = useState(false)
  const navigate = useNavigate()

  // Set once signIn() comes back with NEW_PASSWORD_REQUIRED — first login
  // after an email invite from the Admin page. While this is set, the form
  // below asks for a new password instead of the normal sign-in fields.
  const [challengeSession, setChallengeSession] = useState(null)
  const [newPassword, setNewPassword]           = useState('')
  const [confirmPassword, setConfirmPassword]   = useState('')

  function finish() {
    onSignedIn()
    // Admins land on Projects; everyone else lands straight on Inputs.
    navigate(isAdmin() ? '/' : '/inputs', { replace: true })
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const result = await signIn(email.trim(), password)
      if (result.challenge === 'NEW_PASSWORD_REQUIRED') {
        setChallengeSession(result.session)
        setLoading(false)
        return
      }
      finish()
    } catch (err) {
      console.error('[LoginPage] sign-in failed:', err)
      setError(err.message || 'Sign-in failed. Check your email and password.')
      setLoading(false)
    }
  }

  async function handleSetPassword(e) {
    e.preventDefault()
    setError(null)

    if (newPassword.length < 10) {
      setError('Password must be at least 10 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setLoading(true)
    try {
      await completeNewPassword(email.trim(), newPassword, challengeSession)
      finish()
    } catch (err) {
      console.error('[LoginPage] completeNewPassword failed:', err)
      setError(err.message || 'Could not set your password. Try signing in again.')
      setLoading(false)
    }
  }

  if (challengeSession) {
    return (
      <div className="login-page">
        <form className="login-card" onSubmit={handleSetPassword}>
          <div className="login-logo">The Progress <span>Machine</span></div>
          <h1>Set your password</h1>
          <p className="login-hint">This is your first time signing in — choose a password to finish setting up your account.</p>

          <label className="login-field">
            New password
            <input
              type="password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              autoComplete="new-password"
              required
            />
          </label>

          <label className="login-field">
            Confirm password
            <input
              type="password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
            />
          </label>

          {error && <div className="login-error">{error}</div>}

          <button className="btn btn-primary login-submit" type="submit" disabled={loading}>
            {loading ? 'Setting password…' : 'Set password & sign in'}
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <div className="login-logo">The Progress <span>Machine</span></div>
        <h1>Sign in</h1>

        <label className="login-field">
          Email
          <input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            autoComplete="username"
            required
          />
        </label>

        <label className="login-field">
          Password
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        {error && <div className="login-error">{error}</div>}

        <button className="btn btn-primary login-submit" type="submit" disabled={loading}>
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}
