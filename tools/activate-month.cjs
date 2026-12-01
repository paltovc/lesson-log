/* Owner tool. Run in the repository and publish the resulting access-grants.json. */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

function approveMonth(grants, input, now = new Date()) {
  const code = String(input || '').replace(/[\s-]/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(code)) throw new Error('Use the full installation code from More → Device access.');
  const fingerprint = createHash('sha256').update(code).digest('hex');
  const previous = grants[fingerprint];
  if (previous && now < new Date(previous.until)) return previous;

  // Date's local month calculation uses Auckland civil time, including NZ daylight saving.
  const end = new Date(now);
  const day = end.getDate();
  end.setDate(1);
  end.setMonth(end.getMonth() + 1);
  const lastDay = new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
  end.setDate(Math.min(day, lastDay));
  const grant = { from: now.toISOString(), until: end.toISOString() };
  grants[fingerprint] = grant;
  return grant;
}

if (require.main === module) {
  process.env.TZ = 'Pacific/Auckland';
  try {
    const file = path.join(__dirname, '..', 'access-grants.json');
    const grants = JSON.parse(fs.readFileSync(file, 'utf8'));
    const grant = approveMonth(grants, process.argv[2]);
    fs.writeFileSync(file, JSON.stringify(grants, null, 2) + '\n');
    console.log('Approved until ' + new Date(grant.until).toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland' }) + ' NZ time.');
    console.log('Publish access-grants.json to activate this installation.');
  } catch (err) { console.error(err.message); process.exitCode = 1; }
}

module.exports = { approveMonth };
