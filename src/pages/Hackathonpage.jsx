import './HackathonPage.css'

const PROJECT_CONTEXT = [
  {
    tag: 'Problem',
    tagClass: 'ct-problem',
    label: 'Problem to be solved',
    hint: 'the gap, not the solution',
    text: `Cross-functional teams working toward shared goals consistently struggle with misaligned priorities, unspoken assumptions, and the friction that comes from each role naturally advocating for its own perspective. There is no neutral, structured mechanism to surface these differences early, synthesise them fairly, and produce actionable agreement — so projects stall, decisions get deferred, and valuable perspectives go unheard.`,
  },
  {
    tag: 'Ideal',
    tagClass: 'ct-ideal',
    label: 'Ideal outcome',
    hint: 'unconstrained success',
    text: `A team tool that any cross-functional group can use to surface, synthesise, and resolve the natural tensions between their roles — automatically, neutrally, and iteratively. Every stakeholder's position is heard, weighted, and fed into an AI-generated synthesis that identifies agreement, flags conflict, proposes creative solutions, and produces a clear, actionable report. The team leaves each session closer to alignment than when they arrived, with a documented record of how they got there.`,
  },
  {
    tag: 'Expected',
    tagClass: 'ct-expected',
    label: 'Expected outcome',
    hint: 'be honest about constraints',
    text: `A working web application supporting multi-project, multi-iteration synthesis sessions. Each of six predefined stakeholder roles submits a structured perspective. An AI pipeline validates input quality, extracts structured assessments, runs a three-stage synthesis using Claude on AWS Bedrock, and produces both a structured data report and a narrative workshop summary. Reports persist to DynamoDB and are readable across sessions. The app is currently scoped to the six fixed roles and requires manual credential management.`,
  },
  {
    tag: 'Challenges',
    tagClass: 'ct-challenge',
    label: 'Challenges / risks',
    hint: 'known unknowns included',
    text: `AWS credentials are currently held in a browser-accessible .env file, which is not production-safe. The six roles are hardcoded — the app does not yet support custom role definitions. Synthesis quality depends entirely on the quality of role inputs; weak or vague submissions degrade the output significantly. LLM calls via Bedrock introduce latency of 40-60 seconds per synthesis run. The app has no authentication layer, meaning any user with the URL can read and modify any project.`,
  },
  {
    tag: 'Assists',
    tagClass: 'ct-assist',
    label: 'Assists / benefits',
    hint: 'existing advantages',
    text: `The full pipeline from input to synthesis to persistent report is already working end-to-end. AWS Bedrock provides access to Claude Haiku 4.5 for fast extraction and Claude Sonnet 4.6 for deep reasoning, both within the existing AWS infrastructure. DynamoDB handles multi-project, multi-iteration persistence with no schema constraints. The React frontend is modular and well-structured for extension. Cambridge University Press institutional context gives the project immediate credibility and a real pilot environment.`,
  },
]

const ROLES = [
  {
    id: 'ux',
    label: 'UX / UI',
    sub: 'Designer',
    color: '#8B5CF6',
    opening: "What does this project need to get right for the people using it — and what are you worried might get in the way?",
    text: `The app needs to feel effortless for people who are nervous about technology or sceptical about AI. My concern is that the synthesis process — with its multiple stages, role tabs, and structured fields — could feel overwhelming to someone who just wants to contribute their view and move on. What it needs is a single, clear entry point per role: arrive, read the prompt, write your response, submit. Everything else — extraction, scoring, reports — should happen invisibly. My recommendation is that we prototype a simplified single-page role input flow alongside the current tabbed interface and test both with non-technical users before committing. The reason is that adoption in real teams depends almost entirely on whether the least technical person in the room feels comfortable using it — and right now that's not guaranteed.`,
  },
  {
    id: 'eng',
    label: 'Engineering',
    sub: 'Developer',
    color: '#0EA5E9',
    opening: "What do you need from this project to do your job well, and what's the thing that would make it really hard if it's not resolved?",
    text: `The LLM architecture is a three-stage chain built on AWS Bedrock. Stage one runs six parallel calls to Claude Haiku 4.5 — one per role — each distilling a structured assessment into a four-field position object using a targeted extraction prompt. These run concurrently, so latency is bounded by the slowest single call rather than the sum of six. Stage two sends all six positions plus the full project context to Claude Sonnet 4.6 in a single call with a 4096-token output ceiling, producing a structured JSON analysis covering tensions, decisions, alignment scores, and refined context. Stage three sends that analysis back to Sonnet for narrative formatting into a readable workshop report. The critical engineering concern is that this chain is entirely synchronous and browser-side — if any call fails, the user sees an error with no partial recovery. What we need is a backend proxy layer that holds credentials securely, enables retry logic, and can stream progress updates rather than blocking for 40-60 seconds. Without that, the app is not production-deployable.`,
  },
  {
    id: 'ped',
    label: 'Pedagogy',
    sub: 'Learning expert',
    color: '#10B981',
    opening: "From a learning perspective, what would make this genuinely effective — and what's the risk that it ends up falling short of that?",
    text: `The synthesis process has real pedagogical value — it makes implicit team assumptions explicit and forces each role to articulate not just what they want but why. My concern is that the current extraction model treats all four fields (concern, need, solution, rationale) as equally weighted, when in practice the rationale is the most epistemically valuable. Teams that can explain why they hold a position are far more likely to shift it when presented with new information. What this project needs is a feedback mechanism that specifically rewards well-reasoned rationales, not just completeness. My recommendation is that the extraction scoring and the synthesis prompt both give elevated weight to the rationale field, and that the report explicitly surfaces cases where a role has a strong solution but a weak or absent rationale — flagging those as the highest-priority conversations for the team to have.`,
  },
  {
    id: 'pm',
    label: 'Proj Mgmt',
    sub: 'Project manager',
    color: '#F59E0B',
    opening: "What do you need in place to run this project well, and what's most likely to cause problems if it isn't sorted early?",
    text: `The biggest project management risk is that the iteration model creates a false sense of progress. Teams can run synthesis after synthesis, see improving agreement scores, and still not have made any actual decisions. What this project needs is a decision tracking layer — a way to mark specific decisions from the report as owned, actioned, or deferred, so that iteration two begins with a clear record of what iteration one resolved and what it didn't. My recommendation is to add a lightweight decision log to the reports page, where each item in the decisions_required section can be tagged with an owner and a status before the team advances to the next iteration. This would make the iteration model genuinely iterative rather than just repetitive, and give project managers a defensible audit trail of how team alignment was built.`,
  },
  {
    id: 'biz',
    label: 'Business',
    sub: 'Domain manager',
    color: '#EF4444',
    opening: "What does this project need to deliver commercially, and what's the thing that worries you most about whether it will?",
    text: `The commercial opportunity here is real but the positioning is currently too generic. "AI directed synthesis for goal-directed teams" describes a category, not a product. My concern is that without a specific institutional wedge — a named use case that a buyer can immediately recognise as their problem — this will be difficult to sell into organisations that already have consultants, facilitators, and retrospective frameworks. What the business needs is a reference customer story from a real team that used this to resolve a specific, named disagreement and move faster as a result. My recommendation is that we treat the Cambridge University Press pilot not just as a test but as a sales asset — documenting the before and after, the decisions made, the time saved, and the team's own assessment of whether the synthesis was fair. That story, told well, is worth more than any feature roadmap.`,
  },
  {
    id: 'sales',
    label: 'Sales & Mktg',
    sub: 'Sales team',
    color: '#EC4899',
    opening: "What would make this something you can actually sell, and what's missing right now that would make that hard?",
    text: `What I need to sell this is a single sentence that makes a buyer lean forward in their chair. Right now the best I have is "your team will agree faster with less friction" — which is true but not concrete enough to survive a procurement conversation. What this product needs is a measurable claim: something like "teams using The Progress Machine reached documented agreement on contested decisions in an average of X sessions" — and we need to be building toward that evidence from day one of any pilot. My recommendation is that every pilot is instrumented to capture time-to-decision, iteration count, and a simple before-and-after team alignment self-assessment. The reason is that in any B2B sale to a large institution, the person who champions the tool internally needs a number they can put in a slide. Without that number, we are asking them to take a reputational risk on a tool that sounds interesting but has no proof. We need to turn the first pilots into evidence, not just experience.`,
  },
]

export default function HackathonPage() {
  return (
    <div className="page-content fade-up">

      <div className="hackathon-intro">
        <p className="hackathon-intro-lead">AI directed synthesis for goal-directed teams — resolving the natural tension between what different roles want, so the team moves faster with less friction.</p>
        <p className="hackathon-intro-how">Each team member submits their perspective. The app synthesises agreement, surfaces conflicts, and proposes solutions. Repeat across iterations until the team aligns.</p>
      </div>

      <div className="hack-section-label">Project context</div>
      <p className="hack-section-sub">The following inputs define the project for the synthesis engine. Copy each block into the corresponding field when creating a new project.</p>

      <div className="hack-context-grid">
        {PROJECT_CONTEXT.map(f => (
          <div key={f.tag} className="hack-ctx-card">
            <div className="hack-ctx-header">
              <span className={`ctx-tag ${f.tagClass}`}>{f.tag}</span>
              <span className="hack-ctx-name">{f.label}</span>
              <span className="hack-ctx-hint">— {f.hint}</span>
            </div>
            <p className="hack-ctx-text">{f.text}</p>
          </div>
        ))}
      </div>

      <div className="hack-section-label" style={{ marginTop: 40 }}>Role perspectives</div>
      <p className="hack-section-sub">The following inputs are suggested responses for each stakeholder role. Copy each block into the corresponding role on the Inputs page.</p>

      <div className="hack-roles-grid">
        {ROLES.map(r => (
          <div key={r.id} className="hack-role-card">
            <div className="hack-role-header">
              <span className="hack-role-dot" style={{ background: r.color }} />
              <span className="hack-role-name">{r.label}</span>
              <span className="hack-role-sub">{r.sub}</span>
            </div>
            <p className="hack-role-prompt">{r.opening}</p>
            <p className="hack-role-text">{r.text}</p>
          </div>
        ))}
      </div>

    </div>
  )
}
