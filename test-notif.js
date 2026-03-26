const { Queue } = require('bullmq');
const Redis = require('ioredis');

async function testNotif() {
  const connection = new Redis('redis://localhost:6379');
  
  const deliveryQueue = new Queue('notification-delivery', { connection });

  console.log('Adding test job to notification-delivery...');
  
  await deliveryQueue.add(
    'deliver',
    {
      channel: 'IN_APP',
      recipientId: '1ef0cb3c-5ed6-42c0-93d6-e242855e906c', // from user logs
      type: 'queue.ticket.called',
      category: 'GENERAL_ALERT',
      title: 'Test Notification',
      message: 'This is a test notification from the debug script',
      data: { test: true },
      priority: 'HIGH',
    },
    { attempts: 1 }
  );

  console.log('Job added successfully!');
  await connection.quit();
}

testNotif().catch(console.error);
