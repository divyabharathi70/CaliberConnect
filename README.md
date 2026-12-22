# Caliber InterConnect · Phases 1–9

Customer support and engineering services portal with role-based ticket management, secure attachments, live conversations, background notifications, SLA monitoring, incidents, knowledge articles and reports. See Phase 9 below for the full acceptance workflow.

## Run this checkout

Use PowerShell in CaliberConnect. Node 23.7.0 and npm 10.9.2 were used locally. Use Node 24 LTS for new installations. The API needs a local MongoDB service on 127.0.0.1 port 27017. The tested Windows service runs MongoDB 8.2.5. The local environment and demo users have already been provisioned on this machine.

Start Docker Desktop and run `docker compose up -d redis rabbitmq` from CaliberConnect for live presence, caching and queued notifications. Keep the existing Windows MongoDB service running.

Terminal 1

```powershell
Set-Location backend
npm.cmd start
```

Terminal 2

```powershell
Set-Location frontend
npm.cmd run dev
```

Open http://localhost:5173 and use customer@caliberconnect.test, admin@caliberconnect.test or a department demo account with the local password in backend/.env.seed. These accounts are for local development only. Do not publish either environment file.

## Fresh install

Install Docker Desktop with Compose v2. If MongoDB is already running on port 27017, start only Redis and RabbitMQ as above. On a fresh host with port 27017 free, run the following in PowerShell to match the seed and test scripts. Compose otherwise defaults to 27018 to avoid conflicts with Windows MongoDB. Switching databases can make existing accounts appear missing.

```powershell
$env:MONGO_HOST_PORT='27017'
docker compose up -d
docker compose ps
```

Keep this variable set for subsequent Compose starts on that host. Ports bind to loopback. Stop containers with `docker compose down`.

From CaliberConnect on a fresh checkout only, run these PowerShell commands.

```powershell
Set-Location frontend
npm.cmd ci
Copy-Item .env.example .env
npm.cmd run build
Set-Location ../backend
npm.cmd ci
node -e "const fs=require('fs'),key=()=>require('crypto').randomBytes(48).toString('hex');fs.writeFileSync('.env',fs.readFileSync('.env.example','utf8').replace('JWT_SECRET=','JWT_SECRET='+key()),{flag:'wx'});fs.writeFileSync('.env.seed','SEED_PASSWORD='+key().slice(0,48),{flag:'wx'})"
node --env-file=.env.seed seed.js
node --env-file=.env.seed seed-routing.js --agents
npm.cmd test
```

The seed only inserts missing records. Changing the password file will not reset existing users. For a dedicated Atlas development database, set MONGODB_URI to its connection string and set DEMO_ACCOUNTS_DATABASE to its exact database name. The seed and picker require a loopback client origin and are disabled in production.

## Verification

With the API running, from backend run

```powershell
Invoke-RestMethod http://127.0.0.1:4001/api/health
npm.cmd test
node --env-file=.env.seed smoke.js
npm.cmd ls --depth=0
npm.cmd audit
```

The integration suite uses a randomly named local database and drops only that test database. It requires a local MongoDB server even when the application uses Atlas. The smoke check signs all listed demo users out of all sessions. Repeat the dependency checks from frontend and run `npm.cmd run build`.

1. Sign in with each demo account and check the verified role. Sign out and revisit /workspace. Expect a redirect to sign-in.
2. Enter an invalid email and a short password. Then try a valid email and incorrect password. Check field errors and the server rejection.
3. Register a unique company. Confirm pending status, blocked login and duplicate company rejection. No public request can select a role or attach to an existing company.
4. New accounts and companies start disabled. An operator must independently verify business identity and email before activating both records. Use Companies and Customers in the administrator workspace. Password assistance provides instructions only.
5. Tokens live in memory for up to one hour. Reloading clears the browser session. Logout advances a database version to invalidate all existing tokens for that user.

## Troubleshooting

Check `Get-Service MongoDB` and the API health endpoint if startup fails. Match CLIENT_ORIGIN to the exact browser origin and VITE_API_URL to the backend port plus /api. Restart after environment changes. Use a random JWT_SECRET of at least 48 characters. If installation encounters ECONNRESET, rerun npm ci --prefer-offline --maxsockets=3. After 20 authentication attempts per IP in 15 minutes, wait for the rate limit to clear.

## Files and dependencies

- Root .gitignore, docker-compose.yml and README.md cover local setup.
- Both package.json and package-lock.json files pin the dependency trees. Both .env.example files describe local configuration.
- Backend app.js, server.js, config/{env,db}.js, controllers/auth.js, middleware/auth.js, models/accounts.js, routes/auth.js and validators/auth.js implement Express, Mongoose, bcrypt, JWT, Zod, dotenv, Helmet, CORS and rate limiting. seed.js, smoke.js and test/auth.test.js provide demo accounts and verification with Node and Supertest.
- Frontend index.html, tsconfig.json, vite.config.js, tailwind.config.js, postcss.config.js, src/{App.tsx,main.tsx,style.css}, src/services/api.ts and src/pages/auth/AuthForm.tsx provide React, TypeScript, Vite, Tailwind, Inter, React Router, Axios, React Hook Form, Zod and Lucide.
- Socket.IO client and server, Redis, amqplib, Multer, Nodemailer and Recharts are dependencies for later phases. They do not run in the first two phases.



## Phase 2 directory

No additional packages, credentials or database migrations are required. MongoDB creates the Department and Project collections and indexes on API startup. Reuse the startup commands above. Refreshing the browser requires a fresh login.

1. As admin@caliberconnect.test open Companies. Verify a pending company independently before editing it to Active. Then activate its representative under Customers. For a second representative, choose Add new under Customers and select that company. A company and a user must both be active.
2. Add a department with comma-separated technical categories. Create a support agent, select that department and enter comma-separated skills. Edit the agent to transfer departments. Membership is derived from the agent record. Editing a customer or agent revokes their existing sessions.
3. Create a project under ABC Technologies and another under a different test company. Sign in as customer@caliberconnect.test. Only ABC Technologies projects should appear. The owning company of a project or customer cannot be changed after creation.
4. Sign in with a department demo account. The agent sees assigned and authorized department tickets. Directory administration is restricted to admins.
5. Use npm.cmd test in backend to run all isolated suites. With the API running, node --env-file=.env.seed smoke.js checks each directory endpoint with each demo role and signs out all demo sessions.

The API provides GET and POST on /api/companies, /api/customers, /api/agents, /api/departments and /api/projects. Append /{id} for GET or PUT. List requests accept page, limit and search. Companies and users accept active. Administrators can filter customers and projects by companyId and agents by departmentId.

Phase 2 adds backend/models/directory.js, validators/directory.js, routes/directory.js and test/directory.test.js. It updates backend/app.js, config/db.js and smoke.js. The frontend adds src/pages/admin/Directory.tsx, Editor.tsx and fields.ts and updates src/App.tsx and src/style.css.


## Phase 3 ticket workflow

No new dependencies, migrations or environment changes are required. Start the API with npm.cmd start from backend and Vite with npm.cmd run dev from frontend. Run npm.cmd test from backend and npm.cmd run build from frontend.

1. Sign in as Customer. Choose Create ticket, enter a subject, description, category and issue type. Select a project when applicable. Submit and record the CC number.
2. As Admin, search for the number, change priority and assign an active agent. To test reassignment, create another active agent in Support agents and supply a reason. See Automatic routing below for eligibility, transfers and category plus issue type matching.
3. As the assigned Support agent, accept the assignment, select Wait for customer, resume work and resolve with root cause, troubleshooting steps, a public summary and a supporting file.
4. As Customer, check the public summary. Reopen with a reason or confirm closure. Only an administrator can reopen a closed ticket. Reopened tickets retain their agent, who can resume work. The customer workspace is shared across the company.
5. For a conflict test, open the same active ticket in two independently signed-in admin tabs. Change priority in one, then attempt a different update in the stale tab. Expect HTTP 409 and a Refresh ticket option.

The API offers GET and POST /api/tickets, GET and PUT /api/tickets/:id, GET /api/tickets/:id/history and PATCH actions for assign, reassign, status, priority, resolve and reopen. Updates require the last version number. The creator can edit the issue through PUT while open. History and assignments are embedded to commit atomically on standalone MongoDB. Date filters use UTC. Response targets are development defaults. Manual escalation is available. Automatic SLA escalation is scheduled for Phase 8.

Added backend/models/ticket.js, validators/ticket.js, routes/tickets.js, services/tickets.js and test/tickets.test.js. Updated backend/app.js and config/db.js. Added frontend/src/components/tickets/Tickets.tsx and Details.tsx. Updated frontend/src/App.tsx, pages/admin/Directory.tsx and services/api.ts.


## Phase 4 conversations and supporting files

The existing Multer, Mongoose, React Hook Form, Axios and Zod packages handle uploads, storage and validation. No new installs, migration or environment changes are required. Restart the API with npm.cmd start from backend and start the frontend with npm.cmd run dev from frontend. Run npm.cmd test in backend and npm.cmd run build in frontend.

1. As Customer, create a ticket with a TXT, PDF, JPEG or PNG attachment. Open the ticket and download the file. Post a public message. Uploads allow up to three nonempty files per submission, each at most 5 MiB.
2. As Admin, assign the ticket to the demo agent. Unrouted tickets without an assignment or department are intentionally invisible to agents.
3. As Support agent, accept the assignment. Add a private note with a log file. Switch to Conversation and send a public response. Switching tabs clears unsent drafts and selected files. New messages appear live on the newest page. Refresh is available as a fallback. Only the first public support agent reply sets the first response timestamp.
4. As Customer, verify that the public response is visible and that no private tab, note or log appears. As Agent, complete the resolution with public evidence. Keep confidential documents on private notes.
5. As Customer, confirm closure and submit a rating from one to five. One rating is accepted per ticket. Closed conversations are read-only.

The API provides GET and POST on /api/tickets/{id}/comments and /feedback, and GET on /api/tickets/{id}/attachments/{fileId}. Use multipart field files for uploads, and visibility PUBLIC or INTERNAL for comments. Each comment page contains up to 25 messages. File contents are stored in separate MongoDB documents. Downloads require access to both the ticket and the file’s parent record. Content checks cover size, extension, MIME type and signature or UTF-8 validity. These checks do not scan for malware.

New files include backend/models/conversation.js, middleware/files.js, routes/conversation.js and frontend/src/components/tickets/{Conversation,Files}.tsx. Updated backend/config/db.js, models/ticket.js, routes/tickets.js, test/tickets.test.js and frontend/src/components/tickets/{Details,Tickets}.tsx.


## Phase 5 live events

Run npm.cmd ci from backend on a fresh checkout to install the Socket.IO test client. The server and browser clients were already application dependencies. No new environment settings are required. The socket uses the origin of VITE_API_URL and the API accepts CLIENT_ORIGIN. Use the exact configured frontend hostname. The default is http://localhost:5173.

From CaliberConnect in separate PowerShell terminals run the following commands.

- API — Set-Location backend then npm.cmd start
- Browser app — Set-Location frontend then npm.cmd run dev
- Regression suite — Set-Location backend then npm.cmd test
- Socket checks only — Set-Location backend then node --test test/socket.test.js
- Production build — Set-Location frontend then npm.cmd run build

Open three tabs and use a different demo role in each. Admin can see agent presence under Support agents. Create a ticket as Customer and check the admin queue without reloading. Assign the ticket and watch the agent queue. Open the same ticket in each tab. Send a public reply, then add a private note with the admin viewing Private notes. Customer receives only the public message. Change priority or status, and try Escalate ticket as Admin. An escalation reason is recorded in staff history. Reassignment removes access from an agent who no longer has department or assignment access. Closing one of several tabs for an agent leaves them online. Signing out revokes every session for that account.

Socket.IO verifies the same JWT and active account as HTTP. It joins user:{id} automatically and checks ticket:join against the database before joining ticket:{id}. Ticket writes still use HTTP. After successful persistence, the server publishes ticket:created, ticket:assigned, ticket:reassigned, ticket:updated, ticket:statusChanged, ticket:escalated or message:new as applicable. The UI fetches authorized data and rejoins the open room on reconnect. Private note events go only to authorized staff viewing that ticket. Online status is single-server connection presence, not agent scheduling. agent:availabilityChanged updates the admin list. Phase 6 now persists alerts. Phase 7 adds Redis presence.

Added backend/config/socket.js, backend/test/socket.test.js, frontend/src/services/live.ts and frontend/src/components/notifications/LiveAlerts.tsx. Updated backend package files, server.js, middleware/auth.js, controllers/auth.js, routes/{tickets,conversation,directory}.js, validators/ticket.js and services/tickets.js. Updated frontend/vite.config.js, src/App.tsx, src/pages/admin/Directory.tsx and src/components/tickets/{Tickets,Details,Conversation}.tsx.


## Phase 6 persistent notifications

The Windows MongoDB service at 127.0.0.1 port 27017 contains the existing demo accounts. The optional Compose MongoDB on 27018 is a separate database. Keep backend/.env pointed at 27017 for this checkout. Docker Desktop must be running for the Compose RabbitMQ broker, even if its window is closed. The API can still save tickets and messages while the broker is offline.

From the CaliberConnect directory in PowerShell, start the broker and API with

```powershell
docker compose up -d rabbitmq
docker compose ps rabbitmq
Set-Location backend
npm.cmd start
```

From a second terminal run

```powershell
Set-Location frontend
npm.cmd run dev
```

Check the worker and run the tests from a third terminal. The retry and dead-letter warnings in the broker test are intentional. Test queues have unique names and are removed after each run.

```powershell
Invoke-RestMethod http://localhost:4001/api/health
Set-Location backend
$env:TEST_RABBITMQ='1'
npm.cmd test
Set-Location ../frontend
npm.cmd run build
```

Sign in as Admin and Customer in separate tabs. Create a ticket as Customer. The admin bell should gain one unread item. Sign in again to check persistence, then click the alert to read it and open the ticket. Assign an agent, exchange public messages, change status and try manual escalation. Check Unread and Mark all read. Staff-only notes never enqueue notifications. Existing tickets are not backfilled.

The API process runs a worker using the existing amqplib package. Ticket actions and public replies embed pending jobs in the same MongoDB write. The publisher removes jobs only after RabbitMQ confirmation. The durable caliber.notifications.v1 queue uses persistent messages and consumer acknowledgements. Processing failures route to .retry for five seconds, up to three retries, then .dead for inspection. Event and recipient IDs uniquely identify each notification. The worker stores MongoDB notifications before emitting notification:new over Socket.IO. Recipients are active admins, the customer company and the assigned agent, excluding the actor. Ticket access is checked again for inbox reads. GET /api/notifications supports page, limit and unread. PATCH /api/notifications/{id}/read and PATCH /api/notifications/read-all update the signed-in user's inbox.

The health response reports notifications as connected, connecting or retrying. The worker reconnects automatically. If the broker is down check docker compose logs rabbitmq and RABBITMQ_URL. The default URL is amqp://localhost:5672. For optional mail, configure SMTP_URL and SMTP_FROM in backend/.env, then restart. Nodemailer is already installed. Use only disposable test recipients during development. Email is disabled by default.

New backend files include config/rabbitmq.js, models/notification.js, workers/notifications.js, routes/notifications.js and test/notifications.test.js. Changes also cover backend/.env.example, app.js, server.js, config/{db,env,socket}.js, models/{ticket,conversation}.js, routes/{tickets,conversation}.js, test/socket.test.js, frontend/src/components/notifications/LiveAlerts.tsx and frontend/vite.config.js. No additional npm dependencies are required.


## Phase 7 Redis presence and caching

The existing redis npm package uses REDIS_URL from backend/.env. No new packages or database migrations are required. Keep the Windows MongoDB service on port 27017. From CaliberConnect run these PowerShell commands in separate terminals.

```powershell
docker compose up -d redis rabbitmq
docker compose exec redis redis-cli ping
Set-Location backend
npm.cmd start
```

```powershell
Set-Location frontend
npm.cmd run dev
```

```powershell
Invoke-RestMethod http://localhost:4001/api/health
Set-Location backend
$env:TEST_REDIS='1'
$env:TEST_RABBITMQ='1'
npm.cmd test
Set-Location ../frontend
npm.cmd run build
```

The health response reports redis as connected or fallback. During an outage the API loads totals from MongoDB and tracks connected agents locally. The API uses a single Socket.IO server with a process-specific Redis namespace. Multiple API replicas would require shared presence coordination, cache invalidation and the Socket.IO Redis adapter.

- Agents can select Available, Busy, Unavailable or Away in the sidebar. GET /api/agents/availability returns the agent’s own status or the active roster for admins. PATCH on the same path accepts a status only for the signed-in agent. New agents default to Available. Reconnecting restores the saved preference. The last disconnect clears presence. A heartbeat renews the 45-second expiry every 15 seconds.
- Open Admin → Support agents and change the status in an agent tab. A second tab for the same agent should retain the selection. Closing one tab leaves the other online. Logout ends all sessions.
- For suggestions, use the assignment panel described in Automatic routing. The API rechecks current membership, availability and capacity at confirmation.
- The queue shows totals before filtering. GET /api/analytics/admin covers all tickets, /agent covers personal assignments and /customer covers the signed-in company. X-Cache reports MISS, HIT or BYPASS. Ticket writes invalidate dashboard totals immediately. Dashboard entries expire after 30 seconds. Workloads and availability are read separately on each assignment request.

Added backend/config/redis.js, backend/routes/operations.js, backend/test/redis.test.js and frontend/src/components/{agent/Availability,admin/Assignment,tickets/Summary}.tsx. Updated backend/{app,server,config/socket,routes/directory,routes/tickets,test/socket.test}.js, frontend/vite.config.js, frontend/src/services/live.ts, frontend/src/pages/admin/Directory.tsx and frontend/src/components/tickets/{Tickets,Details}.tsx.

The backend package.json test script runs suites serially to reduce simultaneous database and broker startup load. Concurrency checks still run simultaneous ticket writes within their suite.


## Phase 8 · Service levels, incidents, knowledge and reporting

Use the existing MongoDB connection and environment files. No extra packages are required. Run each service in its own PowerShell terminal from CaliberConnect.

```powershell
docker compose up -d redis rabbitmq
Set-Location backend
npm.cmd start
```

```powershell
Set-Location frontend
npm.cmd run dev
```

Open http://localhost:5173/login and use the demo accounts in separate browser profiles.

1. As admin, check Overview and Reports. Compare counts with Tickets. Volume uses UTC dates with ticket activity. Average resolution time uses completed resolutions. Cached metrics may take 20 seconds to refresh.
2. Open SLA settings. Default response targets in minutes are Critical 15, High 60, Medium 240 and Low 480. Resolution targets are optional. Changes apply to new or reprioritized tickets. Use a short target on a test ticket to see a warning within ten minutes of the deadline and escalation after a missed deadline. The API checks every 30 seconds. Check activity history and staff notifications.
3. Assign two test tickets to one agent. In Incidents, group them, add an update and resolve the incident. A staff member needs access to every linked ticket to view the incident.
4. In Knowledge base, save a draft as a support agent. Edit it, select **Publish to customers** and save, then search for it as the customer.

Run the integration suite with local MongoDB, Redis and RabbitMQ running, then build the client.

```powershell
Set-Location backend
$env:TEST_RABBITMQ='1'
$env:TEST_REDIS='1'
npm.cmd test
Set-Location ../frontend
npm.cmd run build
```

### Phase 8 files

- Backend additions in backend/ include models/support.js, services/sla.js, routes/monitor.js, routes/resources.js, routes/overview.js and test/support.test.js.
- Backend updates include app.js, server.js, config/db.js, models/ticket.js, models/notification.js, workers/notifications.js, services/tickets.js, routes/tickets.js, routes/conversation.js and routes/directory.js.
- Client additions in frontend/src/ include hooks/useResource.ts, components/common/Support.tsx, pages/Overview.tsx, pages/Monitor.tsx, pages/Incidents.tsx and pages/Knowledge.tsx.
- Client updates include frontend/src/pages/admin/Directory.tsx and frontend/src/style.css. Project instructions are in README.md.

## Phase 9 · Acceptance and security checks

Run the Phase 8 PowerShell verification block with both integration flags enabled. Require zero failures and zero skipped tests. Run these additional checks from the project root.

```powershell
docker compose config --quiet
Invoke-RestMethod http://127.0.0.1:4001/api/health
foreach ($folder in 'backend','frontend') {
  Push-Location $folder
  npm.cmd ls --depth=0
  npm.cmd audit
  Pop-Location
}
```

Expect ready to be true and both redis and notifications to be connected. Tests use disposable databases on localhost. Keep the test database guard enabled. The suite checks the following areas in backend/test/.

| Test file | Acceptance criteria |
| --- | --- |
| auth.test.js | Browser headers, origin restrictions, request size, JSON errors, password hashing, token expiry, roles, disabled users and logout |
| directory.test.js | Company boundaries, agent access and account activation |
| tickets.test.js | Creation, assignment, reassignment, invalid transitions, stale edits, comments, note privacy, attachments, resolution and closure |
| socket.test.js | Authenticated rooms, delivery, privacy and revocation |
| notifications.test.js | Delivery, retries, dead letters and redelivery |
| redis.test.js | Presence and scoped cache |
| support.test.js | SLA deduplication, incident access, publishing and reports |

### Manual end-to-end walkthrough

Use three separate browser profiles at http://localhost:5173/login. Use a development company and test files without personal information. These actions create persistent records.

1. **Admin**. Confirm the demo company and customer are active. Set up a department and an active project for that company. Ensure two active agents have the required department access. Create a second test agent if needed.
2. **Customer**. Open Tickets and create a High priority ticket for that project. Use “Board voltage mismatch” and “The board reads 3.0 V where 3.3 V is expected after restart.” Choose an available category and issue type. Attach a small TXT file. Record the ticket number and verify it opens with a response deadline.
3. **Admin**. Have both agents sign in and mark themselves Available. Open the ticket, assign the first agent if still unassigned and check the history. Reassign to the second agent with “Specialist review” as the reason. Verify the old agent loses ticket access. Sign in as the assigned agent for the remaining steps.
4. **Agent**. Move the ticket to In Progress. Add an internal note with a separate TXT attachment. Send a public reply asking for the board revision. Check the first response time. Move to Waiting for Customer.
5. **Customer**. Check the public reply and notification without refreshing. Confirm the note and its file are absent. Reply with “Revision B”. Check that another company cannot access the ticket or its files.
6. **Agent**. Resume work and resolve the ticket. Use “Incorrect regulator setting” for root cause, “Checked output and corrected the setting” for troubleshooting and “Verified 3.3 V after restart” for public resolution. Attach public evidence only.
7. **Customer**. Verify the resolution, confirm closure and submit feedback. Confirm the closed conversation rejects further replies. **Admin** should see the complete transition history and updated reports after the cache expires.
8. Sign out of each profile and verify protected pages require login. Repeat the SLA and knowledge checks in Phase 8.

### Deployment boundaries

Demo passwords are set through the backend development seed. Before external deployment, disable demo accounts, configure a unique server JWT secret and exact client origin, and use HTTPS. Keep database, queue and cache services private. Configure SMTP only if email delivery is required.

Phase 9 changed backend/app.js, backend/test/auth.test.js, docker-compose.yml and README.md. The API applies no-store to parser errors. Compose accepts an optional MongoDB host port. No new packages are required.

## Automatic routing

### Local setup and walkthrough

Start Redis, RabbitMQ, MongoDB, the API and Vite as described above. For an existing development database without mappings, run the optional seed once from backend.

```powershell
node --env-file=.env.seed seed-routing.js --agents
```

The local development seed adds up to six example departments and skips existing names or categories. With `--agents` it provisions two support accounts on a fresh installation for every department, including custom ones. Without that flag it only seeds mappings. It requires the local caliberconnect database on port 27017, refuses production, and never runs at startup.

**Development logins** use the password from backend/.env.seed. The local development sign-in page has a **Demo accounts** picker that fills the chosen email and uses VITE_DEMO_PASSWORD if configured in frontend/.env.development.local. You can also sign in manually with admin@caliberconnect.test, customer@caliberconnect.test, customer2@caliberconnect.test, or one of the agents below. Use **Support agents** to look up the other seeded agent's email for each department.

| Department | Demo email |
| --- | --- |
| Hardware Engineering | hardware@caliberconnect.test |
| Software Development | software@caliberconnect.test |
| API & Integration | api@caliberconnect.test |
| Network & Infrastructure | network@caliberconnect.test |
| Database Administration | database@caliberconnect.test |
| Customer Operations | operations@caliberconnect.test |

Run `node --env-file=.env.seed seed-routing.js --agents` from backend to add missing demo agents. This development command fills two active demo slots per department without changing existing accounts or passwords.

Use Support agents > Edit to set the department or select No department. Reassign active tickets before transferring, removing or disabling a member. Active counts include only ASSIGNED, IN_PROGRESS, WAITING_FOR_CUSTOMER and REOPENED tickets owned by the agent. Total assigned counts all tickets currently owned, including completed tickets. Dashboard assignment counts use the destination department at the time of the event. Manual reassignments exclude initial manual assignments. Unavailable totals include leave, inactive accounts and Away. Agents start in Assigned to me and can still open the authorized department queue.

 Run one API process. The live presence registry and assignment lock are process-local.

1. Sign in as Admin. In Departments, edit categories and issue types as comma-separated lists. Each type applies to all categories on that department. An active pair can belong to only one department. Deactivation suspends matching and preserves history. Reactivate to change its mappings.
2. In Support agents, edit an agent, select Hardware Engineering and save. The default limit is 10 active tickets. Choose No department to remove membership. Mark leave with On leave. Membership changes invalidate the agent session. Sign in again as the agent in a different browser profile, wait for Live and select Available. Set up a different agent in API & Integration to test transfers.
3. As Customer, create a ticket with Hardware Engineering and PCB Validation Failure. Expect ASSIGNED, a department, agent, time and an automatic history entry. Try API & Integration with API Integration Failure. Check the agent queue and admin Overview without reloading.
4. Set all matching agents to Busy or Unavailable and repeat. Expect OPEN, the same department, no agent and an admin alert. For an unmapped case use a legacy category with no mapping and enter a type. Expect OPEN with no department and a configuration alert. Click the unassigned count in Overview to review these cases. Existing open tickets are not automatically redistributed when availability changes.
5. Restore availability. Open a ticket as Admin, choose a destination, select a candidate, enter a reason for a transfer or reassignment and confirm. For a specialist belonging to another department explicitly select the override and give a reason. The selected destination stays on the ticket. Verify the timeline, old and new queue visibility, and notifications.

### Rules and interfaces

- GET /api/tickets/options returns active mappings. POST /api/tickets accepts category and issueType, never customer-supplied assignment fields. The server matches both trimmed labels exactly. Editing an open issue type through PUT /api/tickets/:id runs routing again.
- POST and PUT /api/departments (PUT uses /:id) manage name, description, categories, issueTypes and isActive. GET includes agents and ticketCount. Agent membership is stored only on User.departmentId through /api/agents. Agent records also store workloadLimit, onLeave and availability. PATCH /api/agents/availability updates the current agent only.
- Eligible agents belong to active departments, are available, active, off leave and below their limit. Both automatic and manual assignment use the saved availability even while the agent is offline. Redis tracks connection presence separately. Busy, Away and Unavailable all block assignment.
- The eligible agent with the lowest active count wins. Only the current owner gets credit for each active ticket. Ties favor whoever has waited longest since receiving an assignment, including tickets later transferred away. Agents with no assignment history go first. Agent ID breaks identical timestamps. Capacity decisions are serialized through the ticket save on the single API server. For multiple replicas, add shared locking and shared presence before scaling out.
- GET /api/overview includes department totals for admins. GET /api/tickets accepts admin filters unassigned=true and departmentId. GET /api/assignment-options/:id returns live workload and eligibility. PATCH /api/tickets/:id/assign and /reassign accept version, agentId, departmentId, reason and optional override. Stale versions return 409. The backend checks eligibility again before saving.
- Ticket.assignmentType and assignedAt describe the latest assignment. Embedded assignments retain previous and new agent and department IDs, actor, reason, override and timestamp. The all-zero system ID denotes automation. GET /api/tickets/:id/history contains the timeline. Customer views hide staff reasons and raw assignment documents.
- The existing outbox saves one routing event with the ticket. RabbitMQ workers deduplicate by event and recipient. Socket.IO publishes ticket:created, ticket:assigned, ticket:reassigned and ticket:updated after persistence with existing room authorization.

### Changed files and checks

New backend files are services/routing.js, seed-routing.js and test/routing.test.js. Updated backend files include models/{accounts,directory,ticket,notification}.js, validators/{ticket,directory}.js, config/{redis,socket}.js, services/tickets.js, routes/{tickets,directory,operations,overview}.js, workers/notifications.js and test/{tickets,redis,socket,support,notifications}.test.js. Frontend changes are in src/pages/admin/{Directory.tsx,Editor.tsx,fields.ts}, src/pages/Overview.tsx, src/components/admin/Assignment.tsx, src/components/agent/Availability.tsx and src/components/tickets/{Tickets,Details,Files}.tsx. No new packages are needed.

Use the Phase 8 verification commands for the complete suite and build. For the dedicated routing scenarios alone, run node --test test/routing.test.js from backend. That test uses isolated availability inputs. The full run additionally checks live Redis presence, socket delivery and RabbitMQ retries and duplicate processing.



## Projects and department assignments

**Company Project Association** in **Admin → Customers → Add new** lists projects for the selected company. Select the projects the individual customer can open, or create another project using the shared editor. Saving or canceling the project editor returns you to the customer draft. Project creation saves immediately. Use **Edit** to add or remove access for an existing customer. An empty selection grants no project access. The Companies page and company ownership remain in place.

Customer ticket lists, statistics, comments and notifications use the authenticated ticket creator. Customers can still view their own existing tickets after project access is removed. Related issue lists on shared projects include only tickets created by the signed-in customer. Run `node --test test/customer-visibility.test.js` from backend to verify three customer accounts with different selections at the same company.

Every new project needs a company. Use **Edit project** to associate a legacy project or change its company. A project with tickets from another company or attached documents cannot be moved through this workflow. The app preserves legacy projects without assigning them automatically. When **Share project manager and technology summary with company customers** is checked, customers can see those fields. Internal technical notes and staff documents remain restricted.

1. As Admin, open **Projects → Create project**. Enter a unique key, choose the company and status, and enter technical details, dates, and scope. Select **Active** to accept new tickets. Use the project tabs to create components and versions. Choose an active department on each component that needs explicit routing.
2. In **Documents**, upload up to three PDFs, PNGs, JPEGs or text files at a time, each up to 5 MB. Project documents default to staff access. Choose customer visibility only for documents intended for the project company. Project technical fields and private documents are available to admins and staff with a ticket in that project through their current ticket scope.
3. As Customer, select an active company project and an active component where configured. Select a released version when relevant. Choose the category and issue type and submit. Choose **General support** for an issue without a project.
4. The backend checks company, project status, component ownership, version ownership, and the configured issue type. The component's active department takes precedence and the routing decision appears in history. The existing service selects the available agent with the lowest active workload and retains the department if no agent qualifies.
5. As Agent, open the ticket to see its project context and authorized documents. Open **View Full Project Details** for components, releases, and related issues. The assigned queue and its filters use the current ticket assignment.
6. As Admin, open **Support agents** and expand a department. The list separates current assignment availability from online presence. Use **Assigned tickets** to see an agent's workload. Use the ticket's assignment controls to transfer ownership and record a reason before changing membership for an agent with active tickets.
7. Archive a project to stop new tickets. Historical tickets retain their project, component, and release references.

The existing /api/projects resource handles project creation, filters, editing, status, components, releases and documents. Project updates use the same notification outbox as ticket activity. Project sockets publish only to authorized sessions, and notification reads and document downloads recheck access.

Legacy project statuses are translated on read. Existing project records without a key display a generated key until edited. Existing free-text project labels remain on historical tickets. The two new ticket references point to embedded project components and versions. Availability and ticket assignment update on the current single API process.

Run node --test test/projects.test.js from backend for the focused project and routing checks. The full suite uses TEST_REDIS=1 and TEST_RABBITMQ=1 as above.
