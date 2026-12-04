import { createApp } from './bootstrap';
import { environment } from './config/environment';

process.on('unhandledRejection', (reason) => {
  const name = reason instanceof Error ? reason.name : typeof reason;
  process.stderr.write(`[api] Unhandled promise rejection (${name})\n`);
});

process.on('uncaughtException', (error) => {
  process.stderr.write(`[api] Uncaught exception (${error.name})\n`);
  process.exit(1);
});

void createApp()
  .then(async (app) => {
    const server = await app.listen(environment().PORT, '0.0.0.0');
    server.keepAliveTimeout = 65000;
    server.headersTimeout = 66000;
  })
  .then(() => process.stdout.write('Motion API listening\n'))
  .catch((error: unknown) => {
    const label = error instanceof Error ? error.message : 'unknown error';
    process.stderr.write(
      `Motion API startup failed (${label}); verify configuration and database\n`,
    );
    process.exitCode = 1;
  });
