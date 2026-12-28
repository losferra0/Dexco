// Writes src/main/extensions.json: the files of each official feature, with their SHA-256 (see src/main/extensions.js).
// To run after any change in app/extensions: npm run extensions. The tests fail when it was forgotten.
const fs = require('fs');
const path = require('path');
const { sha256 } = require('../src/main/extensions');

const ROOT = path.join(__dirname, '..', 'extensions');
function hashes() {
  const out = {};
  for (const id of fs.readdirSync(ROOT).sort()) {
    const dir = path.join(ROOT, id);
    out[id] = {};
    for (const f of fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort()) {
      out[id][path.relative(dir, f).split(path.sep).join('/')] = sha256(fs.readFileSync(f));
    }
  }
  return out;
}
if (require.main === module) fs.writeFileSync(path.join(__dirname, '..', 'src', 'main', 'extensions.json'), JSON.stringify(hashes(), null, 2) + '\n');
module.exports = { hashes };
