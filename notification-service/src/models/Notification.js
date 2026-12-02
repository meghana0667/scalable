const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  employeeId: { type: String, index: true },
  recipient:  { type: String, required: true },
  role:       { type: String, enum: ['joiner', 'HR', 'IT', 'manager'] },
  event:      { type: String, required: true },
  channel:    { type: String, enum: ['email', 'in-app', 'both'], default: 'email' },
  subject:    { type: String },
  message:    { type: String, required: true },
  delivered:  { type: Boolean, default: false },
  deliveredAt: { type: Date },
}, { timestamps: true });

module.exports = mongoose.model('Notification', notificationSchema);
