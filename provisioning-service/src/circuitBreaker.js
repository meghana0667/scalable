const CircuitBreaker = require('opossum');
const axios = require('axios');

const LDAP_URL = process.env.MOCK_LDAP_URL || 'http://localhost:3005';

// The function that calls the external Mock LDAP/AD service
const callLdap = async (tool, payload) => {
  const response = await axios.post(`${LDAP_URL}/mock-ldap/${tool}`, payload, { timeout: 3000 });
  return response.data;
};

// Circuit Breaker configuration
//   timeout:                  3s  — if LDAP takes >3s, treat as failure
//   errorThresholdPercentage: 50% — open after 50% of requests fail
//   volumeThreshold:          3   — need at least 3 requests before breaker can open
//   resetTimeout:             15s — stay open for 15s, then try one test request (HALF-OPEN)
const breaker = new CircuitBreaker(callLdap, {
  timeout:                  3000,
  errorThresholdPercentage: 50,
  volumeThreshold:          3,
  resetTimeout:             15000,
  name:                     'ldap-circuit-breaker',
});

breaker.fallback(() => ({
  status:  'QUEUED_FOR_MANUAL_PROVISIONING',
  message: 'LDAP/AD service unreachable — queued for manual provisioning by IT Admin',
}));

breaker.on('open',     () => console.warn('[CircuitBreaker] OPEN  — LDAP is down, using fallback'));
breaker.on('halfOpen', () => console.info('[CircuitBreaker] HALF-OPEN — testing LDAP with one request'));
breaker.on('close',    () => console.info('[CircuitBreaker] CLOSED — LDAP recovered'));
breaker.on('fallback', (result) => console.warn('[CircuitBreaker] Fallback activated:', result));

const getStats = () => ({
  state:    breaker.opened ? 'OPEN' : breaker.halfOpen ? 'HALF-OPEN' : 'CLOSED',
  stats:    breaker.stats,
});

module.exports = { breaker, getStats };
