const fs = require('fs');
const f = 'mobile_app/index.html';
let h = fs.readFileSync(f, 'utf8');
h = h
  .replace(/Account Password \(Optional, default: password123\)/g, 'Account Password (Min 6 characters)')
  .replace(/Enter current password or password123/g, 'Enter your current password')
  .replace(/📲 WhatsApp & Email 2FA Ready/g, '✉️ Email 2FA Verification Ready')
  .replace(/Choose your instant delivery channel to receive your 6-digit verification code:/g, 'Click below to receive your 6-digit verification code via Email:')
  .replace(/<div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">[\s\S]*?<button type="button" onclick="openIndexWhatsAppOtp\(\)"[\s\S]*?<\/button>/g, '<div class="pt-1">')
  .replace(/Confidential Handset 2FA/g, 'Confidential Email 2FA')
  .replace(/Delivered via WhatsApp \/ Email/g, 'Delivered via Email')
  .replace(/Your 6-digit verification code is delivered directly to your <strong>WhatsApp<\/strong> or <strong>Email<\/strong>/g, 'Your 6-digit verification code is delivered directly to your registered <strong>Email</strong>');
fs.writeFileSync(f, h, 'utf8');
console.log('Successfully patched', f);
