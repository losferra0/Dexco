// Signing changes the installer's bytes, so latest.yml (read by the auto-updater) must get the new hash and size.
// Usage: node build/update-latest-yml.js <latest.yml> <folder with the signed Setup.exe>
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const [ymlPath, signedDir] = process.argv.slice(2);
let yml = fs.readFileSync(ymlPath, 'utf8');
const name = yml.match(/^path: (.+)$/m)[1].trim();
const oldSha = yml.match(/^sha512: (.+)$/m)[1].trim();
const oldSize = yml.match(/^\s+size: (\d+)$/m)[1];

const file = fs.readFileSync(path.join(signedDir, name));
const sha = crypto.createHash('sha512').update(file).digest('base64');
yml = yml.split(oldSha).join(sha).replace(new RegExp(`(\\s+size: )${oldSize}\\b`, 'g'), `$1${file.length}`);

if (!yml.includes(`sha512: ${sha}`) || yml.includes(oldSha)) throw new Error(`latest.yml was not updated for ${name}`);
fs.writeFileSync(ymlPath, yml);
console.log(`${name}: sha512 and size updated`);
