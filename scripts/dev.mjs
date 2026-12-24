// Vite with hot reload, inside the real Electron window.
import { spawn } from 'node:child_process';
import electron from 'electron';
import { createServer } from 'vite';

const server = await createServer();
await server.listen();
const child = spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, WOODSHED_DEV_URL: server.resolvedUrls.local[0] } });
child.on('exit', async () => { await server.close(); process.exit(); });
