const amqplib = require('amqplib');

let channel = null;
const EXCHANGE = 'onboarding';

const connectRabbitMQ = async (retries = 10) => {
  for (let i = 0; i < retries; i++) {
    try {
      const conn = await amqplib.connect(process.env.RABBITMQ_URL || 'amqp://localhost');
      channel = await conn.createChannel();
      await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
      console.log('RabbitMQ connected');
      conn.on('close', () => { channel = null; });
      return;
    } catch (err) {
      console.warn(`RabbitMQ not ready, retrying (${i + 1}/${retries})...`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
  console.warn('RabbitMQ unavailable — notifications disabled');
};

const publish = async (routingKey, data) => {
  if (!channel) return;
  channel.publish(EXCHANGE, routingKey, Buffer.from(JSON.stringify(data)), { persistent: true });
};

module.exports = { connectRabbitMQ, publish };
