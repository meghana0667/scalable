require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const { startConsumer } = require('./consumer');
const notificationRoutes = require('./routes/notifications');

const app = express();
const PORT = process.env.PORT || 3004;

app.use(express.json());
app.use('/notifications', notificationRoutes);

app.get('/health', (req, res) => {
  const dbState = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  res.json({
    status: 'UP',
    service: 'notification-service',
    db: dbState[mongoose.connection.readyState],
    uptime: process.uptime(),
  });
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: err.message });
});

const start = async () => {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/notification_db');
  console.log('MongoDB connected');
  await startConsumer();
  app.listen(PORT, () => console.log(`Notification Service running on port ${PORT}`));
};

start().catch(err => { console.error('Startup failed:', err); process.exit(1); });
