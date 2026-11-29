const fs = require('fs');
let c = fs.readFileSync('assets/js/auth.js', 'utf8');
c = c.replace(/^\s*password:\s*["'](?:password123|AAaa11!!)["'],?\r?\n/gm, '');
c = c.replace(/phone:\s*"(\+91\s*)?\d{6,10}"/g, m => {
  const d = m.replace(/\D/g, '');
  return `phone: "+91 ******${d.slice(-4)}"`;
});
fs.writeFileSync('assets/js/auth.js', c, 'utf8');
console.log('Scrubbed hardcoded passwords & raw phones from assets/js/auth.js');
