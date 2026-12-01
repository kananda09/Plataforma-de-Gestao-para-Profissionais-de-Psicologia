import { createApp } from './app';
import { settings } from './db';

let app!: ReturnType<typeof createApp>['app'];

try {
  const config = settings();
  const created = createApp(config);
  app = created.app;

  if (!process.env.VERCEL) {
    const server = app.listen(config.PORT, config.HOST, () => {
      console.log(`AuraPsi ouvindo em ${config.HOST}:${config.PORT}`);
    });
    const shutdown = () => server.close(() => { void created.pool.end(); });
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }
} catch (error) {
  console.error('Configuração inválida. Confira as variáveis em backend/.env.example.', error);
  if (process.env.VERCEL) {
    throw error;
  }
  process.exitCode = 1;
}

export default app;
