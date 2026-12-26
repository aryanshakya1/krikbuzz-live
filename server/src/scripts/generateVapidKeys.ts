import { generateVAPIDKeys } from 'web-push';

const vapidKeys = generateVAPIDKeys();

console.log('# Add these to server/.env or Render Environment Variables (keep VAPID_PRIVATE_KEY secret):');
console.log(`VAPID_PUBLIC_KEY=${vapidKeys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${vapidKeys.privateKey}`);
console.log('VAPID_SUBJECT=mailto:your-contact@example.com');
