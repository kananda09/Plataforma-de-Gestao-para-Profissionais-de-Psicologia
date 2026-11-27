import { createApp } from './app';
import { settings } from './db';

try {
  const config = settings();
  const { app, pool } = createApp(config);
  const server = app.listen(config.PORT, config.HOST, () => {
    console.log(`AuraPsi ouvindo em ${config.HOST}:${config.PORT}`);
  });
  const shutdown = () => server.close(() => { void pool.end(); });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch {
  console.error('Configuração inválida. Confira as variáveis em backend/.env.example.');
  process.exitCode = 1;
}
