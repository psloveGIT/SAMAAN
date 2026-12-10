import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';

function startFilter(pkgName, scriptName) {
  const command = isWin ? 'cmd.exe' : 'pnpm';
  const args = isWin
    ? ['/d', '/c', 'pnpm', '--filter', pkgName, scriptName]
    : ['--filter', pkgName, scriptName];

  return spawn(command, args, {
    stdio: 'inherit',
    shell: false,
    env: process.env,
  });
}

const apiProc = startFilter('@samaan/api', 'dev');
const webProc = startFilter('@samaan/web', 'dev');

function shutdown(code = 0) {
  if (!apiProc.killed) apiProc.kill('SIGTERM');
  if (!webProc.killed) webProc.kill('SIGTERM');
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

apiProc.on('exit', (code) => {
  if (typeof code === 'number' && code !== 0) {
    shutdown(code);
  }
});

webProc.on('exit', (code) => {
  if (typeof code === 'number' && code !== 0) {
    shutdown(code);
  }
});
