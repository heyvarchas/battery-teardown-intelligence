import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './db/prisma.js';
import { logger } from './observability/logger.js';

const app = createApp();

const server = app.listen(env.port, () => {
  logger.info('api.server.started', {
    port: env.port,
    nodeEnv: env.nodeEnv,
    corsOriginsCount: env.corsOrigins.length,
    cookieSecure: env.cookieSecure,
    allowPublicRegistration: env.allowPublicRegistration,
  });
});

let isShuttingDown = false;

function shutdown(signal: string, exitCode = 0): void {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info('api.server.shutdown_initiated', { signal });

  const forceExitTimer = setTimeout(() => {
    logger.error('api.server.shutdown_timeout', { signal });
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  if (typeof server.closeIdleConnections === 'function') {
    server.closeIdleConnections();
  }

  server.close((err) => {
    void prisma
      .$disconnect()
      .catch((disconnectErr) => {
        logger.error('api.prisma.disconnect_failed', { error: disconnectErr });
      })
      .finally(() => {
        clearTimeout(forceExitTimer);
        if (err) {
          logger.error('api.server.close_failed', { error: err });
          process.exit(1);
        }
        logger.info('api.server.closed', { exitCode });
        process.exit(exitCode);
      });
  });
}

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));

process.on('unhandledRejection', (reason) => {
  logger.error('api.process.unhandled_rejection', { error: reason });
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  logger.error('api.process.uncaught_exception', { error });
  shutdown('uncaughtException', 1);
});
