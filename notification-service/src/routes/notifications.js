const express = require('express');
const router = express.Router();
const Notification = require('../models/Notification');

// GET /notifications/:employeeId — all notifications for an employee
router.get('/:employeeId', async (req, res) => {
  try {
    const filter = { employeeId: req.params.employeeId };
    if (req.query.role)    filter.role    = req.query.role;
    if (req.query.channel) filter.channel = req.query.channel;
    const notifications = await Notification.find(filter).sort({ createdAt: -1 });
    res.json(notifications);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /notifications — all notifications (admin view)
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.event)    filter.event    = req.query.event;
    if (req.query.role)     filter.role     = req.query.role;
    if (req.query.delivered !== undefined) filter.delivered = req.query.delivered === 'true';
    const notifications = await Notification.find(filter).sort({ createdAt: -1 }).limit(100);
    res.json(notifications);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
