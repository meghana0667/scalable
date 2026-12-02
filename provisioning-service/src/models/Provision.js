const { DataTypes } = require('sequelize');
const { sequelize } = require('../db');

const Provision = sequelize.define('Provision', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  employeeId:  { type: DataTypes.UUID, allowNull: false },
  tool:        { type: DataTypes.STRING, allowNull: false },
  status: {
    type: DataTypes.ENUM('PENDING', 'PROVISIONED', 'FAILED', 'QUEUED_FOR_MANUAL', 'REVOKED'),
    defaultValue: 'PENDING',
  },
  retryCount:  { type: DataTypes.INTEGER, defaultValue: 0 },
  provisionedAt: { type: DataTypes.DATE },
  errorMessage:  { type: DataTypes.TEXT },
  manualNote:    { type: DataTypes.TEXT },
}, {
  tableName: 'provisions',
  timestamps: true,
});

module.exports = Provision;
