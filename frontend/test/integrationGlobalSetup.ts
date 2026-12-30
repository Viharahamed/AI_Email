import { spawn, ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let serverProc: ChildProcess | null = null;

export async function setup() {
  const backendDir = path.resolve(__dirname, '../../backend');
  serverProc = spawn(
    'node',
    ['-r', 'ts-node/register/transpile-only', 'src/__tests__/integration/testServer.ts'],
    {
      cwd: backendDir,
      env: { ...process.env, NODE_ENV: 'test', GEMINI_API_KEY: '' },
      stdio: ['ignore', 'pipe', 'pipe']
    }
  );

  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for backend test server')), 30000);
    let stderr = '';
    serverProc?.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    serverProc?.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      const match = text.match(/LISTENING_PORT=(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    serverProc?.on('exit', (code: number | null) => {
      clearTimeout(timer);
      reject(new Error(`Backend test server exited early (${code}): ${stderr}`));
    });
  });

  process.env.VITE_TEST_BACKEND_URL = `http://127.0.0.1:${port}`;

  return () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
    }
  };
}
