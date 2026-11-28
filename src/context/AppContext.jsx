// ── src/context/AppContext.jsx ────────────────────────────────
import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { fetchRecord, putRecord, updateRoleField, updateAssessmentField, updateWeights, updateTone, extractProjectContext, extractInputs, extractSynthesisFields } from './dynamodb'
import { fetchRoles, addRole as dbAddRole, updateRole as dbUpdateRole, removeRole as dbRemoveRole, DEFAULT_ROLES } from './roles'

// ── STATIC DEFAULTS (used when DynamoDB record is absent / offline) ──
const DEFAULT_PROJECT_CONTEXT = {
  problem:    'FALLBACK USED: Students lack adaptive, on-demand exam preparation. Static tools give no visibility into where students struggle before assessments.',
  ideal:      'FALLBACK USED: Fully adaptive AI tutor with curriculum-aligned questions at the right difficulty, mastery tracking, and seamless LMS integration.',
  expected:   'FALLBACK USED: MVP: 3 subject areas, AI-generated questions, basic feedback, progress dashboard. Adaptive difficulty at 3 levels. LMS integration deferred.',
  challenges: 'FALLBACK USED: AI question quality unproven at scale. Procurement cycles 6–12 months. Engineering constrained to 2 developers.',
  assists:    'FALLBACK USED: Strong academic pilot network. Post-pandemic edtech appetite. Founding team has ML and education domain expertise.',
}

const DEFAULT_WEIGHTS = { ux: 17, eng: 17, ped: 17, pm: 17, biz: 16, sales: 16 }

// Report tone slider default — 0 (relaxed/informal) .. 100 (businesslike/
// formal). 50 is a neutral midpoint; this isn't an attempt to reproduce
// the old fixed tone exactly, just a sensible starting point.
const DEFAULT_TONE = 50

// Equal split across whatever roles a project currently has. Used only
// as a fallback when a project/iteration has no weights stored yet —
// once the user touches a slider or preset, the real value persists.
function equalSplit(roleList) {
  const n = roleList.length
  if (!n) return {}
  const base = Math.floor(100 / n)
  const out = {}
  roleList.forEach((r, i) => { out[r.id] = i === n - 1 ? 100 - base * (n - 1) : base })
  return out
}

// ── ROLES ─────────────────────────────────────────────────────
// No longer a fixed constant — roles now live in the synthloop_roles
// table, per project. DEFAULT_ROLES (from ./roles) is what a brand-new
// project gets seeded with, and what's used if a project somehow has
// no roles row yet.

// ── CONTEXT ───────────────────────────────────────────────────
const AppContext = createContext(null)

export function AppProvider({ children }) {
  // ── Core identity — stored as a single object so changes are atomic ──
  const [projectKey, setProjectKey] = useState({ id: 'P1', iteration: 1 })
  const projectId    = projectKey.id
  const iteration    = projectKey.iteration
  const maxIteration = projectKey.maxIteration ?? projectKey.iteration
  const setProjectId = (id) => setProjectKey(prev => ({ ...prev, id }))
  const setIteration = (iter) => setProjectKey(prev => ({ ...prev, iteration: iter }))

  // Select a project and iteration atomically — use this from ProjectsPage
  // maxIter is the highest known iteration for this project (from the scan)
  const selectProject = useCallback((id, iter, maxIter) => {
    console.log(`[AppContext] selectProject → id: "${id}" | iteration: ${iter} | maxIteration: ${maxIter ?? iter}`)
    setProjectKey({ id, iteration: iter, maxIteration: maxIter ?? iter })
  }, [])

  // ── Project context fields ─────────────────────────────────
  const [projectContext, setProjectContext] = useState(DEFAULT_PROJECT_CONTEXT)

  // ── Weighting ─────────────────────────────────────────────
  // Persisted on the synthloop row (project_id + iteration), since the
  // same project can carry a different weighting into each iteration.
  // setWeights updates local state only; saveWeights updates local
  // state AND persists, debounced so dragging a slider doesn't fire a
  // write on every tick.
  const [weights, setWeights]               = useState(DEFAULT_WEIGHTS)
  const [weightMode, setWeightMode]         = useState('actual') // 'actual' | 'experiment'

  const weightsSaveTimer = useRef(null)

  const saveWeights = useCallback((updated) => {
    setWeights(updated)
    console.log('[AppContext] saveWeights → scheduling debounced write:', updated)
    if (weightsSaveTimer.current) clearTimeout(weightsSaveTimer.current)
    weightsSaveTimer.current = setTimeout(() => {
      console.log(`[AppContext] saveWeights → persisting | project_id: "${projectId}" | iteration: ${iteration}`)
      updateWeights(projectId, iteration, updated).then(ok => {
        if (!ok) console.warn('FALLBACK: saveWeights — DynamoDB write failed, weights were NOT persisted')
      })
    }, 800)
  }, [projectId, iteration])

  // ── Report tone ────────────────────────────────────────────
  // Same persistence pattern as weights — per project + iteration,
  // debounced write.
  const [tone, setTone] = useState(DEFAULT_TONE)

  const toneSaveTimer = useRef(null)

  const saveTone = useCallback((updated) => {
    setTone(updated)
    console.log('[AppContext] saveTone → scheduling debounced write:', updated)
    if (toneSaveTimer.current) clearTimeout(toneSaveTimer.current)
    toneSaveTimer.current = setTimeout(() => {
      console.log(`[AppContext] saveTone → persisting | project_id: "${projectId}" | iteration: ${iteration}`)
      updateTone(projectId, iteration, updated).then(ok => {
        if (!ok) console.warn('FALLBACK: saveTone — DynamoDB write failed, tone was NOT persisted')
      })
    }, 800)
  }, [projectId, iteration])

  // ── Roles ───────────────────────────────────────────────────
  // Per-project, loaded from synthloop_roles. Editable via addRole/
  // updateRole/removeRole only while rolesLocked is false.
  const [roles, setRoles] = useState(DEFAULT_ROLES)

  // ── Role inputs ────────────────────────────────────────────
  // Shape: { roleId: { raw, chatHistory, extracted, flag } }
  const [inputs, setInputs]                 = useState({})

  // Roles can only be edited in iteration 1 — once iteration moves past
  // 1, the role list is fixed.
  const rolesLocked = iteration > 1

  const addRole = useCallback(async (role) => {
    if (rolesLocked) {
      console.warn('FALLBACK: addRole — project has begun, roles are locked, ignoring')
      return false
    }
    const created = await dbAddRole(projectId, role, roles)
    if (created) {
      setRoles(prev => [...prev, created])
    } else {
      console.warn('FALLBACK: addRole — DynamoDB write failed, role was NOT added')
    }
    return !!created
  }, [projectId, roles, rolesLocked])

  const updateRole = useCallback(async (roleId, patch) => {
    if (rolesLocked) {
      console.warn('FALLBACK: updateRole — project has begun, roles are locked, ignoring')
      return false
    }
    const ok = await dbUpdateRole(projectId, roleId, patch)
    if (ok) {
      setRoles(prev => prev.map(r => r.id === roleId ? { ...r, ...patch } : r))
    } else {
      console.warn('FALLBACK: updateRole — DynamoDB write failed, role was NOT updated')
    }
    return ok
  }, [projectId, rolesLocked])

  const removeRole = useCallback(async (roleId) => {
    if (rolesLocked) {
      console.warn('FALLBACK: removeRole — project has begun, roles are locked, ignoring')
      return false
    }
    const ok = await dbRemoveRole(projectId, roleId)
    if (ok) {
      setRoles(prev => prev.filter(r => r.id !== roleId))
      const { [roleId]: _, ...restWeights } = weights
      saveWeights(restWeights)
      setInputs(prev => { const { [roleId]: _, ...rest } = prev; return rest })
    } else {
      console.warn('FALLBACK: removeRole — DynamoDB write failed, role was NOT removed')
    }
    return ok
  }, [projectId, rolesLocked, weights, saveWeights])

  // ── Syntheses ─────────────────────────────────────────────
  const [syntheses, setSyntheses]           = useState([])

  // ── New project form state — persists across navigation ───
  const [newProjectForm, setNewProjectForm] = useState({
    show:        false,
    name:        '',
    description: '',
    context: { problem: '', ideal: '', expected: '', challenges: '', assists: '' },
  })

  const updateNewProjectForm = useCallback((updates) => {
    setNewProjectForm(prev => ({ ...prev, ...updates }))
  }, [])

  const resetNewProjectForm = useCallback(() => {
    setNewProjectForm({
      show: false, name: '', description: '',
      context: { problem: '', ideal: '', expected: '', challenges: '', assists: '' },
    })
  }, [])
  const [loading, setLoading]               = useState(true)
  const [dbError, setDbError]               = useState(null)

  // ── Load from DynamoDB whenever project or iteration changes ──
  useEffect(() => {
    let cancelled = false

    async function load() {
      const { id: dbKey, iteration: iter } = projectKey
      console.log(`[AppContext] load() → starting | projectId: ${dbKey} | iteration: ${iter}`)
      setLoading(true)
      setDbError(null)
      setInputs({})
      setSyntheses([])

      const record = await fetchRecord(dbKey, iter)
      const fetchedRoles = await fetchRoles(dbKey)

      if (cancelled) {
        console.log('[AppContext] load() → effect was cancelled (component unmounted), discarding result')
        return
      }

      // Projects legitimately start with zero roles now (no more seeded
      // defaults) — an empty result from fetchRoles means "admin hasn't
      // added anyone yet", not "something went wrong". Substituting
      // DEFAULT_ROLES here used to make the Admin page show six fake
      // roles that weren't actually in DynamoDB; inviting against one
      // silently created a partial row (email but no label/color) the
      // moment updateRole() ran. So: just use whatever fetchRoles found.
      setRoles(fetchedRoles)

      const loadedWeights = record?.weights && Object.keys(record.weights).length > 0
        ? record.weights
        : equalSplit(fetchedRoles)
      console.log('[AppContext] load() → setting weights:', loadedWeights)
      setWeights(loadedWeights)

      const loadedTone = typeof record?.tone === 'number' ? record.tone : DEFAULT_TONE
      console.log('[AppContext] load() → setting tone:', loadedTone)
      setTone(loadedTone)

      if (record) {
        console.log('[AppContext] load() → record received, hydrating state')

        const ctx = extractProjectContext(record)
        console.log('[AppContext] load() → setting projectContext:', ctx)
        setProjectContext(prev => ({ ...DEFAULT_PROJECT_CONTEXT, ...ctx }))

        const loadedInputs = extractInputs(record, fetchedRoles)
        if (Object.keys(loadedInputs).length > 0) {
          console.log('[AppContext] load() → setting inputs from DB:', loadedInputs)
          setInputs(loadedInputs)
        } else {
          console.log('FALLBACK: AppContext load() — no role inputs in record, inputs state left empty')
        }

        // ── Hydrate syntheses from DB if present ──────────────
        const synthFields = extractSynthesisFields(record)
        if (synthFields?.solution && synthFields?.report) {
          try {
            const analysis = JSON.parse(synthFields.solution)
            console.log('[AppContext] load() → found existing synthesis in DB, hydrating syntheses state')
            setSyntheses([{
              analysis,
              report:    synthFields.report,
              iteration: Number(record.iteration ?? 1),
              timestamp: null,
              weights:   loadedWeights,
              mode:      'actual',
            }])
          } catch (err) {
            console.warn('FALLBACK: AppContext load() — could not parse solution JSON from DB', err)
          }
        } else {
          console.log('FALLBACK: AppContext load() — no synthesis found in DB, syntheses state left empty')
        }

      } else {
        const msg = `No record found for project "${dbKey}" iteration ${iter}. Using defaults.`
        console.warn(`FALLBACK: AppContext load() — ${msg}`)
        setDbError(msg)
      }

      console.log('[AppContext] load() → complete, loading = false')
      setLoading(false)
    }

    load()
    return () => {
      console.log('[AppContext] load() → cleanup: cancelling in-flight fetch for projectId:', projectKey.id)
      cancelled = true
    }
  }, [projectKey])

  // ── Update a single role's input (local state only) ───────
  const updateInput = useCallback((roleId, data) => {
    console.log(`[AppContext] updateInput → roleId: "${roleId}" | keys updated:`, Object.keys(data))
    setInputs(prev => ({ ...prev, [roleId]: { ...prev[roleId], ...data } }))
  }, [])

  // ── Save a role's raw text: update state + persist to DynamoDB ─
  // Call this whenever the user submits input for a role.
  // Only the `raw` field is written to DynamoDB; chatHistory and
  // extracted stay in local state only.
  const saveRoleInput = useCallback(async (roleId, data) => {
    console.log(`[AppContext] saveRoleInput → roleId: "${roleId}" | keys:`, Object.keys(data))

    // Always update local state immediately so the UI stays responsive
    setInputs(prev => ({ ...prev, [roleId]: { ...prev[roleId], ...data } }))

    // Persist raw text to DynamoDB if provided
    const raw = data.raw
    if (raw !== undefined) {
      console.log(`[AppContext] saveRoleInput → persisting raw input for role "${roleId}" | length: ${raw.length} chars`)
      const ok = await updateRoleField(projectId, iteration, roleId, raw)
      if (!ok) {
        console.warn(`FALLBACK: saveRoleInput — DynamoDB write failed for role "${roleId}", state updated but DB not persisted`)
      } else {
        console.log(`[AppContext] saveRoleInput → DynamoDB write successful for role "${roleId}"`)
      }
    } else {
      console.log(`[AppContext] saveRoleInput → no raw field in data, skipping DB write for role "${roleId}"`)
    }
  }, [projectId, iteration])

  // ── Save a role's assessment JSON to DynamoDB ─────────────
  // Called from InputsPage after a successful Bedrock extraction.
  const saveAssessment = useCallback(async (roleId, assessment) => {
    console.log(`[AppContext] saveAssessment → roleId: "${roleId}"`)
    const ok = await updateAssessmentField(projectId, iteration, roleId, assessment)
    if (!ok) {
      console.warn(`FALLBACK: saveAssessment — DynamoDB write failed for role "${roleId}" assessment, not persisted`)
    } else {
      console.log(`[AppContext] saveAssessment → DynamoDB write successful for role "${roleId}" assessment`)
    }
    return ok
  }, [projectId, iteration])
  const addSynthesis = useCallback((result) => {
    setSyntheses(prev => [
      ...prev,
      {
        ...result,
        iteration,
        timestamp: new Date().toISOString(),
        weights: { ...weights },
        mode: weightMode,
      },
    ])
  }, [iteration, weights, weightMode])

  // ── Advance to next iteration ──────────────────────────────
  // Copies the current DB record into a new row for nextIter,
  // applying refinedContext over the context fields, clearing all
  // role inputs and assessments, and storing the narrative summary.
  const nextIteration = useCallback(async (refinedContext, summary) => {
    const nextIter = iteration + 1
    console.log(`[AppContext] nextIteration() → advancing iteration ${iteration} → ${nextIter} | project: P${projectId}`)

    // Apply refined context to state
    if (refinedContext) {
      console.log('[AppContext] nextIteration() → applying refinedContext:', refinedContext)
      setProjectContext(refinedContext)
    } else {
      console.log('FALLBACK: nextIteration() — no refinedContext provided, projectContext unchanged')
    }
    setInputs({})
    setIteration(nextIter)

    // Fetch current record to copy name, description, and any other attributes
    console.log(`[AppContext] nextIteration() → fetching current record P${projectId} iter ${iteration} to copy`)
    const currentRecord = await fetchRecord(projectId, iteration)

    const ctx = refinedContext ?? projectContext

    const writeRecord = {
      // Carry over name and description if present
      ...(currentRecord?.name        ? { name:        currentRecord.name        } : {}),
      ...(currentRecord?.description ? { description: currentRecord.description } : {}),
      // Identity
      project_id: projectId,
      iteration:  nextIter,
      // Context fields — use refined if available
      problem:    ctx.problem    ?? '',
      ideal:      ctx.ideal      ?? '',
      expected:   ctx.expected   ?? '',
      challenges: ctx.challenges ?? '',
      assists:    ctx.assists    ?? '',
      // Summary from previous iteration narrative
      summary: summary ?? '',
      // Role inputs/assessments — cleared. Roles themselves live in
      // synthloop_roles, keyed by project_id only, so they carry
      // forward unchanged and aren't touched here.
      role_inputs: {},
      role_assessments: {},
      // Weights and tone carry forward as a starting point for the
      // new iteration — the team can re-adjust from there.
      weights: currentRecord?.weights ?? {},
      tone:    currentRecord?.tone ?? DEFAULT_TONE,
      // Synthesis fields — carry previous iteration forward for context, clear current
      previous_solution: currentRecord?.solution ?? '',
      previous_report:   currentRecord?.report   ?? '',
      advice:   '',
      notes:    '',
      report:   '',
      solution: '',
    }

    console.log('[AppContext] nextIteration() → writing new iteration record to DynamoDB:', writeRecord)
    const ok = await putRecord(writeRecord)
    if (!ok) {
      console.warn('FALLBACK: nextIteration() — putRecord failed, new iteration record was NOT saved to DynamoDB')
    } else {
      console.log('[AppContext] nextIteration() → DynamoDB write successful')
    }
    return ok
  }, [iteration, projectId, projectContext])

  // ── Reset everything ───────────────────────────────────────
  const resetSession = useCallback(() => {
    console.log('[AppContext] resetSession() → resetting all state to defaults')
    setProjectContext(DEFAULT_PROJECT_CONTEXT)
    setRoles(DEFAULT_ROLES)
    setWeights(DEFAULT_WEIGHTS)
    setWeightMode('actual')
    setTone(DEFAULT_TONE)
    setInputs({})
    setSyntheses([])
    setIteration(1)
    setProjectKey({ id: 'P1', iteration: 1 })
    setDbError(null)
    console.log('FALLBACK: resetSession() — all state reverted to hardcoded defaults, no DB write performed')
  }, [])

  // ── Derived values ─────────────────────────────────────────
  const submittedCount  = Object.keys(inputs).length
  const latestSynthesis = syntheses[syntheses.length - 1] ?? null

  return (
    <AppContext.Provider value={{
      // Identity
      projectId, setProjectId,
      iteration, setIteration,
      maxIteration,
      selectProject,

      // Project context
      projectContext, setProjectContext,

      // Weights
      weights, setWeights, saveWeights,
      weightMode, setWeightMode,

      // Report tone
      tone, setTone, saveTone,

      // Role inputs
      inputs, updateInput, saveRoleInput, saveAssessment,

      // Syntheses
      syntheses, addSynthesis,

      // Iteration control
      nextIteration,

      // Session
      resetSession,

      // Derived
      submittedCount,
      latestSynthesis,

      // Roles (dynamic, per-project)
      roles, rolesLocked, addRole, updateRole, removeRole,

      // New project form (persists across navigation)
      newProjectForm, updateNewProjectForm, resetNewProjectForm,

      // Async state
      loading,
      dbError,
    }}>
      {children}
    </AppContext.Provider>
  )
}

export const useApp = () => useContext(AppContext)