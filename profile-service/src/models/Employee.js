const { DataTypes } = require('sequelize');
const { sequelize } = require('../db');

const Employee = sequelize.define('Employee', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  name:       { type: DataTypes.STRING, allowNull: false },
  email:      { type: DataTypes.STRING, allowNull: false, unique: true },
  role:       { type: DataTypes.STRING, allowNull: false },
  department: {
    type: DataTypes.ENUM('Engineering', 'HR', 'Finance', 'Sales', 'Marketing'),
    allowNull: false,
  },
  managerId:        { type: DataTypes.UUID },
  buddyId:          { type: DataTypes.UUID },
  startDate:        { type: DataTypes.DATEONLY, allowNull: false },
  status: {
    type: DataTypes.ENUM('PENDING', 'ACTIVE', 'COMPLETED', 'OFFBOARDED'),
    defaultValue: 'PENDING',
  },
  phone:            { type: DataTypes.STRING },
  emergencyContact: { type: DataTypes.STRING },
  goals:            { type: DataTypes.JSONB, defaultValue: [] },
}, {
  tableName: 'employees',
  timestamps: true,
});

module.exports = Employee;
