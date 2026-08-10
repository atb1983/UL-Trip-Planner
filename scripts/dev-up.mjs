#!/usr/bin/env node
/**
 * scripts/dev-up.mjs — one-command local dev: Docker MongoDB + npm run dev.
 * =========================================================================
 * Starts the `trip-mongo` MongoDB container (pull + create + start as
 * needed), waits until it answers on the published TCP port, then launches
 * the normal `npm run dev` dev server (Vite watch + nodemon) in the
 * foreground.
 *
 * Usage:  npm run dev:up
 * Stop:   Ctrl+C stops the dev server. The MongoDB container keeps running
 *         (stop it with `npm run dev:mongo:stop`; data persists in the
 *         `ul-trip-mongo` Docker volume).
 *
 * Matches docs/runbooks/local-development.md — MongoDB is unauthenticated
 * on 127.0.0.1:27017 for local development only.
 *
 * Readiness semantics (PR-2026-08): readiness = the MongoDB server
 * answers on the PUBLISHED TCP port (127.0.0.1:27017) — the same endpoint
 * Mongoose connects to. A plain TCP connect is used instead of
 * `docker exec … mongosh` because `docker exec` can fail while the Docker
 * Desktop daemon/VM is still warming up right after `docker start`
 * returns success (the daemon queues the start, then takes tens of seconds
 * to serve exec). The TCP probe has no daemon dependency beyond the port
 * publish, so it never false-negatives on a healthy MongoDB.
 */
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import process from 'node:process';

const CONTAINER = 'trip-mongo';
const PORT = 27017;
const DB_NAME = 'trip-planner';
const ATTEMPTS = 90;      // up to 90s — covers a cold Docker Desktop VM boot
const INTERVAL_MS = 1000;

function run(args) {
  const res = spawnSync('docker', args, { encoding: 'utf8' });
  return { status: res.status, stdout: (res.stdout || '').trim(), stderr: (res.stderr || '').trim() };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** True when the published MongoDB port accepts a TCP connection. */
function mongoTcpReady(timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: PORT, timeout: timeoutMs });
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.once('timeout', () => finish(false));
  });
}

function dockerAvailable() {
  const res = run(['--version']);
  if (res.status !== 0) {
    console.error('[dev:up] Docker is required to run the local MongoDB.');
    console.error('[dev:up] Install Docker Desktop (https://www.docker.com/products/docker-desktop/), start it, then re-run.');
    process.exit(1);
  }
}

function ensureContainerRunning() {
  const inspect = run(['inspect', '-f', '{{.State.Running}}', CONTAINER]);
  if (inspect.status === 0) {
    if (inspect.stdout === 'true') {
      console.log(`[dev:up] MongoDB container "${CONTAINER}" already running.`);
      return;
    }
    console.log(`[dev:up] Starting existing MongoDB container "${CONTAINER}"...`);
    const started = run(['start', CONTAINER]);
    if (started.status !== 0) {
      console.error(`[dev:up] Failed to start container: ${started.stderr}`);
      process.exit(1);
    }
    return;
  }
  console.log(`[dev:up] Creating MongoDB container "${CONTAINER}" (first run pulls mongo:7 — can take a minute)...`);
  const created = run(['run', '-d', '--name', CONTAINER, '-p', `${PORT}:${PORT}`, '-v', 'ul-trip-mongo:/data/db', 'mongo:7']);
  if (created.status !== 0) {
    console.error(`[dev:up] Failed to create container: ${created.stderr}`);
    process.exit(1);
  }
}

async function waitForMongo(attempts = ATTEMPTS, intervalMs = INTERVAL_MS) {
  // First confirm the container actually entered the Running state (not
  // crash-looping / queued behind a still-booting Docker Desktop daemon).
  for (let i = 0; i < 10; i++) {
    const running = run(['inspect', '-f', '{{.State.Running}}', CONTAINER]);
    if (running.status === 0 && running.stdout === 'true') break;
    if (i === 0) console.log('[dev:up] Waiting for the container to start…');
    await sleep(intervalMs);
  }

  for (let i = 1; i <= attempts; i++) {
    if (await mongoTcpReady()) {
      console.log(`[dev:up] MongoDB ready — mongodb://127.0.0.1:${PORT}/${DB_NAME}`);
      return;
    }
    if (i % 5 === 0) {
      console.log(`[dev:up] Waiting for MongoDB to be ready (${i}/${attempts}s)...`);
      // Surface a helpful hint once the loop has run a while — the usual
      // culprit is Docker Desktop still booting its Linux VM.
      if (i === 30) {
        console.log('[dev:up]   (if this persists: ensure Docker Desktop is running, then check `docker logs trip-mongo`)');
      }
    }
    await sleep(intervalMs);
  }
  const state = run(['inspect', '-f', '{{.State.Status}}', CONTAINER]);
  console.error(`[dev:up] MongoDB did not become ready within ${attempts}s.`);
  console.error(`[dev:up] Container state: ${state.stdout || state.stderr || 'unknown'}`);
  console.error(`[dev:up] Check: docker logs ${CONTAINER}  |  docker ps`);
  process.exit(1);
}

async function main() {
  dockerAvailable();
  ensureContainerRunning();
  await waitForMongo();

  console.log('[dev:up] Launching dev server (npm run dev)…');
  const child = spawn('npm', ['run', 'dev'], { stdio: 'inherit', env: process.env });
  const forward = (signal) => {
    if (!child.killed) child.kill(signal);
  };
  process.on('SIGINT', () => forward('SIGINT'));
  process.on('SIGTERM', () => forward('SIGTERM'));
  child.on('exit', (code) => process.exit(code == null ? 0 : code));
}

main().catch((err) => {
  console.error('[dev:up] unexpected error:', err);
  process.exit(1);
});
