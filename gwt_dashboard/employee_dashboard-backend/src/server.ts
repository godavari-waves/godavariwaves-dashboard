import http from 'http';
import app from './app';
import envConfig from './config/env.config';
import { initializeDatabase } from './database';
import { initSocketServer } from './config/socket.config';
import registerSocketHandlers from './socket';
import { logger } from './utils/logger.util';
import initAllCronJobs from './cron';

const startServer = async () => {
  let ready = false;
  const httpServer = http.createServer((req, res) => {
    if (!ready) {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '5' });
      res.end(JSON.stringify({ success: false, message: 'The API is initializing.' }));
      return;
    }
    app(req, res);
  });

  try {
    await new Promise<void>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen({
        port: envConfig.port,
        host: envConfig.nodeEnv === 'production' ? '0.0.0.0' : undefined,
      }, () => {
        httpServer.off('error', reject);
        resolve();
      });
    });
    logger.info(`HTTP port ${envConfig.port} open. Initializing database.`);

    await initializeDatabase();
    initAllCronJobs();

    const io = initSocketServer(httpServer);
    registerSocketHandlers(io);

    ready = true;
    logger.info(`Godavari Wave EMS Backend ready on port ${envConfig.port}`);
  } catch (error) {
    logger.error('Failed to start backend server:', error);
    process.exit(1);
  }
};

startServer();
