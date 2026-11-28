# productivity_machine

A web app for running structured pre-mortems with cross-functional teams. Each stakeholder role records its perspective. Claude, running on Amazon Bedrock, then synthesises those perspectives into a report showing where the team agrees, where it disagrees, and which decisions are needed. The team repeats the cycle over several iterations until it aligns.

The app has had several working names, and you will see them in places: **Syntheloop** in `package.json`, **Premortem** in the scripts and AWS resource names, and **The Progress Machine** as the page title.

---

## How it works

1. **Create a project.** An admin creates a project and fills in five context fields: the problem to be solved, the ideal outcome, the expected outcome, challenges and risks, and assists and benefits.
2. **Set up roles.** Each project starts with six default roles: UX/UI, Engineering, Pedagogy, Project management, Business, and Sales and marketing. Admins can edit them until the project begins. An admin invites a person to each role by email.
3. **Collect perspectives.** Each invited person signs in, is taken straight to their own role, and answers that role's opening question. They flag their position as *Blocking*, *Concern* or *Aligned*. Claude Haiku extracts the key points from their answer: concern, need, proposed solution and rationale.
4. **Run the synthesis.** The admin sets a weight for each role and a report tone, from relaxed to formal, then runs the synthesis. It has three stages, each using Claude Sonnet:
   1. **Per-role distillation:** each role's input is summarised, with the roles processed in parallel.
   2. **Cross-role analysis:** the summaries are compared across roles.
   3. **Report formatting:** the analysis is written up in the chosen tone.
5. **Review the report.** The report covers:
   - **Alignment:** where each role stands.
   - **Tensions:** disagreements between roles, with a classification of each.
   - **Decisions:** the decisions required, with their urgency.
   - **Next iteration:** open questions, and refined project context to carry forward.
   - **Scenarios:** a comparison of results under different role weightings.

   The report can be exported as JSON.

A **Hackathon** page explains the concept and provides example inputs to try.

---

## Architecture

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite and React Router. The browser calls AWS directly through the AWS SDK for JavaScript v3. |
| Sign-in | Amazon Cognito. Users are created only by an admin; there is no public sign-up. Invited users set their own password on first sign-in. |
| AWS credentials | A Cognito identity pool issues short-lived credentials to signed-in users. No long-term keys are built into the app. |
| Access control | There are two Cognito groups, Admins and Users, each mapped to its own IAM role. Each non-admin user is tied to one project and one role through custom attributes on their account. |
| Data | Two Amazon DynamoDB tables: `premortem` for project data by iteration, and `premortem_roles` for each project's roles. |
| AI | Amazon Bedrock: Claude Haiku 4.5 for extracting role inputs, and Claude Sonnet 4.6 for synthesis. Both are called through EU cross-region inference profiles. |
| Hosting | A private Amazon S3 bucket served through Amazon CloudFront, with SPA routing support |

> **Security note.** Limiting non-admin users to their own role and project is enforced in the user interface only. The Admins and Users IAM roles currently have the same data permissions. This is a deliberate starting point: tightening access means editing the Users policy only. Bear this in mind before using the app with sensitive data.

---

## Prerequisites

- Node.js and npm.
- AWS CLI v2, configured with credentials that can create DynamoDB tables, Cognito user and identity pools, IAM roles and policies, S3 buckets and CloudFront distributions.
- Amazon Bedrock access to Claude Haiku 4.5 and Claude Sonnet 4.6.

The scripts deploy to `eu-north-1`. To use another region, change `REGION` at the top of each script. They use your `default` AWS CLI profile unless you set `AWS_PROFILE`, for example `AWS_PROFILE=myprofile ./deploy-aws-backend.sh`.

---

## Setup

### 1. Deploy the backend

Edit the `ADMIN_EMAILS` list near the top of `deploy-aws-backend.sh` to contain the email addresses of the first admins, then run:

```bash
./deploy-aws-backend.sh
```

This creates the DynamoDB tables, the Cognito user pool and app client, the two groups, the identity pool and its IAM roles, and the initial admin users. At the end it prints the environment values the app needs.

### 2. Configure the app

Create `.env.local` in the project folder using the printed values:

```
VITE_AWS_REGION=...
VITE_COGNITO_USER_POOL_ID=...
VITE_COGNITO_CLIENT_ID=...
VITE_COGNITO_IDENTITY_POOL_ID=...
```

Optionally, set `VITE_BEDROCK_REGION` to call Bedrock in a different region from the other services. `.env.local` is listed in `.gitignore`, so it is not committed.

### 3. Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000 and sign in with an admin account.

### 4. Deploy the frontend

```bash
./deploy_frontend.sh
```

The first run creates the S3 bucket and CloudFront distribution, then builds and uploads the app and prints its URL. Later runs reuse the same resources: they rebuild, upload and clear the CloudFront cache. The script records the bucket and distribution in `.frontend-deploy-state`. Delete that file to start again with new ones.

---

## Admin scripts

Each of these needs the user pool ID from step 1:

```bash
export PREMORTEM_USER_POOL_ID=<UserPoolId>
```

| Script | Purpose |
|---|---|
| `./add-admin.sh <email>` | Add another admin to the existing user pool |
| `./add-role-user.sh <email> <project_id> <role_id>` | Create a non-admin user tied to one project and role. Admins can also invite users from the Admin page. |
| `./update-admin-permissions.sh` | One-off upgrade that gives the Admins role permission to invite users by email. Only needed for backends deployed before email invites existed. Safe to re-run. |
| `./update-invite-email.sh` | Update the wording of the Cognito invitation email in place. Safe to re-run. |

---

## Project structure

```
src/
├── App.jsx                # Routing; sign-in gate
├── main.jsx               # Entry point
├── components/
│   ├── Nav.jsx            # Top navigation
│   └── RoleGate.jsx       # Routes non-admins to their own project and role
├── context/
│   ├── AppContext.jsx     # Shared application state
│   ├── awsAuth.js         # Cognito sign-in and AWS credentials
│   ├── bedrock.js         # Claude calls through Amazon Bedrock
│   ├── cognitoAdmin.js    # Admin-only user invitations
│   ├── dynamodb.js        # Project data storage
│   ├── roles.jsx          # Role storage and default roles
│   └── synthesis.js       # Three-stage synthesis pipeline
├── pages/
│   ├── LoginPage.jsx      # Sign-in and first-time password setup
│   ├── ProjectsPage.jsx   # Project list and creation (admins)
│   ├── ContextPage.jsx    # Project context fields
│   ├── InputsPage.jsx     # Role perspectives and extraction
│   ├── AdminPage.jsx      # Roles, weights, tone and synthesis (admins)
│   ├── ReportsPage.jsx    # Synthesis reports and comparisons
│   └── Hackathonpage.jsx  # Concept overview and example inputs
└── styles/
    └── global.css         # Shared styles
```

---

## Licence

MIT. See [LICENSE](LICENSE).
