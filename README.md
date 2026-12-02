# Employee Onboarding Automation — Microservices

BITS Pilani WILP | Scalable Services | Assignment 2

## Architecture

**Core Principle: Loose Coupling via Asynchronous Event-Driven Communication**
Services communicate through RabbitMQ events for non-blocking work (notifications) and REST for
operations that require an immediate response (checklist generation, provisioning trigger).

```
HR Admin → POST /api/employees (API Gateway :80)
              │
              ├── REST sync → Checklist Service   (generate task list immediately)
              ├── REST sync → Provisioning Service (trigger tool access immediately)
              └── RabbitMQ  → Notification Service (email/in-app — happens in background)

Checklist/Provisioning → RabbitMQ → Notification Service
                                       (task.completed, checklist.completed,
                                        provisioning.success, provisioning.failed)
```

## Services

| Service | Port | Stack | Data Store | Purpose |
|---------|------|-------|-----------|---------|
| Profile Service | 3001 | Node/Express | PostgreSQL (`profile_db`) | Employee lifecycle |
| Checklist Service | 3002 | Node/Express | MongoDB (`checklist_db`) | Task management |
| Provisioning Service | 3003 | Node/Express | PostgreSQL (`provision_db`) | Tool access + Circuit Breaker |
| Notification Service | 3004 | Node/Express | MongoDB (`notification_db`) | RabbitMQ consumer → email/in-app |
| Mock LDAP Service | 3005 | Node/Express | — | Simulates AD/LDAP for demo |
| API Gateway | 80 | NGINX | — | Single entry point |

## Quick Start (Docker)

```bash
# 1. Clone and configure
cp .env.example .env
# Edit .env — set DOCKER_HUB_USERNAME and passwords

# 2. One-command start
docker compose up --build

# 3. Test the full flow
curl -X POST http://localhost/api/employees \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Alice Smith",
    "email": "alice@company.com",
    "role": "Software Engineer",
    "department": "Engineering",
    "startDate": "2026-12-05"
  }'
```

RabbitMQ Management UI: http://localhost:15672 (admin/admin123)

## Push Images to Docker Hub

```bash
# Login
docker login

# Build and push all images
SERVICES="profile-service checklist-service provisioning-service notification-service mock-ldap-service"
for svc in $SERVICES; do
  docker build -t meghana/$svc:1.0.0 ./$svc/
  docker push meghana/$svc:1.0.0
done

docker build -t meghana/api-gateway:1.0.0 ./api-gateway/
docker push meghana/api-gateway:1.0.0
```

## Kubernetes Deployment

```bash
# Prerequisites: minikube or any K8s cluster

# Deploy everything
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

# Watch all pods come up
kubectl get pods -n onboarding -w

# Access via NodePort
minikube service api-gateway -n onboarding
```

## Failure Demonstrations

### (a) Circuit Breaker Demo

```bash
# 1. Show system healthy
curl http://localhost/api/provision/circuit-breaker/status

# 2. Trip LDAP to 'down' state
curl -X POST http://localhost:3005/mock-ldap/admin/set-state \
  -H "Content-Type: application/json" \
  -d '{"newState": "down"}'

# 3. Send 3+ provisioning requests (breaker opens after 3 failures)
for i in 1 2 3 4; do
  curl -X POST http://localhost/api/employees \
    -H "Content-Type: application/json" \
    -d "{\"name\":\"User $i\",\"email\":\"user$i@co.com\",\"role\":\"Dev\",\"department\":\"Engineering\",\"startDate\":\"2026-12-10\"}"
  echo
done

# 4. Check breaker is OPEN and fallback returned QUEUED_FOR_MANUAL_PROVISIONING
curl http://localhost:3003/provision/circuit-breaker/status

# 5. Restore LDAP and watch breaker recover (HALF-OPEN → CLOSED after 15s)
curl -X POST http://localhost:3005/mock-ldap/admin/set-state \
  -H "Content-Type: application/json" \
  -d '{"newState": "healthy"}'
```

**Configuration:** timeout=3s, errorThreshold=50%, volumeThreshold=3, resetTimeout=15s

### (b) Kubernetes Self-Healing Demo

```bash
# 1. Watch pods in real time
kubectl get pods -n onboarding -w

# 2. In a second terminal — delete one provisioning-service pod
kubectl delete pod -n onboarding -l app=provisioning-service --wait=false

# 3. Watch the ReplicaSet immediately schedule a replacement
# The Deployment's desired replicas=2 triggers the ReplicaSet controller
# to create a new pod. Existing pod keeps serving traffic during replacement.
kubectl describe replicaset -n onboarding -l app=provisioning-service
```

## API Reference

### Profile Service (`/api/employees`)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/employees` | Create new joiner (triggers checklist + provisioning) |
| GET | `/api/employees` | List all employees (filter: `?department=X&status=Y`) |
| GET | `/api/employees/:id` | Get single employee |
| PUT | `/api/employees/:id` | Update full profile |
| PATCH | `/api/employees/:id/status` | Change status (PENDING/ACTIVE/COMPLETED/OFFBOARDED) |
| PATCH | `/api/employees/:id/personal` | Update phone/emergency contact |
| PATCH | `/api/employees/:id/buddy` | Assign buddy |
| POST | `/api/employees/:id/goals` | Add 30/60/90 day goal |
| DELETE | `/api/employees/:id` | Offboard employee |

### Checklist Service (`/api/checklist`)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/checklist/generate` | Auto-generate tasks (called by Profile Service) |
| GET | `/api/checklist/:employeeId` | Get tasks (filter: `?status=PENDING&owner=IT`) |
| POST | `/api/checklist/:employeeId/tasks` | Add custom task |
| PATCH | `/api/checklist/:employeeId/tasks/:id/complete` | Mark task done |
| DELETE | `/api/checklist/:employeeId/tasks/:id` | Remove task |
| GET | `/api/checklist/progress` | % completion per joiner |

### Provisioning Service (`/api/provision`)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/provision/:employeeId` | Provision all tools |
| GET | `/api/provision/:employeeId` | View provisioning status |
| POST | `/api/provision/:employeeId/retry` | Retry failed provisions |
| PATCH | `/api/provision/:employeeId/manual-complete` | IT Admin marks manual done |
| DELETE | `/api/provision/:employeeId` | Revoke all access |
| GET | `/api/provision/circuit-breaker/status` | View breaker state/stats |

### Notification Service (`/api/notifications`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/notifications/:employeeId` | Notifications for employee |
| GET | `/api/notifications` | All notifications (admin) |

## RabbitMQ Events

| Routing Key | Publisher | Consumers |
|-------------|-----------|-----------|
| `employee.created` | Profile Service | Notification Service |
| `task.completed` | Checklist Service | Notification Service |
| `checklist.completed` | Checklist Service | Notification Service |
| `provisioning.success` | Provisioning Service | Notification Service |
| `provisioning.failed` | Provisioning Service | Notification Service |
| `task.overdue` | Checklist Service | Notification Service |
