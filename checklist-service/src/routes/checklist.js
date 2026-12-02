const express = require('express');
const router = express.Router();
const Task = require('../models/Task');
const { generateTasks } = require('../templates');
const { publish } = require('../rabbitmq');

// POST /checklist/generate — called by Profile Service (sync REST)
router.post('/generate', async (req, res) => {
  try {
    const { employeeId, department, role, startDate } = req.body;
    if (!employeeId || !department) {
      return res.status(400).json({ error: 'employeeId and department are required' });
    }
    const taskDefs = generateTasks(employeeId, department, startDate);
    const tasks = await Task.insertMany(taskDefs);
    res.status(201).json({ employeeId, tasksCreated: tasks.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Static routes MUST come before /:employeeId to avoid param shadowing

// GET /checklist/overdue — HR Admin sees overdue tasks across all joiners
router.get('/overdue', async (req, res) => {
  try {
    const tasks = await Task.find({
      status: 'PENDING',
      dueDate: { $lt: new Date() },
    }).sort({ dueDate: 1 });
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /checklist/template?department=X — standard task list by department
router.get('/template', async (req, res) => {
  try {
    const tasks = generateTasks('TEMPLATE', req.query.department || 'Engineering');
    res.json(tasks.map(({ employeeId, ...t }) => t));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /checklist/tasks — IT Admin or Manager view by owner
router.get('/tasks', async (req, res) => {
  try {
    const filter = {};
    if (req.query.owner)  filter.owner  = req.query.owner;
    if (req.query.status) filter.status = req.query.status;
    const tasks = await Task.find(filter).sort({ dueDate: 1 });
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /checklist/progress — % completion per joiner
router.get('/progress', async (req, res) => {
  try {
    const all  = await Task.aggregate([{ $group: { _id: '$employeeId', total: { $sum: 1 } } }]);
    const done = await Task.aggregate([
      { $match: { status: 'COMPLETED' } },
      { $group: { _id: '$employeeId', completed: { $sum: 1 } } },
    ]);
    const doneMap = Object.fromEntries(done.map(d => [d._id, d.completed]));
    res.json(all.map(a => ({
      employeeId: a._id,
      total:      a.total,
      completed:  doneMap[a._id] || 0,
      percent:    Math.round(((doneMap[a._id] || 0) / a.total) * 100),
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Param routes below — must come after all static GET routes

// GET /checklist/:employeeId — full checklist
router.get('/:employeeId', async (req, res) => {
  try {
    const filter = { employeeId: req.params.employeeId };
    if (req.query.owner)  filter.owner  = req.query.owner;
    if (req.query.status) filter.status = req.query.status;
    const tasks = await Task.find(filter).sort({ dueDate: 1 });
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /checklist/:employeeId/tasks — HR Admin adds custom task
router.post('/:employeeId/tasks', async (req, res) => {
  try {
    const task = await Task.create({ ...req.body, employeeId: req.params.employeeId });
    res.status(201).json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /checklist/:employeeId/tasks/:taskId/complete — mark task done
router.patch('/:employeeId/tasks/:taskId/complete', async (req, res) => {
  try {
    const task = await Task.findOneAndUpdate(
      { _id: req.params.taskId, employeeId: req.params.employeeId },
      { status: 'COMPLETED', completedAt: new Date() },
      { new: true }
    );
    if (!task) return res.status(404).json({ error: 'Task not found' });

    await publish('task.completed', {
      employeeId: req.params.employeeId,
      taskId:     task._id,
      title:      task.title,
      owner:      task.owner,
    });

    const pending = await Task.countDocuments({ employeeId: req.params.employeeId, status: 'PENDING' });
    if (pending === 0) {
      await publish('checklist.completed', { employeeId: req.params.employeeId });
    }

    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /checklist/:employeeId/tasks/:taskId
router.delete('/:employeeId/tasks/:taskId', async (req, res) => {
  try {
    const task = await Task.findOneAndDelete({
      _id: req.params.taskId,
      employeeId: req.params.employeeId,
    });
    if (!task) return res.status(404).json({ error: 'Task not found' });
    res.json({ message: 'Task removed', id: req.params.taskId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
