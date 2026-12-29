import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './db/prisma.js';

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`[api] ${env.appName} listening on http://localhost:${env.port} (${env.nodeEnv})`);
});

let isShuttingDown = false;

function shutdown(signal: string, exitCode = 0): void {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.log(`[api] Received ${signal}. Shutting down gracefully...`);

  const forceExitTimer = setTimeout(() => {
    console.error('[api] Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  server.close((err) => {
    void prisma
      .$disconnect()
      .catch((disconnectErr) => {
        console.error('[api] Error disconnecting Prisma client:', disconnectErr);
      })
      .finally(() => {
        clearTimeout(forceExitTimer);
        if (err) {
          console.error('[api] Error while closing HTTP server:', err);
          process.exit(1);
        }
        console.log('[api] HTTP server closed.');
        process.exit(exitCode);
      });
  });
}

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));

process.on('unhandledRejection', (reason) => {
  console.error('[api] Unhandled promise rejection:', reason);
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  console.error('[api] Uncaught exception:', error);
  shutdown('uncaughtException', 1);
});
