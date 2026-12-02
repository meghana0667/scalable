const mongoose = require('mongoose');

const taskSchema = new mongoose.Schema({
  employeeId:  { type: String, required: true, index: true },
  title:       { type: String, required: true },
  description: { type: String },
  owner:       { type: String, enum: ['joiner', 'IT', 'manager', 'HR'], required: true },
  category:    { type: String },
  status:      { type: String, enum: ['PENDING', 'COMPLETED', 'OVERDUE'], default: 'PENDING' },
  dueDate:     { type: Date },
  completedAt: { type: Date },
}, { timestamps: true });

module.exports = mongoose.model('Task', taskSchema);
