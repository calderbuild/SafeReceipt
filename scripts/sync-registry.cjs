// Rebuild the deployment snapshot tracked inside the Vercel project root.
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const read = name => JSON.parse(readFileSync(join(root, 'wrapper', name), 'utf8'));
const snapshot = { ...read('registry.json'), deployments: read('deployments.json') };
writeFileSync(join(root, 'frontend', 'protocol', 'registry.json'), JSON.stringify(snapshot, null, 2) + '\n');
