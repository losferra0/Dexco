'use strict';
const { exec, execSync } = require('child_process');

// `reg` prints in the console's code page, which loses letters (a folder named "Pokémon™" is not found): asked in UTF-8.
// It goes through cmd: only for commands written in the code, never for text that comes from outside.
const command = (args) => `chcp 65001>nul & reg query ${args}`;
const OPTIONS = { encoding: 'utf8', windowsHide: true, timeout: 3000 };
const regQuery = (args) => new Promise((resolve) => { exec(command(args), OPTIONS, (err, out) => resolve(err ? '' : out)); });
const regQuerySync = (args) => execSync(command(args), OPTIONS);

module.exports = { regQuery, regQuerySync };
