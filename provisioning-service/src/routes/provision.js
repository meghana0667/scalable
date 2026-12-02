const express = require('express');
const router = express.Router();
const Provision = require('../models/Provision');
const { breaker, getStats } = require('../circuitBreaker');
const { publish } = require('../rabbitmq');

// Tools provisioned per department
const TOOLS_BY_DEPT = {
  Engineering: ['github', 'btp', 'jira', 'vpn', 'device'],
  HR:          ['vpn', 'device', 'btp'],
  Finance:     ['sap-erp', 'vpn', 'device'],
  Sales:       ['crm', 'vpn', 'device'],
  Marketing:   ['vpn', 'device'],
};
const DEFAULT_TOOLS = ['vpn', 'device'];

const provisionTool = async (provision, name, email) => {
  const result = await breaker.fire(provision.tool, { employeeId: provision.employeeId, name, email });
  if (result.status === 'QUEUED_FOR_MANUAL_PROVISIONING') {
    await provision.update({ status: 'QUEUED_FOR_MANUAL', errorMessage: result.message });
    return result;
  }
  await provision.update({ status: 'PROVISIONED', provisionedAt: new Date() });
  return result;
};

// POST /provision/:employeeId — trigger full provisioning (called by Profile Service)
router.post('/:employeeId', async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { department, name, email } = req.body;
    const tools = TOOLS_BY_DEPT[department] || DEFAULT_TOOLS;

    const records = await Provision.bulkCreate(
      tools.map(tool => ({ employeeId, tool, status: 'PENDING' }))
    );

    const results = [];
    let anyFailed = false;

    for (const record of records) {
      const result = await provisionTool(record, name, email);
      results.push({ tool: record.tool, ...result });
      if (record.status === 'QUEUED_FOR_MANUAL') anyFailed = true;
    }

    const event = anyFailed ? 'provisioning.failed' : 'provisioning.success';
    await publish(event, { employeeId, name, email, results });

    res.status(201).json({ employeeId, tools: results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /provision/:employeeId/tool — provision a single tool
router.post('/:employeeId/tool', async (req, res) => {
  try {
    const { tool, name, email } = req.body;
    if (!tool) return res.status(400).json({ error: 'tool is required' });
    const record = await Provision.create({ employeeId: req.params.employeeId, tool, status: 'PENDING' });
    const result = await provisionTool(record, name, email);
    res.status(201).json({ tool, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /provision/:employeeId — view provisioning status
router.get('/:employeeId', async (req, res) => {
  try {
    const records = await Provision.findAll({ where: { employeeId: req.params.employeeId } });
    res.json({ employeeId: req.params.employeeId, provisions: records, circuitBreaker: getStats() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /provision?status=PENDING — IT Admin views all pending
router.get('/', async (req, res) => {
  try {
    const where = {};
    if (req.query.status) where.status = req.query.status;
    const records = await Provision.findAll({ where });
    res.json({ provisions: records, circuitBreaker: getStats() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /provision/:employeeId/retry — retry failed provisions
router.post('/:employeeId/retry', async (req, res) => {
  try {
    const failed = await Provision.findAll({
      where: { employeeId: req.params.employeeId, status: ['FAILED', 'QUEUED_FOR_MANUAL'] },
    });
    if (!failed.length) return res.json({ message: 'No failed provisions to retry' });
    const results = [];
    for (const record of failed) {
      await record.update({ retryCount: record.retryCount + 1 });
      const result = await provisionTool(record, req.body.name, req.body.email);
      results.push({ tool: record.tool, ...result });
    }
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /provision/:employeeId — revoke all tool access (offboarding)
router.delete('/:employeeId', async (req, res) => {
  try {
    await Provision.update({ status: 'REVOKED' }, { where: { employeeId: req.params.employeeId } });
    res.json({ message: 'All tool access revoked', employeeId: req.params.employeeId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /provision/:employeeId/tool — revoke single tool
router.delete('/:employeeId/tool', async (req, res) => {
  try {
    const { tool } = req.body;
    await Provision.update({ status: 'REVOKED' }, { where: { employeeId: req.params.employeeId, tool } });
    res.json({ message: `${tool} access revoked`, employeeId: req.params.employeeId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /provision/:employeeId/manual-complete — IT Admin marks manual provision done
router.patch('/:employeeId/manual-complete', async (req, res) => {
  try {
    const { tool, note } = req.body;
    const record = await Provision.findOne({
      where: { employeeId: req.params.employeeId, tool, status: 'QUEUED_FOR_MANUAL' },
    });
    if (!record) return res.status(404).json({ error: 'No manual provision record found' });
    await record.update({ status: 'PROVISIONED', provisionedAt: new Date(), manualNote: note });
    await publish('provisioning.success', {
      employeeId: req.params.employeeId,
      tool,
      manual: true,
    });
    res.json(record);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /provision/circuit-breaker/status — view circuit breaker stats (for demo)
router.get('/circuit-breaker/status', (req, res) => {
  res.json(getStats());
});

module.exports = router;
