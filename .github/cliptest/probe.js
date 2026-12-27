const { spawn, execFileSync } = require('child_process');
const [exe, dir, helper] = process.argv.slice(2);
const id = execFileSync(helper, ['win', dir], { encoding: 'utf8' }).split(' ')[0];
const c = spawn(exe, ['video', id, String(process.pid)]); let n = 0, first, last, err = ''; const gaps = {};
require('readline').createInterface({ input: c.stdout }).on('line', (l) => { const [w, i, us] = l.split(' '); if (w !== 'f') return; c.stdin.write(i + '\n'); n++; if (last) { const g = Math.round((us - last) / 1000); gaps[g] = (gaps[g] || 0) + 1; } first ??= us; last = us; });
c.stderr.on('data', (d) => { err += d; }); let code = null; c.on('exit', (x) => { code = x; });
setTimeout(() => { console.log(`hwnd ${id} ${n} pictures, ${((n - 1) / (last - first) * 1e6).toFixed(1)} fps, gaps ${JSON.stringify(gaps)} exit ${code} ${err.trim()}`); c.stdin.end(); setTimeout(() => process.exit(), 500); }, 5000);
