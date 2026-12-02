# Employee Onboarding Automation — Master Reference Document

**BITS Pilani, Work Integrated Learning Programme**
**Scalable Services — Assignment 2**
**Team:** Meghana Anumula
**Deadline:** 5 December 2026

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Core Architectural Principle](#2-core-architectural-principle)
3. [System Architecture](#3-system-architecture)
4. [User Roles](#4-user-roles)
5. [Service Breakdown](#5-service-breakdown)
   - 5.1 Profile Service
   - 5.2 Checklist Service
   - 5.3 Provisioning Service
   - 5.4 Notification Service
6. [Communication Patterns](#6-communication-patterns)
7. [Architectural Components](#7-architectural-components)
8. [End-to-End User Journey](#8-end-to-end-user-journey)
9. [RabbitMQ Event Catalog](#9-rabbitmq-event-catalog)
10. [Data Models](#10-data-models)
11. [Circuit Breaker — Deep Dive](#11-circuit-breaker--deep-dive)
12. [Docker — Containerisation](#12-docker--containerisation)
13. [Kubernetes Deployment](#13-kubernetes-deployment)
14. [Failure Demonstrations](#14-failure-demonstrations)
15. [Architecture Decisions](#15-architecture-decisions)
16. [Before vs. After Docker](#16-before-vs-after-docker)
17. [Quick Reference — All API Endpoints](#17-quick-reference--all-api-endpoints)

---

## 1. Project Overview

### Domain

**Employee Onboarding Automation** — a system that orchestrates the end-to-end onboarding of a new joiner at an organisation. When HR creates a new employee profile, the system automatically generates a personalised onboarding checklist, provisions tool access (GitHub, Jira, BTP, VPN, laptop), and notifies all relevant stakeholders — HR, the new joiner, their manager, and IT Admin.

### Problem Statement

Traditional onboarding is manual and error-prone:
- HR emails IT to provision tools → emails get lost
- Checklists live in spreadsheets → no visibility into progress
- Managers forget to assign a buddy → new joiner has no support
- No single source of truth for onboarding status

This system automates all of that through four independent microservices communicating via REST and RabbitMQ.

### SAP Relevance

This system mirrors **SAP SuccessFactors Onboarding 2.0**, which is used for new hire management, task assignment, and tool provisioning at SAP. The circuit breaker scenario maps to real-world cases where the LDAP/Active Directory API (used for provisioning corporate accounts) is temporarily unavailable.

---

## 2. Core Architectural Principle

### Principle: **Loose Coupling via Asynchronous Event-Driven Communication**

| Aspect | Detail |
|--------|--------|
| **Statement** | Services communicate through published events (RabbitMQ) for non-blocking work, and direct REST calls only when the caller needs an immediate response. |
| **Why it matters** | In an onboarding system, notifications, audit logs, and checklist updates must not block the HR Admin's create-employee request. If the notification service is slow or down, HR should still get a response. Loose coupling ensures that failure in one service does not cascade to others. |
| **Where implemented** | Profile Service publishes `employee.created`; Checklist Service publishes `task.completed` and `checklist.completed`; Provisioning Service publishes `provisioning.success` and `provisioning.failed` — all consumed asynchronously by the Notification Service. |
| **How demonstrated** | Stopping the Notification Service does not break the employee creation flow. The RabbitMQ queue persists the events (durable queue) and delivers them when the service comes back up. |

---

## 3. System Architecture

### High-Level Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│                        CLIENT (HR Admin, etc.)                       │
└──────────────────────────────┬──────────────────────────────────────┘
                               │  HTTP
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    API GATEWAY  (NGINX : 80)                        │
│    /api/employees → Profile  |  /api/checklist → Checklist          │
│    /api/provision → Provision|  /api/notifications → Notification   │
└────────┬────────────┬────────────────┬──────────────────────────────┘
         │            │                │
   REST sync    REST sync         REST sync
         │            │                │
         ▼            ▼                ▼
┌──────────────┐ ┌──────────────┐ ┌──────────────────────┐
│   PROFILE    │ │  CHECKLIST   │ │   PROVISIONING       │
│   SERVICE    │ │   SERVICE    │ │     SERVICE          │
│  :3001       │ │  :3002       │ │  :3003               │
│  PostgreSQL  │ │  MongoDB     │ │  PostgreSQL          │
│  profile_db  │ │  checklist_db│ │  provision_db        │
└──────┬───────┘ └──────┬───────┘ └──────────┬───────────┘
       │                │                     │  Circuit Breaker
       │                │                     ▼
       │                │            ┌─────────────────────┐
       │                │            │   MOCK LDAP  :3005   │
       │                │            │   (GitHub, BTP,      │
       │                │            │    Jira, VPN, Device)│
       │                │            └─────────────────────┘
       │                │
       └──────┬──────────┘
              │
        RabbitMQ Events (async)
              │
              ▼
┌─────────────────────────┐
│   NOTIFICATION SERVICE  │
│   :3004                 │
│   MongoDB               │
│   notification_db       │
│                         │
│  Consumes all events:   │
│  employee.created       │
│  task.completed         │
│  checklist.completed    │
│  provisioning.success   │
│  provisioning.failed    │
│  task.overdue           │
└─────────────────────────┘
```

### Infrastructure Components

```
┌─────────────────────────────────────────────────────────────┐
│                     SHARED INFRASTRUCTURE                   │
├─────────────────┬────────────────────┬─────────────────────┤
│   PostgreSQL    │      MongoDB        │      RabbitMQ       │
│   :5432         │      :27017         │      :5672          │
│                 │                     │  Management: :15672  │
│  profile_db     │  checklist_db       │                     │
│  provision_db   │  notification_db    │  Exchange: onboarding│
│                 │                     │  Type: topic        │
└─────────────────┴────────────────────┴─────────────────────┘
```

---

## 4. User Roles

| Role | Who They Are | What They Do in This System |
|------|-------------|----------------------------|
| **HR Admin** | HR team member managing new hire onboarding | Creates employee profiles, monitors checklists, tracks overall progress |
| **New Joiner** | The employee going through onboarding | Views their checklist, marks tasks complete, updates personal details |
| **IT Admin** | IT team responsible for tool provisioning | Provisions tools, handles manual provisioning when LDAP fails, marks IT tasks done |
| **Manager** | The new joiner's direct manager | Assigns a buddy, sets 30/60/90 day goals, marks onboarding complete |
| **Buddy** | Assigned peer who guides the new joiner | Guides the new joiner through the onboarding process |

---

## 5. Service Breakdown

### 5.1 Profile Service

**Responsibility:** A single employee's existence and lifecycle in the system.
**Single Responsibility:** This service knows only about employee data — name, role, department, status, goals. It does not know how tasks are generated or tools provisioned.

| Property | Value |
|----------|-------|
| Port | 3001 |
| Framework | Node.js + Express |
| Database | PostgreSQL (`profile_db`) |
| ORM | Sequelize |

#### Why PostgreSQL?
Employee data is highly relational and structured — an employee has a manager (foreign key), a buddy (foreign key), and a department. PostgreSQL's strong ACID guarantees ensure that creating an employee and updating their status is transactional. The JSONB column for `goals` gives flexibility for semi-structured goal data without a separate table.

#### Data Model

```
Employee
├── id           UUID, primary key
├── name         STRING, not null
├── email        STRING, unique, not null
├── role         STRING
├── department   ENUM(Engineering, HR, Finance, Sales, Marketing)
├── managerId    UUID
├── buddyId      UUID
├── startDate    DATEONLY
├── status       ENUM(PENDING, ACTIVE, COMPLETED, OFFBOARDED)
├── phone        STRING
├── emergencyContact STRING
├── goals        JSONB (array of { day, goal, dueDate })
├── createdAt    TIMESTAMP
└── updatedAt    TIMESTAMP
```

#### Status Lifecycle

```
PENDING ──► ACTIVE ──► COMPLETED ──► OFFBOARDED
   │                                      ▲
   └──────────────────────────────────────┘
   (employee leaves before completing onboarding)
```

#### API Endpoints

| Method | Path | Actor | Description |
|--------|------|-------|-------------|
| POST | `/employees` | HR Admin | Create new joiner — triggers checklist generation and tool provisioning |
| GET | `/employees` | HR Admin | List all employees; filter by `?department=X` or `?status=Y` or `?manager=ID` |
| GET | `/employees/:id` | All roles | Get full profile + onboarding status |
| PUT | `/employees/:id` | HR Admin | Update full profile (name, role, department, start date) |
| PATCH | `/employees/:id/status` | HR Admin, Manager | Transition status |
| PATCH | `/employees/:id/personal` | New Joiner | Update phone and emergency contact |
| PATCH | `/employees/:id/buddy` | Manager | Assign a buddy to the new joiner |
| POST | `/employees/:id/goals` | Manager | Add a 30/60/90 day goal |
| DELETE | `/employees/:id` | HR Admin | Offboard employee |

#### What happens on POST /employees

```
1. Validate required fields (name, email, role, department, startDate)
2. Create Employee record in PostgreSQL
3. → REST POST to Checklist Service: generate task list (synchronous)
4. → REST POST to Provisioning Service: trigger tool access (synchronous)
5. → Publish employee.created event to RabbitMQ (asynchronous)
6. Return 201 with employee record
```

---

### 5.2 Checklist Service

**Responsibility:** What tasks need to be done, by whom, and by when — for a specific employee.
**Single Responsibility:** This service only knows about tasks. It does not know about tools, notifications, or employee personal details.

| Property | Value |
|----------|-------|
| Port | 3002 |
| Framework | Node.js + Express |
| Database | MongoDB (`checklist_db`) |
| ODM | Mongoose |

#### Why MongoDB?
Tasks are document-shaped — each task has a variable set of fields depending on its category, and the department-specific task templates are best represented as flexible documents. MongoDB's flexible schema allows adding new task types without schema migrations. The `employeeId` field is indexed for fast retrieval of all tasks for a given joiner.

#### Data Model

```
Task (MongoDB Document)
├── _id          ObjectId
├── employeeId   String, indexed
├── title        String
├── description  String
├── owner        ENUM(joiner, IT, manager, HR)
├── category     String (Compliance, IT, Admin, Training, Onboard, Manager)
├── status       ENUM(PENDING, COMPLETED, OVERDUE)
├── dueDate      Date
├── completedAt  Date
├── createdAt    Timestamp
└── updatedAt    Timestamp
```

#### Auto-Generated Task Templates

When a new joiner profile is created, tasks are auto-generated based on department:

**All Joiners (common tasks):**
- Complete GDPR Training (joiner, Day+3)
- Complete Security Training (joiner, Day+3)
- Collect ID card (joiner, Day+1)
- Setup laptop (IT, Day+1)
- Assign buddy (manager, Day+1)
- Set 30/60/90 day goals (manager, Day+7)

**Engineering (additional):**
- Provision GitHub Enterprise access (IT, Day+1)
- Provision SAP BTP access (IT, Day+2)
- Provision Jira access (IT, Day+1)
- Provision VPN access (IT, Day+1)
- Codebase walkthrough with buddy (joiner, Day+5)

**HR (additional):**
- SuccessFactors training (joiner, Day+5)
- Payroll setup (HR, Day+2)
- Benefits enrollment (joiner, Day+7)

**Finance (additional):**
- SAP ERP access provisioning (IT, Day+2)
- Compliance training (joiner, Day+5)

#### API Endpoints

| Method | Path | Actor | Description |
|--------|------|-------|-------------|
| POST | `/checklist/generate` | Profile Service (internal) | Auto-generate tasks based on department |
| GET | `/checklist/overdue` | HR Admin | All overdue tasks across all joiners |
| GET | `/checklist/template?department=X` | HR Admin | Preview task template for a department |
| GET | `/checklist/tasks?owner=IT&status=PENDING` | IT Admin, Manager | Tasks filtered by owner/status |
| GET | `/checklist/progress` | Manager, HR | % completion per joiner |
| GET | `/checklist/:employeeId` | All roles | Full checklist; filter by `?owner=X&status=Y` |
| POST | `/checklist/:employeeId/tasks` | HR Admin | Add a custom one-off task |
| PATCH | `/checklist/:employeeId/tasks/:id/complete` | New Joiner, IT Admin | Mark a task done |
| DELETE | `/checklist/:employeeId/tasks/:id` | HR Admin | Remove a task |

#### Events Published

```
On task marked complete  → publishes task.completed    → Notification Service
On all tasks complete    → publishes checklist.completed → Notification Service
```

---

### 5.3 Provisioning Service

**Responsibility:** Granting and revoking new joiners' access to corporate tools via the LDAP/AD API.
**Single Responsibility:** This service only knows about tool access. It does not manage employee profiles or checklist tasks.

**This service hosts the Circuit Breaker.**

| Property | Value |
|----------|-------|
| Port | 3003 |
| Framework | Node.js + Express |
| Database | PostgreSQL (`provision_db`) |
| ORM | Sequelize |
| Circuit Breaker | `opossum` v8 |

#### Why PostgreSQL?
Provisioning records must be reliable and auditable — we need to know exactly which tools were provisioned, when, and in what state. PostgreSQL's ACID transactions ensure that retrying a failed provisioning job cannot create duplicate records. Status transitions (PENDING → PROVISIONED → REVOKED) are well-modelled as an ENUM.

#### Data Model

```
Provision (PostgreSQL)
├── id            UUID, primary key
├── employeeId    UUID, indexed
├── tool          STRING (github, btp, jira, vpn, device, sap-erp, crm)
├── status        ENUM(PENDING, PROVISIONED, FAILED, QUEUED_FOR_MANUAL, REVOKED)
├── retryCount    INTEGER, default 0
├── provisionedAt TIMESTAMP
├── errorMessage  TEXT
├── manualNote    TEXT
├── createdAt     TIMESTAMP
└── updatedAt     TIMESTAMP
```

#### Tools Provisioned per Department

| Department | Tools |
|-----------|-------|
| Engineering | GitHub Enterprise, SAP BTP, Jira, VPN, Device |
| HR | VPN, Device, BTP |
| Finance | SAP ERP, VPN, Device |
| Sales | CRM, VPN, Device |
| Marketing | VPN, Device |

#### API Endpoints

| Method | Path | Actor | Description |
|--------|------|-------|-------------|
| POST | `/provision/:employeeId` | Profile Service (internal) | Trigger full tool provisioning |
| POST | `/provision/:employeeId/tool` | IT Admin | Provision a single specific tool |
| GET | `/provision/:employeeId` | IT Admin, New Joiner | View provisioning status per tool |
| GET | `/provision?status=PENDING` | IT Admin | All pending provisions across all joiners |
| POST | `/provision/:employeeId/retry` | IT Admin | Retry all failed/queued provisions |
| PATCH | `/provision/:employeeId/manual-complete` | IT Admin | Mark a manually provisioned tool as done |
| DELETE | `/provision/:employeeId` | HR Admin | Revoke all tool access (offboarding) |
| DELETE | `/provision/:employeeId/tool` | IT Admin | Revoke access to a single tool |
| GET | `/provision/circuit-breaker/status` | IT Admin (demo) | View circuit breaker state and stats |

#### Events Published

```
All tools provisioned   → publishes provisioning.success  → Notification Service
Any tool queued manual  → publishes provisioning.failed   → Notification Service
Manual provision done   → publishes provisioning.success  → Notification Service
```

---

### 5.4 Notification Service

**Responsibility:** Keeping all stakeholders informed at every step of the onboarding journey.
**Single Responsibility:** This service only delivers notifications. It does not create employees, tasks, or provision tools — it only reads events from the queue and sends notifications.

| Property | Value |
|----------|-------|
| Port | 3004 |
| Framework | Node.js + Express |
| Database | MongoDB (`notification_db`) |
| ODM | Mongoose |
| Queue Consumer | amqplib (RabbitMQ topic subscriber) |

#### Why MongoDB?
Notifications are append-only audit logs — they are never updated after creation (except to mark as delivered). MongoDB's document model and high write throughput are ideal for this append pattern. No complex relational joins are needed; queries are always by `employeeId` or `event` type.

#### Data Model

```
Notification (MongoDB Document)
├── _id          ObjectId
├── employeeId   String, indexed
├── recipient    String (email address)
├── role         ENUM(joiner, HR, IT, manager)
├── event        String (routing key that triggered this)
├── channel      ENUM(email, in-app, both)
├── subject      String
├── message      String
├── delivered    Boolean, default false
├── deliveredAt  Date
├── createdAt    Timestamp
└── updatedAt    Timestamp
```

#### Event-to-Notification Mapping

| Event Received | Who is Notified | Channel | Message |
|---------------|----------------|---------|---------|
| `employee.created` | New Joiner | Email | "Welcome to SAP! Your onboarding has started" |
| `employee.created` | IT Admin | Email + In-app | "New joiner needs tool access" |
| `employee.created` | Manager | Email | "New joiner [Name] starts on [date]" |
| `employee.created` | HR Admin | Email + In-app | "Onboarding started for [Name]" |
| `task.completed` | HR Admin | In-app | "Task [title] completed by [owner]" |
| `checklist.completed` | HR Admin | Email | "Onboarding complete for [Name]" |
| `checklist.completed` | New Joiner | Email | "Congratulations! Onboarding complete" |
| `provisioning.success` | New Joiner | Email + In-app | "Your tool access is ready" |
| `provisioning.success` | IT Admin | In-app | "Tool access auto-provisioned successfully" |
| `provisioning.failed` | IT Admin | Email + In-app | "URGENT: Manual provisioning needed for [Name]" |
| `provisioning.failed` | HR Admin | Email | "Tool access failed for [Name]" |
| `task.overdue` | New Joiner | Email | "Reminder: Task [title] is overdue" |

#### API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/notifications/:employeeId` | All notifications for one employee; filter by `?role=X&channel=Y` |
| GET | `/notifications` | All notifications; filter by `?event=X&role=Y&delivered=true` |

#### RabbitMQ Consumer Setup

```
Exchange: onboarding  (topic)
Queue:    notification-service-queue  (durable)
Binding:  # (wildcard — receives every event published to the exchange)
prefetch: 1  (process one message at a time, ensures ordering)
```

---

## 6. Communication Patterns

### Why Two Communication Styles?

| Pattern | When to Use |
|---------|------------|
| **REST (Synchronous)** | The calling service needs the result before it can continue. The caller blocks until a response arrives. |
| **RabbitMQ (Asynchronous)** | The result does not need to come back to the caller. Work can happen independently, in parallel, or later. Services stay independent — if the consumer is down, the queue holds messages until it recovers. |

### Inter-Service Communication Table

| From | To | Style | Why |
|------|----|-------|-----|
| Profile Service | Checklist Service | **REST (sync)** | HR Admin needs confirmation that the checklist was generated before the create-employee request returns. If this fails, HR knows immediately and can retry. |
| Profile Service | Provisioning Service | **REST (sync)** | Provisioning must start immediately — the sooner IT gets the request, the sooner the new joiner has tool access on day one. HR needs to know if provisioning was kicked off. |
| Profile Service | Notification Service | **RabbitMQ (async)** | Email delivery is non-blocking. HR's create-employee call should not wait for SMTP to respond. If Notification Service is down, the message persists in the queue. |
| Checklist Service | Notification Service | **RabbitMQ (async)** | A task being completed does not need a response. The notification happens in the background while the user continues using the checklist. |
| Provisioning Service | Notification Service | **RabbitMQ (async)** | Whether provisioning succeeded or failed, the notification is a side-effect. The provisioning flow does not need Notification Service to respond. |

### Communication Flow Diagram

```
HR Admin
   │
   │  POST /api/employees
   ▼
API Gateway
   │
   ▼
Profile Service
   │
   ├─────── REST POST ───────────► Checklist Service
   │        (sync, awaited)        generate tasks
   │                                     │
   │                                 201 OK
   │◄────────────────────────────────────┘
   │
   ├─────── REST POST ───────────► Provisioning Service
   │        (sync, awaited)        provision tools
   │                                     │
   │                                     ├── calls Mock LDAP via circuit breaker
   │                                     │
   │                                 201 OK
   │◄────────────────────────────────────┘
   │
   ├─────── RabbitMQ ────────────► [onboarding exchange]
   │        employee.created              │
   │                                      ▼
   │                               Notification Service
   │                               (async, no response)
   │
   └── 201 Created ──────────────► HR Admin
       (returned immediately after
        checklist+provisioning done,
        notifications happen in background)
```

---

## 7. Architectural Components

### 7.1 API Gateway (NGINX)

| Aspect | Detail |
|--------|--------|
| Tool | NGINX 1.25-alpine |
| Role | Single entry point — all client traffic enters through port 80 |
| Routing | `/api/employees/*` → Profile Service `:3001` |
|  | `/api/checklist/*` → Checklist Service `:3002` |
|  | `/api/provision/*` → Provisioning Service `:3003` |
|  | `/api/notifications/*` → Notification Service `:3004` |
| What it hides from clients | Internal service ports, internal service names, internal network topology |
| Health | `GET /health` returns `{ "status": "UP", "service": "api-gateway" }` |

**Why NGINX over a code-based gateway:** NGINX is a battle-tested reverse proxy that handles load balancing, SSL termination, and routing with near-zero overhead. For this architecture, it eliminates the need for clients to know which port each service runs on.

### 7.2 Message Queue (RabbitMQ)

| Aspect | Detail |
|--------|--------|
| Tool | RabbitMQ 3.13 with Management Plugin |
| Exchange | `onboarding` (topic exchange) |
| Exchange Type | Topic — allows routing by pattern (e.g., bind to `provisioning.*` to receive only provisioning events) |
| Queue | `notification-service-queue` (durable — survives RabbitMQ restarts) |
| Message Persistence | All messages published with `persistent: true` — survive broker restarts |
| Consumer Pattern | `prefetch(1)` — Notification Service processes one message at a time, acknowledges after handler completes |

**Producer-Consumer Relationship:**

```
Producers:                       Consumer:
Profile Service   ─── employee.created ───►
Checklist Service ─── task.completed ─────►  notification-service-queue
Checklist Service ─── checklist.completed ►       │
Provisioning Svc  ─── provisioning.success ►      ▼
Provisioning Svc  ─── provisioning.failed ──► Notification Service
Checklist Service ─── task.overdue ────────►  (handles each event type)
```

### 7.3 Circuit Breaker (opossum)

Detailed in [Section 11](#11-circuit-breaker--deep-dive).

### 7.4 Service Registry (Kubernetes DNS)

| Aspect | Detail |
|--------|--------|
| Tool | Kubernetes internal DNS (CoreDNS) |
| How it works | Each Kubernetes Service object creates a DNS entry: `<service-name>.<namespace>.svc.cluster.local` |
| Example | `http://profile-service.onboarding.svc.cluster.local:3001` or simply `http://profile-service:3001` within the same namespace |
| Why this matters | Services find each other by name, not by IP address. Pod IPs change when pods restart; DNS names do not. No external service registry like Consul or Eureka is needed — Kubernetes handles this natively. |

**DNS Resolution Flow:**

```
Provisioning Service wants to call Mock LDAP:
  MOCK_LDAP_URL = "http://mock-ldap-service:3005"
                              │
                     Kubernetes DNS resolves
                     mock-ldap-service →
                     ClusterIP of the Service object →
                     routes to a healthy pod
```

---

## 8. End-to-End User Journey

### Full Scenario: Alice (Software Engineer) Joins the Team

```
Step 1 — HR Admin opens the UI/Postman and calls:
         POST /api/employees
         {
           "name": "Alice Smith",
           "email": "alice@company.com",
           "role": "Software Engineer",
           "department": "Engineering",
           "managerId": "<manager-uuid>",
           "startDate": "2026-12-10"
         }

Step 2 — API Gateway (NGINX :80) receives the request,
         routes to Profile Service :3001

Step 3 — Profile Service creates Alice's record in profile_db (PostgreSQL)
         Alice gets a UUID: a1b2-c3d4-...

Step 4 — Profile Service calls Checklist Service (REST sync):
         POST http://checklist-service:3002/checklist/generate
         { "employeeId": "a1b2...", "department": "Engineering", "startDate": "2026-12-10" }

         → Checklist Service generates 11 tasks:
            6 common tasks (GDPR, Security, ID card, Laptop, Buddy, Goals)
            5 Engineering tasks (GitHub, BTP, Jira, VPN, Codebase walkthrough)
         → Returns: { "tasksCreated": 11 }

Step 5 — Profile Service calls Provisioning Service (REST sync):
         POST http://provisioning-service:3003/provision/a1b2...
         { "department": "Engineering", "name": "Alice Smith", "email": "alice@..." }

         → Provisioning Service creates 5 provision records (PENDING)
         → Calls Mock LDAP via Circuit Breaker for each tool:
            POST /mock-ldap/github → { status: "PROVISIONED" }
            POST /mock-ldap/btp   → { status: "PROVISIONED" }
            POST /mock-ldap/jira  → { status: "PROVISIONED" }
            POST /mock-ldap/vpn   → { status: "PROVISIONED" }
            POST /mock-ldap/device → { status: "PROVISIONED" }
         → All 5 tools: PROVISIONED
         → Publishes provisioning.success to RabbitMQ

Step 6 — Profile Service publishes to RabbitMQ (async, no wait):
         Exchange: onboarding
         Routing key: employee.created
         Payload: { employeeId, name, email, department, managerId, startDate }

Step 7 — Profile Service returns 201 to HR Admin:
         Alice's profile object with status: PENDING

Step 8 — (In background, asynchronous) Notification Service consumes employee.created:
         → Sends "Welcome to SAP!" email to alice@company.com
         → Sends "New joiner needs tool access" email+in-app to IT Admin
         → Sends "New joiner Alice starts 10 Dec" email to Manager
         → Sends "Onboarding started for Alice" email+in-app to HR Admin

Step 9 — (In background) Notification Service consumes provisioning.success:
         → Sends "Your GitHub/BTP/Jira/VPN/Device access is ready" to Alice

Step 10 — Alice logs in, views her checklist:
          GET /api/checklist/a1b2...?owner=joiner
          → Sees: GDPR Training, Security Training, ID card, Codebase walkthrough

Step 11 — Alice marks "Complete GDPR Training" done:
          PATCH /api/checklist/a1b2.../tasks/<task-id>/complete
          → Task status: COMPLETED
          → Checklist Service publishes task.completed to RabbitMQ
          → Notification Service sends "GDPR Training completed" in-app to HR

Step 12 — Manager assigns buddy:
          PATCH /api/employees/a1b2.../buddy
          { "buddyId": "<buddy-uuid>" }

Step 13 — Manager sets 30-day goal:
          POST /api/employees/a1b2.../goals
          { "day": 30, "goal": "Complete first sprint independently", "dueDate": "2027-01-10" }

Step 14 — When Alice completes ALL tasks:
          Checklist Service publishes checklist.completed
          → Notification Service sends "Congratulations! Onboarding complete" to Alice
          → Sends "Onboarding complete for Alice" to HR + Manager
          → HR marks status: COMPLETED
            PATCH /api/employees/a1b2.../status { "status": "COMPLETED" }
```

---

## 9. RabbitMQ Event Catalog

### Exchange Configuration

```
Exchange Name:  onboarding
Exchange Type:  topic
Durable:        true
Auto-delete:    false
```

### Events

| Routing Key | Published By | Payload Fields | Consumed By | Action Taken |
|-------------|-------------|----------------|-------------|--------------|
| `employee.created` | Profile Service | employeeId, name, email, department, managerId, startDate | Notification Service | Welcome email to joiner; alert to IT + Manager + HR |
| `task.completed` | Checklist Service | employeeId, taskId, title, owner | Notification Service | HR notified of task progress |
| `checklist.completed` | Checklist Service | employeeId | Notification Service | Notify HR + Manager + joiner of onboarding completion |
| `provisioning.success` | Provisioning Service | employeeId, name, email, results[], manual | Notification Service | Notify joiner tools are ready; notify IT Admin |
| `provisioning.failed` | Provisioning Service | employeeId, name, email, results[] | Notification Service | Urgent alert to IT Admin + HR for manual provisioning |
| `task.overdue` | Checklist Service | employeeId, taskId, title, dueDate | Notification Service | Reminder email to task owner |

### Message Durability

```
All messages published with:
  persistent: true
  → Messages survive RabbitMQ restarts (written to disk)

Queue declared with:
  durable: true
  → Queue survives RabbitMQ restarts

Result: No event is lost even if RabbitMQ restarts or the
        Notification Service is temporarily down.
```

---

## 10. Data Models

### Profile Service — PostgreSQL Schema

```sql
CREATE TABLE employees (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             VARCHAR(255) NOT NULL,
  email            VARCHAR(255) UNIQUE NOT NULL,
  role             VARCHAR(255) NOT NULL,
  department       VARCHAR(50) CHECK (department IN ('Engineering','HR','Finance','Sales','Marketing')),
  manager_id       UUID,
  buddy_id         UUID,
  start_date       DATE NOT NULL,
  status           VARCHAR(20) DEFAULT 'PENDING'
                   CHECK (status IN ('PENDING','ACTIVE','COMPLETED','OFFBOARDED')),
  phone            VARCHAR(50),
  emergency_contact VARCHAR(255),
  goals            JSONB DEFAULT '[]',
  created_at       TIMESTAMP DEFAULT NOW(),
  updated_at       TIMESTAMP DEFAULT NOW()
);
```

### Provisioning Service — PostgreSQL Schema

```sql
CREATE TABLE provisions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id      UUID NOT NULL,
  tool             VARCHAR(100) NOT NULL,
  status           VARCHAR(30) DEFAULT 'PENDING'
                   CHECK (status IN ('PENDING','PROVISIONED','FAILED',
                                     'QUEUED_FOR_MANUAL','REVOKED')),
  retry_count      INTEGER DEFAULT 0,
  provisioned_at   TIMESTAMP,
  error_message    TEXT,
  manual_note      TEXT,
  created_at       TIMESTAMP DEFAULT NOW(),
  updated_at       TIMESTAMP DEFAULT NOW()
);
CREATE INDEX idx_provisions_employee ON provisions(employee_id);
```

### Checklist Service — MongoDB Collection

```json
{
  "_id": "ObjectId",
  "employeeId": "UUID string",
  "title": "Complete GDPR Training",
  "description": "Complete the mandatory GDPR compliance module",
  "owner": "joiner",
  "category": "Compliance",
  "status": "PENDING",
  "dueDate": "2026-12-13T00:00:00Z",
  "completedAt": null,
  "createdAt": "2026-12-10T09:00:00Z",
  "updatedAt": "2026-12-10T09:00:00Z"
}
```

### Notification Service — MongoDB Collection

```json
{
  "_id": "ObjectId",
  "employeeId": "UUID string",
  "recipient": "alice@company.com",
  "role": "joiner",
  "event": "employee.created",
  "channel": "email",
  "subject": "Welcome to SAP! Your onboarding has started",
  "message": "Hi Alice Smith, welcome aboard! Your onboarding checklist is ready.",
  "delivered": true,
  "deliveredAt": "2026-12-10T09:00:05Z",
  "createdAt": "2026-12-10T09:00:04Z",
  "updatedAt": "2026-12-10T09:00:05Z"
}
```

---

## 11. Circuit Breaker — Deep Dive

### What It Protects

The Provisioning Service calls an external Mock LDAP/AD service to provision corporate accounts. If LDAP is down (maintenance, outage), without a circuit breaker every provisioning request would wait for the full timeout before failing — eventually exhausting the connection pool and making the Provisioning Service itself unresponsive.

### Library: opossum (Node.js)

```javascript
const CircuitBreaker = require('opossum');

const breaker = new CircuitBreaker(callLdap, {
  timeout:                  3000,  // 3s — if LDAP takes >3s, treat as failure
  errorThresholdPercentage: 50,    // Open after 50% of requests fail
  volumeThreshold:          3,     // Need at least 3 requests before breaker can open
  resetTimeout:             15000, // Stay open 15s, then try one test request
  name:                    'ldap-circuit-breaker',
});

breaker.fallback(() => ({
  status:  'QUEUED_FOR_MANUAL_PROVISIONING',
  message: 'LDAP/AD service unreachable — queued for manual provisioning by IT Admin',
}));
```

### State Machine

```
                    ┌──────────────────────────────────────────┐
                    │                                          │
                    │      Failure rate < 50%                  │
                    │      (normal operation)                  │
                    │                                          │
                 ┌──▼──┐                                       │
   Request ────► │     │ ──── success ────────────────────────►│
                 │CLOSED│                                       │
   Response ◄───│     │ ◄── LDAP responds OK                  │
                 └──┬──┘                                       │
                    │                                          │
                    │ 3+ failures, >50% error rate             │
                    │                                          │
                    ▼                                          │
                 ┌──────┐                                      │
   Request ────► │      │ ──── FALLBACK immediately ──────────►│
                 │ OPEN │      { QUEUED_FOR_MANUAL }           │
   Response ◄───│      │      (no call to LDAP made)          │
                 └──┬───┘                                      │
                    │                                          │
                    │ After 15 seconds (resetTimeout)          │
                    │                                          │
                    ▼                                          │
              ┌───────────┐                                    │
              │           │ ─── one test request to LDAP ───► │
              │ HALF-OPEN │                                    │
              │           │                                    │
              └─────┬─────┘                                    │
                    │                                          │
         ┌──────────┴──────────┐                               │
         │                     │                               │
     SUCCESS                FAILURE                            │
         │                     │                               │
         ▼                     ▼                               │
      CLOSED               RE-OPENS                            │
  (back to normal)         (wait 15s more)                     │
         │                                                     │
         └─────────────────────────────────────────────────────┘
```

### Demo Scenario

| Step | Command | What You Observe |
|------|---------|-----------------|
| 1 — Healthy | `POST /mock-ldap/admin/set-state {"newState":"healthy"}` | LDAP responds in <1s, tools PROVISIONED, breaker CLOSED |
| 2 — Set to down | `POST /mock-ldap/admin/set-state {"newState":"down"}` | LDAP stops responding |
| 3 — Send 3 requests | Create 3 employees | First 3 fail (timeout after 3s each) |
| 4 — Breaker OPENS | 4th+ request | No timeout — fallback fires immediately, response is `QUEUED_FOR_MANUAL_PROVISIONING`. IT Admin gets urgent notification. |
| 5 — Check state | `GET /provision/circuit-breaker/status` | State: OPEN, stats show failure count |
| 6 — Restore LDAP | `POST /mock-ldap/admin/set-state {"newState":"healthy"}` | After 15s, breaker goes HALF-OPEN |
| 7 — Recovery | Next request | Test request succeeds → breaker CLOSES → back to normal |

---

## 12. Docker — Containerisation

### Base Image Choice

| Service | Base Image | Justification |
|---------|-----------|---------------|
| Profile Service | `node:20-alpine` | No native deps (pg uses pre-compiled binaries). Alpine saves ~700MB vs full Debian. Node 20 is LTS and receives security patches until April 2026. |
| Checklist Service | `node:20-alpine` | Mongoose has no native build deps. Alpine ideal for I/O-bound Express services. |
| Provisioning Service | `node:20-alpine` | opossum and pg are pure JS/pre-built. Alpine avoids bundling glibc and build tools unnecessarily. |
| Notification Service | `node:20-alpine` | amqplib is pure JS. This is an I/O-bound consumer — Alpine keeps image <180MB. |
| Mock LDAP Service | `node:20-alpine` | Tiny service with no deps. Alpine keeps it under 100MB — ideal for a demo helper. |
| API Gateway | `nginx:1.25-alpine` | NGINX needs no Node runtime. Alpine nginx is ~25MB. Same feature set as full nginx with 90% smaller image. |

**Why not `node:20-slim` (Debian)?**
Debian-based images include glibc, apt-get, and many utilities useful during development. For a production container that only runs `node src/index.js`, these add ~300MB of unnecessary weight and a larger attack surface. Alpine with musl libc is sufficient for all Node.js operations in this application.

### Dockerfile Structure (all services follow the same pattern)

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --production    # only production deps
COPY src/ ./src/
EXPOSE <port>
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://localhost:<port>/health || exit 1
CMD ["node", "src/index.js"]
```

**Key decisions:**
- `--production` flag: excludes devDependencies from the image (no nodemon, test frameworks)
- `COPY package*.json` before `COPY src/`: Docker layer caching — `npm install` only re-runs when package.json changes, not when source code changes
- `HEALTHCHECK`: Docker can detect unhealthy containers and docker-compose waits for health before starting dependents

### Docker Compose

The `docker compose up --build` command starts the entire application:

```yaml
# Start order enforced by health checks:
postgres    → (healthy)
                ├─► profile-service    → (healthy)
                └─► provisioning-service → (healthy)
mongo       → (healthy)
                ├─► checklist-service   → (healthy)
                └─► notification-service → (healthy)
rabbitmq    → (healthy)
                ├─► profile-service (also waits for this)
                ├─► checklist-service
                ├─► provisioning-service
                └─► notification-service
mock-ldap-service → (healthy)
                └─► provisioning-service (also waits for this)
                        └──► api-gateway (waits for all 4 services)
```

**Docker Compose features used:**

| Feature | Implementation |
|---------|---------------|
| Health-based start order | `condition: service_healthy` on `depends_on` |
| Shared network | Named network `onboarding-net` — services communicate by container name |
| Named volumes | `postgres-data`, `mongo-data`, `rabbitmq-data` — data persists across restarts |
| Environment isolation | `.env.example` → copy to `.env` — no hardcoded credentials |
| Registry references | Images tagged as `username/service:1.0.0` — same tags used in K8s manifests |

---

## 13. Kubernetes Deployment

### Namespace

All resources deployed under namespace `onboarding` — provides isolation from other workloads on the cluster.

### Manifests Summary

| File | Contents |
|------|---------|
| `namespace.yaml` | Creates the `onboarding` namespace |
| `configmap.yaml` | Non-sensitive config: service URLs, DB host, LDAP URL |
| `secrets.yaml` | Base64-encoded: DB credentials, RabbitMQ credentials |
| `postgres.yaml` | Deployment + Service + PVC + init ConfigMap |
| `mongo.yaml` | Deployment + Service + PVC |
| `rabbitmq.yaml` | Deployment + Service + PVC |
| `profile-service.yaml` | Deployment (2 replicas) + Service |
| `checklist-service.yaml` | Deployment (2 replicas) + Service |
| `provisioning-service.yaml` | Deployment (2 replicas) + Service |
| `notification-service.yaml` | Deployment (2 replicas) + Service |
| `mock-ldap-service.yaml` | Deployment (1 replica) + Service |
| `api-gateway.yaml` | Deployment + NodePort Service (port 30080) |

### Deployment Properties (all 4 application services)

| Property | Value | Why |
|----------|-------|-----|
| `replicas: 2` | 2 pods per service | Enables self-healing demo (kill one, the other keeps serving); also provides basic HA |
| `livenessProbe` | HTTP GET `/health` after 20s, every 10s | Kubelet restarts pods that stop responding to health checks |
| `readinessProbe` | HTTP GET `/health` after 10s, every 5s | Pod is only sent traffic once it passes readiness (avoids sending traffic to pods still connecting to DB) |
| `resources.requests` | `cpu: 50m, memory: 64Mi` | Scheduler uses this to pick a node with enough capacity |
| `resources.limits` | `cpu: 200m, memory: 256Mi` | Prevents one misbehaving pod from starving the entire node |

### Secret Usage

Credentials are stored as Kubernetes Secrets and injected as environment variables — never hardcoded in manifests:

```yaml
env:
  - name: DB_PASSWORD
    valueFrom:
      secretKeyRef:
        name: onboarding-secrets
        key: POSTGRES_PASSWORD
```

### Persistent Storage

| Service | PVC | Storage | Why Persistent |
|---------|-----|---------|----------------|
| PostgreSQL | `postgres-pvc` | 1Gi | Employee records must survive pod restarts |
| MongoDB | `mongo-pvc` | 1Gi | Tasks and notifications must survive pod restarts |
| RabbitMQ | `rabbitmq-pvc` | 500Mi | Undelivered messages must survive broker restarts |

### Deploy Commands

```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/secrets.yaml
kubectl apply -f k8s/configmap.yaml
kubectl apply -f k8s/postgres.yaml
kubectl apply -f k8s/mongo.yaml
kubectl apply -f k8s/rabbitmq.yaml
kubectl apply -f k8s/mock-ldap-service.yaml
kubectl apply -f k8s/profile-service.yaml
kubectl apply -f k8s/checklist-service.yaml
kubectl apply -f k8s/provisioning-service.yaml
kubectl apply -f k8s/notification-service.yaml
kubectl apply -f k8s/api-gateway.yaml
```

---

## 14. Failure Demonstrations

### (a) Circuit Breaker Demo

**Goal:** Show the system handling a downstream dependency failure gracefully.

**Setup:** All services running, Mock LDAP initially healthy.

```bash
# Step 1: Confirm system is healthy
curl http://localhost/health
# → { "status": "UP", "service": "api-gateway" }

curl http://localhost:3003/provision/circuit-breaker/status
# → { "state": "CLOSED", "stats": { "failures": 0 } }

# Step 2: Create an employee to show happy path
curl -X POST http://localhost/api/employees \
  -H "Content-Type: application/json" \
  -d '{"name":"Test User","email":"test@co.com","role":"Dev","department":"Engineering","startDate":"2026-12-15"}'
# → 201 Created, all tools show PROVISIONED

# Step 3: Trip the LDAP to 'down'
curl -X POST http://localhost:3005/mock-ldap/admin/set-state \
  -H "Content-Type: application/json" \
  -d '{"newState":"down"}'
# → { "previous": "healthy", "current": "down" }

# Step 4: Send 3 requests (breaker needs 3 failures to open)
for i in 1 2 3; do
  curl -X POST http://localhost/api/employees \
    -H "Content-Type: application/json" \
    -d "{\"name\":\"Fail User $i\",\"email\":\"fail$i@co.com\",\"role\":\"Dev\",\"department\":\"Engineering\",\"startDate\":\"2026-12-15\"}"
  echo
done
# → Each waits 3s (timeout), then returns QUEUED_FOR_MANUAL_PROVISIONING

# Step 5: 4th request — breaker is now OPEN, fallback fires immediately (no timeout)
curl -X POST http://localhost/api/employees ...
# → Returns instantly with QUEUED_FOR_MANUAL_PROVISIONING
# Notice: response time drops from ~3s to <100ms — circuit is protecting the system

# Step 6: Check breaker state
curl http://localhost:3003/provision/circuit-breaker/status
# → { "state": "OPEN", "stats": { "failures": 3, ... } }

# Step 7: Restore LDAP
curl -X POST http://localhost:3005/mock-ldap/admin/set-state \
  -H "Content-Type: application/json" \
  -d '{"newState":"healthy"}'

# After 15s (resetTimeout), next request will test LDAP (HALF-OPEN state)
# On success → breaker CLOSES, back to normal
```

**What to screenshot:**
1. Tools PROVISIONED (healthy state)
2. `QUEUED_FOR_MANUAL_PROVISIONING` responses (open state)
3. Circuit breaker status showing OPEN with failure count
4. Recovery to CLOSED after LDAP restored

---

### (b) Kubernetes Self-Healing Demo

**Goal:** Show Kubernetes automatically replacing a deleted pod.

**How it works:** A `Deployment` object declares `replicas: 2`. Kubernetes maintains a `ReplicaSet` that continuously reconciles the actual number of running pods against the desired count. If a pod is deleted, the ReplicaSet controller detects the discrepancy and immediately schedules a new pod on an available node. The liveness probe (`httpGet /health`) also causes Kubernetes to restart pods that become unresponsive.

```bash
# Step 1: Watch all pods in real time (run this in a dedicated terminal)
kubectl get pods -n onboarding -w

# Step 2: Note the pod names, then delete one provisioning-service pod
# In a second terminal:
kubectl delete pod -n onboarding -l app=provisioning-service --wait=false

# Step 3: Observe in the first terminal:
# NAME                                      READY   STATUS        RESTARTS
# provisioning-service-7d4c9b8f-xk2m9       1/1     Running       0
# provisioning-service-7d4c9b8f-p3n7q       1/1     Terminating   0   ← deleted
# provisioning-service-7d4c9b8f-wq9r1       0/1     Pending       0   ← new pod
# provisioning-service-7d4c9b8f-wq9r1       0/1     ContainerCreating 0
# provisioning-service-7d4c9b8f-wq9r1       1/1     Running       0   ← healthy again

# Step 4: Verify the remaining pod handled requests during replacement
curl http://localhost:30080/health
# → { "status": "UP" }   ← gateway routed to the surviving pod

# Step 5: Inspect the ReplicaSet
kubectl describe replicaset -n onboarding -l app=provisioning-service
# Shows: Desired 2 / Current 2 / Ready 2
```

**What to screenshot:**
1. `kubectl get pods -w` showing pod Terminating and new pod Pending → Running
2. Health check still passing during replacement
3. `kubectl describe replicaset` showing Desired=Current=Ready=2

---

## 15. Architecture Decisions

### Decision 1 — PostgreSQL for Profile and Provisioning Services; MongoDB for Checklist and Notification

**Context:** We needed data stores for four services.

**Decision:** Use PostgreSQL where data is relational and structured (employees, provisions), MongoDB where data is document-shaped and append-heavy (tasks, notifications).

**Rationale:**
- Employee data has clear relational structure (manager → employee → buddy relationships). PostgreSQL's foreign keys and ACID transactions suit this.
- Tasks are flexible documents — different departments have different task structures. MongoDB's schema-less design avoids schema migrations when adding a new department.
- Notifications are append-only audit logs. MongoDB's high write throughput handles the fan-out pattern (one event → multiple notifications).

**Trade-off:** Running two database engines adds operational complexity. For a small team, using just one database (e.g., PostgreSQL with a JSONB column for tasks) would simplify ops. We chose heterogeneous stores to demonstrate microservices' "polyglot persistence" principle.

---

### Decision 2 — REST for Checklist/Provisioning Trigger; RabbitMQ for Notifications

**Context:** Profile Service needs to coordinate three downstream actions: generate checklist, provision tools, send notifications.

**Decision:** Use REST for checklist and provisioning (synchronous); use RabbitMQ for notifications (asynchronous).

**Rationale:**
- Checklist and provisioning results affect the response HR sees — if checklist generation fails, HR needs to know immediately so they can retry, not discover it hours later via a notification.
- Notifications are fire-and-forget — HR does not need to wait for the email to be sent before the create-employee call returns. Decoupling via RabbitMQ also means Notification Service outages do not impact employee creation.

**Trade-off:** REST creates runtime coupling between Profile and Checklist/Provisioning services. If Checklist Service is slow, Profile Service's response time degrades. We mitigate this with axios timeouts (5s) and a try/catch that logs a warning but still creates the employee.

---

### Decision 3 — opossum Circuit Breaker with QUEUED_FOR_MANUAL Fallback

**Context:** The Provisioning Service depends on an external LDAP/AD API that can be slow or unavailable.

**Decision:** Wrap every LDAP call in an opossum circuit breaker with a manual queue fallback.

**Rationale:**
- Without a circuit breaker, 100 concurrent provisioning requests against a downed LDAP would each wait 3 seconds before failing, holding 100 database connections and 100 Node.js event loop slots.
- With a circuit breaker, after 3 failures the breaker opens and all subsequent requests return immediately with `QUEUED_FOR_MANUAL_PROVISIONING`. IT Admin gets an urgent alert and can provision manually.
- The `resetTimeout` of 15s gives LDAP time to recover before the breaker half-opens.

**Trade-off:** Manual provisioning fallback creates IT Admin toil. A more sophisticated fallback could retry from a persistent queue automatically. We keep it simple for the assignment: manual queue + notification is a valid real-world pattern for compliance-critical operations.

---

### Decision 4 — NGINX as API Gateway over Code-Based Gateway

**Context:** Clients should not need to know the internal port of each service.

**Decision:** Use NGINX as a reverse proxy (API Gateway) rather than writing a custom Express gateway.

**Rationale:**
- NGINX is battle-tested, handles thousands of concurrent connections with minimal CPU, and requires no additional Node.js process.
- Configuration is declarative (nginx.conf) and easily auditable.
- For this application's routing needs (path-based routing to 4 services), NGINX is sufficient without introducing a framework like Express Gateway or Kong.

**Trade-off:** A code-based gateway would allow adding JWT validation, rate limiting, or request transformation in JavaScript. If authentication is added, NGINX would need Lua modules or the gateway would need to be replaced. We accept this trade-off given the assignment's scope.

---

## 16. Before vs. After Docker

| Aspect | Without Docker | With Docker |
|--------|---------------|-------------|
| **Setup** | Install Node.js v20, PostgreSQL 16, MongoDB 7, RabbitMQ 3.13, NGINX on each developer's machine. Manage path conflicts with existing versions. | `docker compose up --build` — all runtimes, databases, and broker start in isolated containers. |
| **Environment consistency** | "Works on my machine" — developer A uses Node 18, developer B uses Node 20, staging uses Node 20. Subtle differences cause intermittent bugs. | Same `node:20-alpine` image runs on every developer's machine, CI, and Kubernetes. Exact same environment everywhere. |
| **Dependencies** | Service A and Service B may need different versions of the same library. Installing both on one machine causes conflicts. | Each service has its own container with its own `node_modules`. Zero dependency conflicts. |
| **Start order** | Manually start PostgreSQL, then MongoDB, then RabbitMQ, then each service in the correct order. Miss one step = service crash. | Docker Compose `depends_on` with `condition: service_healthy` enforces correct startup order automatically. |
| **Port management** | Configure PostgreSQL, MongoDB, RabbitMQ, and 4 services to use non-conflicting ports. Update config files manually per machine. | Ports are defined once in docker-compose.yml. Services communicate by container name internally. |
| **Teardown** | Stop 8 processes. Data may be left in DB. Reinstalling is manual. | `docker compose down` — stops all containers. `docker compose down -v` removes all data volumes for a clean slate. |
| **Steps and time** | ~45 minutes: install runtimes, install DB binaries, configure pg_hba.conf, create databases, configure RabbitMQ vhosts, install Node packages for each service, start each process. | `cp .env.example .env && docker compose up --build` → ~3 minutes (first build), ~30 seconds (subsequent starts). |
| **Registry** | No standard way to share the running environment with teammates or deploy to production. | Images pushed to Docker Hub: `meghana/profile-service:1.0.0`. Same image pulled in Kubernetes manifests. No drift between dev and prod. |

---

## 17. Quick Reference — All API Endpoints

All requests go through the API Gateway on port 80 (Docker) or NodePort 30080 (Kubernetes). Prefix every URL with `http://localhost`.

### Profile Service — `/api/employees`

| # | Method | Path | Payload / Query | Response |
|---|--------|------|----------------|---------|
| 1 | POST | `/api/employees` | `{name, email, role, department, managerId, startDate}` | 201 Employee |
| 2 | GET | `/api/employees` | `?department=Engineering` `?status=PENDING` `?manager=<uuid>` | 200 Employee[] |
| 3 | GET | `/api/employees/:id` | — | 200 Employee |
| 4 | PUT | `/api/employees/:id` | `{name, role, department, startDate, ...}` | 200 Employee |
| 5 | PATCH | `/api/employees/:id/status` | `{status: "ACTIVE"}` | 200 Employee |
| 6 | PATCH | `/api/employees/:id/personal` | `{phone, emergencyContact}` | 200 Employee |
| 7 | PATCH | `/api/employees/:id/buddy` | `{buddyId: "<uuid>"}` | 200 Employee |
| 8 | POST | `/api/employees/:id/goals` | `{day: 30, goal: "...", dueDate: "..."}` | 200 Employee |
| 9 | DELETE | `/api/employees/:id` | — | 200 `{message, id}` |

### Checklist Service — `/api/checklist`

| # | Method | Path | Payload / Query | Response |
|---|--------|------|----------------|---------|
| 1 | POST | `/api/checklist/generate` | `{employeeId, department, startDate}` | 201 `{tasksCreated}` |
| 2 | GET | `/api/checklist/overdue` | — | 200 Task[] |
| 3 | GET | `/api/checklist/template` | `?department=Engineering` | 200 Task[] |
| 4 | GET | `/api/checklist/tasks` | `?owner=IT` `?status=PENDING` | 200 Task[] |
| 5 | GET | `/api/checklist/progress` | — | 200 `[{employeeId, total, completed, percent}]` |
| 6 | GET | `/api/checklist/:employeeId` | `?owner=joiner` `?status=PENDING` | 200 Task[] |
| 7 | POST | `/api/checklist/:employeeId/tasks` | `{title, owner, dueDate, category}` | 201 Task |
| 8 | PATCH | `/api/checklist/:employeeId/tasks/:id/complete` | — | 200 Task |
| 9 | DELETE | `/api/checklist/:employeeId/tasks/:id` | — | 200 `{message, id}` |

### Provisioning Service — `/api/provision`

| # | Method | Path | Payload / Query | Response |
|---|--------|------|----------------|---------|
| 1 | POST | `/api/provision/:employeeId` | `{department, name, email}` | 201 `{tools: [...]}` |
| 2 | POST | `/api/provision/:employeeId/tool` | `{tool, name, email}` | 201 provision result |
| 3 | GET | `/api/provision/:employeeId` | — | 200 `{provisions[], circuitBreaker}` |
| 4 | GET | `/api/provision` | `?status=PENDING` | 200 `{provisions[], circuitBreaker}` |
| 5 | POST | `/api/provision/:employeeId/retry` | `{name, email}` | 200 results[] |
| 6 | PATCH | `/api/provision/:employeeId/manual-complete` | `{tool, note}` | 200 Provision |
| 7 | DELETE | `/api/provision/:employeeId` | — | 200 `{message}` |
| 8 | DELETE | `/api/provision/:employeeId/tool` | `{tool}` | 200 `{message}` |
| 9 | GET | `/api/provision/circuit-breaker/status` | — | 200 `{state, stats}` |

### Notification Service — `/api/notifications`

| # | Method | Path | Payload / Query | Response |
|---|--------|------|----------------|---------|
| 1 | GET | `/api/notifications/:employeeId` | `?role=joiner` `?channel=email` | 200 Notification[] |
| 2 | GET | `/api/notifications` | `?event=employee.created` `?delivered=true` | 200 Notification[] |

### Mock LDAP Admin (direct, not through gateway)

| # | Method | Path | Payload | Response |
|---|--------|------|---------|---------|
| 1 | POST | `http://localhost:3005/mock-ldap/admin/set-state` | `{newState: "healthy"\|"slow"\|"down"}` | `{previous, current}` |
| 2 | GET | `http://localhost:3005/mock-ldap/admin/state` | — | `{state}` |

### Health Endpoints (all services)

| Service | URL |
|---------|-----|
| API Gateway | `http://localhost/health` |
| Profile Service | `http://localhost:3001/health` |
| Checklist Service | `http://localhost:3002/health` |
| Provisioning Service | `http://localhost:3003/health` |
| Notification Service | `http://localhost:3004/health` |
| Mock LDAP | `http://localhost:3005/health` |

---

*End of Master Reference Document*

**Repository:** `/Users/I578374/Desktop/scalable`
**Run:** `cp .env.example .env && docker compose up --build`
**K8s:** `kubectl apply -f k8s/` (apply in order: namespace → secrets → configmap → infra → services)
