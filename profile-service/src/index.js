require('dotenv').config();
const express = require('express');
const { sequelize } = require('./db');
const employeeRoutes = require('./routes/employees');
const { connectRabbitMQ } = require('./rabbitmq');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(express.json());
app.use('/employees', employeeRoutes);

app.get('/health', (req, res) => {
  res.json({ status: 'UP', service: 'profile-service', uptime: process.uptime() });
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: err.message });
});

const start = async () => {
  await sequelize.authenticate();
  await sequelize.sync({ alter: true });
  await connectRabbitMQ();
  app.listen(PORT, () => console.log(`Profile Service running on port ${PORT}`));
};

start().catch(err => { console.error('Startup failed:', err); process.exit(1); });
