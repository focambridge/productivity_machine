# Syntheloop

A team synthesis tool for cross-functional product teams.

## Setup

```bash
tar -xzf syntheloop.tar.gz
cd syntheloop
npm install
npm run dev
```

Open http://localhost:5173

## Structure

```
src/
  App.jsx              # Router + AppProvider wrapper
  AppContext.jsx        # All shared state (React Context)
  main.jsx             # Entry point
  components/
    Nav.jsx / Nav.css  # Top navigation bar
  pages/
    ContextPage.jsx/.css    # Page 1 — five structured context fields
    InputsPage.jsx/.css     # Page 2 — role conversation + extraction
    AdminPage.jsx/.css      # Page 3 — weights, submissions, run synthesis
    ReportsPage.jsx/.css    # Page 4 — synthesis output + compare
  styles/
    global.css         # Design tokens + all shared styles
```

## Next phase: wiring the AI calls

Three things to connect:

### 1. Conversation nudge (InputsPage.jsx)
Find the `handleSend` function — replace the `// TODO` with a call to Claude.
Pass `chatHistory`, the role, and the system prompt from our designs.
On response, call `updateInput(role.id, { chatHistory, extracted, raw })`.

### 2. Synthesis (AdminPage.jsx)
Find `handleRunSynthesis` — replace the `setTimeout` stub with a real call.
Pass `projectContext`, all `inputs`, `weights`, `weightMode`, `iteration`.
On response, call `addSynthesis(result)` and navigate to `/reports`.

### 3. Python backend (optional)
If calling via local Python proxy, point fetch at `http://localhost:8000/converse`
and `http://localhost:8000/synthesise` instead of the Anthropic API directly.
The Python script just forwards to Bedrock with the same message format.

## Environment

For direct Anthropic API calls (no proxy), set in `.env.local`:
```
VITE_ANTHROPIC_API_KEY=your_key_here
```
For Bedrock, route through your Python proxy — no key needed in the React app.
