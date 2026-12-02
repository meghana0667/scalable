const amqplib = require('amqplib');
const Notification = require('./models/Notification');

const EXCHANGE = 'onboarding';
const QUEUE    = 'notification-service-queue';

// Simulate email/in-app delivery — in production replace with nodemailer/FCM/etc.
const deliver = async (notification) => {
  console.log(`[Notification] [${notification.channel.toUpperCase()}] To: ${notification.recipient} | ${notification.subject}`);
  console.log(`  Message: ${notification.message}`);
  await Notification.updateOne(
    { _id: notification._id },
    { delivered: true, deliveredAt: new Date() }
  );
};

const handlers = {
  'employee.created': async (data) => {
    const notifications = [
      {
        employeeId: data.employeeId,
        recipient:  data.email,
        role:       'joiner',
        event:      'employee.created',
        channel:    'email',
        subject:    'Welcome to SAP! Your onboarding has started',
        message:    `Hi ${data.name}, welcome aboard! Your onboarding checklist is ready.`,
      },
      {
        employeeId: data.employeeId,
        recipient:  'it-admin@company.com',
        role:       'IT',
        event:      'employee.created',
        channel:    'both',
        subject:    'New joiner needs tool access',
        message:    `New joiner ${data.name} (${data.department}) starts on ${data.startDate}. Tool provisioning triggered.`,
      },
      {
        employeeId: data.employeeId,
        recipient:  `manager-${data.managerId}@company.com`,
        role:       'manager',
        event:      'employee.created',
        channel:    'email',
        subject:    `New joiner ${data.name} starts on ${data.startDate}`,
        message:    `Please assign a buddy and set 30/60/90 day goals for ${data.name}.`,
      },
      {
        employeeId: data.employeeId,
        recipient:  'hr-admin@company.com',
        role:       'HR',
        event:      'employee.created',
        channel:    'both',
        subject:    `Onboarding started for ${data.name}`,
        message:    `Profile created for ${data.name}. Checklist generated and tool provisioning triggered.`,
      },
    ];
    for (const n of notifications) {
      const saved = await Notification.create(n);
      await deliver(saved);
    }
  },

  'task.completed': async (data) => {
    const n = await Notification.create({
      employeeId: data.employeeId,
      recipient:  'hr-admin@company.com',
      role:       'HR',
      event:      'task.completed',
      channel:    'in-app',
      subject:    `Task completed: ${data.title}`,
      message:    `Employee ${data.employeeId} completed task "${data.title}" (owner: ${data.owner}).`,
    });
    await deliver(n);
  },

  'checklist.completed': async (data) => {
    const notifications = [
      {
        employeeId: data.employeeId,
        recipient:  'hr-admin@company.com',
        role:       'HR',
        event:      'checklist.completed',
        channel:    'email',
        subject:    `Onboarding complete for employee ${data.employeeId}`,
        message:    'All onboarding tasks have been completed.',
      },
      {
        employeeId: data.employeeId,
        recipient:  `employee-${data.employeeId}@company.com`,
        role:       'joiner',
        event:      'checklist.completed',
        channel:    'email',
        subject:    'Congratulations! Onboarding complete',
        message:    'You have completed all your onboarding tasks. Welcome to the team!',
      },
    ];
    for (const n of notifications) {
      const saved = await Notification.create(n);
      await deliver(saved);
    }
  },

  'provisioning.success': async (data) => {
    const notifications = [
      {
        employeeId: data.employeeId,
        recipient:  `employee-${data.employeeId}@company.com`,
        role:       'joiner',
        event:      'provisioning.success',
        channel:    'both',
        subject:    'Your tool access is ready',
        message:    `Your ${data.manual ? data.tool : 'tools have been'} provisioned successfully.`,
      },
      {
        employeeId: data.employeeId,
        recipient:  'it-admin@company.com',
        role:       'IT',
        event:      'provisioning.success',
        channel:    'in-app',
        subject:    'Tool access auto-provisioned successfully',
        message:    `Tool provisioning for employee ${data.employeeId} completed.`,
      },
    ];
    for (const n of notifications) {
      const saved = await Notification.create(n);
      await deliver(saved);
    }
  },

  'provisioning.failed': async (data) => {
    const notifications = [
      {
        employeeId: data.employeeId,
        recipient:  'it-admin@company.com',
        role:       'IT',
        event:      'provisioning.failed',
        channel:    'both',
        subject:    `URGENT: Manual provisioning needed for ${data.name || data.employeeId}`,
        message:    `LDAP/AD service is down. Tool provisioning for ${data.name} has been QUEUED FOR MANUAL ACTION. Please provision tools manually.`,
      },
      {
        employeeId: data.employeeId,
        recipient:  'hr-admin@company.com',
        role:       'HR',
        event:      'provisioning.failed',
        channel:    'email',
        subject:    `Tool access failed for ${data.name || data.employeeId}`,
        message:    'LDAP/AD service is unreachable. IT Admin notified for manual provisioning.',
      },
    ];
    for (const n of notifications) {
      const saved = await Notification.create(n);
      await deliver(saved);
    }
  },

  'task.overdue': async (data) => {
    const n = await Notification.create({
      employeeId: data.employeeId,
      recipient:  `employee-${data.employeeId}@company.com`,
      role:       'joiner',
      event:      'task.overdue',
      channel:    'email',
      subject:    `Reminder: Task "${data.title}" is overdue`,
      message:    `Please complete "${data.title}" — it was due on ${data.dueDate}.`,
    });
    await deliver(n);
  },
};

const startConsumer = async (retries = 10) => {
  for (let i = 0; i < retries; i++) {
    try {
      const conn = await amqplib.connect(process.env.RABBITMQ_URL || 'amqp://localhost');
      const ch   = await conn.createChannel();
      await ch.assertExchange(EXCHANGE, 'topic', { durable: true });
      await ch.assertQueue(QUEUE, { durable: true });
      // Subscribe to all onboarding events
      await ch.bindQueue(QUEUE, EXCHANGE, '#');
      ch.prefetch(1);
      console.log('Notification consumer listening on queue:', QUEUE);

      ch.consume(QUEUE, async (msg) => {
        if (!msg) return;
        try {
          const routingKey = msg.fields.routingKey;
          const data       = JSON.parse(msg.content.toString());
          console.log(`[Consumer] Received event: ${routingKey}`);
          const handler = handlers[routingKey];
          if (handler) await handler(data);
          ch.ack(msg);
        } catch (err) {
          console.error('Handler error:', err.message);
          ch.nack(msg, false, false);
        }
      });
      return;
    } catch (err) {
      console.warn(`RabbitMQ not ready, retrying (${i + 1}/${retries})...`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
  console.warn('RabbitMQ unavailable — notification consumer not started');
};

module.exports = { startConsumer };
