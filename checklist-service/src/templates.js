// Auto-generated task templates per department/owner
const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };

const COMMON_TASKS = (startDate) => [
  { title: 'Complete GDPR Training',       owner: 'joiner', category: 'Compliance', dueDate: addDays(startDate, 3) },
  { title: 'Complete Security Training',   owner: 'joiner', category: 'Compliance', dueDate: addDays(startDate, 3) },
  { title: 'Collect ID card',              owner: 'joiner', category: 'Admin',      dueDate: addDays(startDate, 1) },
  { title: 'Setup laptop',                 owner: 'IT',     category: 'IT',         dueDate: addDays(startDate, 1) },
  { title: 'Assign buddy',                 owner: 'manager',category: 'Manager',    dueDate: addDays(startDate, 1) },
  { title: 'Set 30/60/90 day goals',       owner: 'manager',category: 'Manager',    dueDate: addDays(startDate, 7) },
];

const DEPARTMENT_TASKS = {
  Engineering: (s) => [
    { title: 'Provision GitHub Enterprise access', owner: 'IT',     category: 'IT',      dueDate: addDays(s, 1) },
    { title: 'Provision SAP BTP access',           owner: 'IT',     category: 'IT',      dueDate: addDays(s, 2) },
    { title: 'Provision Jira access',              owner: 'IT',     category: 'IT',      dueDate: addDays(s, 1) },
    { title: 'Provision VPN access',               owner: 'IT',     category: 'IT',      dueDate: addDays(s, 1) },
    { title: 'Codebase walkthrough with buddy',    owner: 'joiner', category: 'Onboard', dueDate: addDays(s, 5) },
  ],
  HR: (s) => [
    { title: 'SuccessFactors training',   owner: 'joiner', category: 'Training', dueDate: addDays(s, 5) },
    { title: 'Payroll setup',             owner: 'HR',     category: 'Admin',    dueDate: addDays(s, 2) },
    { title: 'Benefits enrollment',       owner: 'joiner', category: 'Admin',    dueDate: addDays(s, 7) },
  ],
  Finance: (s) => [
    { title: 'SAP ERP access provisioning', owner: 'IT',     category: 'IT',         dueDate: addDays(s, 2) },
    { title: 'Compliance training',         owner: 'joiner', category: 'Compliance', dueDate: addDays(s, 5) },
  ],
  Sales: (s) => [
    { title: 'CRM system access', owner: 'IT',     category: 'IT',      dueDate: addDays(s, 1) },
    { title: 'Sales process training', owner: 'joiner', category: 'Training', dueDate: addDays(s, 7) },
  ],
  Marketing: (s) => [
    { title: 'Marketing tools access', owner: 'IT',     category: 'IT',      dueDate: addDays(s, 1) },
    { title: 'Brand guidelines review', owner: 'joiner', category: 'Training', dueDate: addDays(s, 3) },
  ],
};

const generateTasks = (employeeId, department, startDate) => {
  const start = startDate ? new Date(startDate) : new Date();
  const common = COMMON_TASKS(start).map(t => ({ ...t, employeeId }));
  const deptFn = DEPARTMENT_TASKS[department];
  const dept   = deptFn ? deptFn(start).map(t => ({ ...t, employeeId })) : [];
  return [...common, ...dept];
};

module.exports = { generateTasks };
