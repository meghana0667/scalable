require('dotenv').config();
const express = require('express');

const app  = express();
const PORT = process.env.PORT || 3005;
app.use(express.json());

// In-memory state — toggle via admin endpoint for demo without restart
// States: 'healthy' | 'slow' | 'down'
let state = process.env.MOCK_LDAP_INITIAL_STATE || 'healthy';

const tools = ['github', 'btp', 'jira', 'vpn', 'device', 'sap-erp', 'crm'];

// Admin endpoint — switch state for circuit breaker demo
app.post('/mock-ldap/admin/set-state', (req, res) => {
  const { newState } = req.body;
  if (!['healthy', 'slow', 'down'].includes(newState)) {
    return res.status(400).json({ error: 'newState must be healthy | slow | down' });
  }
  const prev = state;
  state = newState;
  console.log(`[MockLDAP] State changed: ${prev} → ${state}`);
  res.json({ previous: prev, current: state });
});

app.get('/mock-ldap/admin/state', (req, res) => {
  res.json({ state });
});

// Generic tool provisioning handler
const handleProvision = (tool) => async (req, res) => {
  const { employeeId, name, email } = req.body;
  console.log(`[MockLDAP] Provision ${tool} for ${name || employeeId} | state=${state}`);

  if (state === 'down') {
    // Simulate full outage — no response (connection refused simulated by hanging, then closed)
    return; // Let the circuit breaker's timeout or connection error fire
  }

  if (state === 'slow') {
    await new Promise(r => setTimeout(r, 4000)); // 4s > 3s timeout → triggers failure
  }

  res.json({
    tool,
    employeeId,
    status:      'PROVISIONED',
    account:     `${(name || 'user').toLowerCase().replace(/\s+/, '.')}@corporate.ldap`,
    provisionedAt: new Date(),
  });
};

// Register one route per tool
tools.forEach(tool => {
  app.post(`/mock-ldap/${tool}`, handleProvision(tool));
});

app.get('/health', (req, res) => {
  res.json({ status: 'UP', service: 'mock-ldap-service', state, uptime: process.uptime() });
});

app.listen(PORT, () => {
  console.log(`Mock LDAP Service running on port ${PORT} [initial state: ${state}]`);
  console.log('  POST /mock-ldap/admin/set-state  { "newState": "healthy"|"slow"|"down" }');
});
