const express = require('express');
const axios = require('axios');
const router = express.Router();
const Employee = require('../models/Employee');
const { publish } = require('../rabbitmq');

const CHECKLIST_URL    = process.env.CHECKLIST_SERVICE_URL    || 'http://localhost:3002';
const PROVISIONING_URL = process.env.PROVISIONING_SERVICE_URL || 'http://localhost:3003';

// POST /employees — HR Admin creates new joiner
router.post('/', async (req, res) => {
  try {
    const { name, email, role, department, managerId, startDate } = req.body;
    if (!name || !email || !role || !department || !startDate) {
      return res.status(400).json({ error: 'name, email, role, department, startDate are required' });
    }
    const employee = await Employee.create({ name, email, role, department, managerId, startDate });

    // Synchronous: checklist must be generated before we respond so HR sees confirmation
    try {
      await axios.post(`${CHECKLIST_URL}/checklist/generate`, {
        employeeId: employee.id,
        department: employee.department,
        role: employee.role,
      }, { timeout: 5000 });
    } catch (err) {
      console.warn('Checklist service unavailable:', err.message);
    }

    // Synchronous: provisioning triggered immediately — IT needs to start ASAP
    try {
      await axios.post(`${PROVISIONING_URL}/provision/${employee.id}`, {
        department: employee.department,
        role: employee.role,
        email: employee.email,
        name: employee.name,
      }, { timeout: 5000 });
    } catch (err) {
      console.warn('Provisioning service unavailable:', err.message);
    }

    // Asynchronous: notifications go via RabbitMQ — no caller waits for email delivery
    await publish('employee.created', {
      employeeId: employee.id,
      name:       employee.name,
      email:      employee.email,
      department: employee.department,
      managerId:  employee.managerId,
      startDate:  employee.startDate,
    });

    res.status(201).json(employee);
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).json({ error: 'Employee with this email already exists' });
    }
    res.status(500).json({ error: err.message });
  }
});

// GET /employees — list with optional filters
router.get('/', async (req, res) => {
  try {
    const where = {};
    if (req.query.department) where.department = req.query.department;
    if (req.query.status)     where.status     = req.query.status;
    if (req.query.manager)    where.managerId  = req.query.manager;
    const employees = await Employee.findAll({ where });
    res.json(employees);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /employees/:id
router.get('/:id', async (req, res) => {
  try {
    const emp = await Employee.findByPk(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    res.json(emp);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /employees/:id — HR Admin updates full profile
router.put('/:id', async (req, res) => {
  try {
    const emp = await Employee.findByPk(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    await emp.update(req.body);
    res.json(emp);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /employees/:id/status — HR Admin or Manager changes status
router.patch('/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    const allowed = ['PENDING', 'ACTIVE', 'COMPLETED', 'OFFBOARDED'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: `status must be one of: ${allowed.join(', ')}` });
    }
    const emp = await Employee.findByPk(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    await emp.update({ status });
    res.json(emp);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /employees/:id/personal — New Joiner updates own contact info
router.patch('/:id/personal', async (req, res) => {
  try {
    const emp = await Employee.findByPk(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    const { phone, emergencyContact } = req.body;
    await emp.update({ phone, emergencyContact });
    res.json(emp);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /employees/:id/buddy — Manager assigns buddy
router.patch('/:id/buddy', async (req, res) => {
  try {
    const { buddyId } = req.body;
    const emp = await Employee.findByPk(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    await emp.update({ buddyId });
    res.json(emp);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /employees/:id/goals — Manager sets 30/60/90 day goals
router.post('/:id/goals', async (req, res) => {
  try {
    const emp = await Employee.findByPk(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    const goals = [...(emp.goals || []), req.body];
    await emp.update({ goals });
    res.json(emp);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /employees/:id — HR Admin deactivates profile
router.delete('/:id', async (req, res) => {
  try {
    const emp = await Employee.findByPk(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    await emp.update({ status: 'OFFBOARDED' });
    res.json({ message: 'Employee offboarded', id: req.params.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
