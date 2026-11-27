import bcrypt from 'bcryptjs';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { first, transaction, type Config, type Database, type Executor } from './db';
import { email, forbidden, invalid, unauthorized } from './http';
import type { PoolConnection } from 'mysql2/promise';

export const roles = z.enum(['administrador', 'psicologo', 'atendente']);
type Role = z.infer<typeof roles>;
export type Actor = {
  id: string; nome: string; email: string; perfil: Role; situacao: 'ATIVO'; psicologo_id: string | null;
};
const lifetime = 8 * 3600;
const dummyHash = bcrypt.hashSync(randomBytes(24).toString('hex'), 12);
const tokenFormat = /^[a-f0-9]{64}$/;
const account = `FROM USUARIOS u JOIN PERFIS pf ON pf.id = u.perfil_id
  LEFT JOIN PSICOLOGOS p ON p.usuario_id = u.id`;
const publicFields = 'u.id, u.nome, u.email, u.situacao, pf.nome AS perfil, p.id AS psicologo_id';

export function actor(res: Response): Actor { return res.locals.actor; }

export function allow(user: Actor, ...profiles: Role[]) {
  if (!profiles.includes(user.perfil)) forbidden();
}

export async function audit(db: PoolConnection, user: string, acao: string, tipo: string, id: string | null) {
  await db.execute('INSERT INTO REGISTROS_ACOES (usuario_id, acao, tipo_registro, registro_id) VALUES (?, ?, ?, ?)',
    [user, acao, tipo, id]);
}

// Todos os escritores da API obtêm o mesmo lock primeiro. Isso ordena alterações
// que cruzam cadastros, vínculos, convênios, agenda e prontuários.
export async function lockWrites(db: PoolConnection) {
  if (!await first(db, "SELECT id FROM PERFIS WHERE nome = 'administrador' FOR UPDATE"))
    throw new Error('Perfil administrativo indisponível.');
}

export function auth(pool: Database, config: Config) {
  const secure = config.NODE_ENV === 'production';
  const cookie = secure ? '__Host-aurapsi' : 'aurapsi';
  const options = { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' };
  const digest = (purpose: string, token: string) =>
    createHmac('sha256', config.SESSION_SECRET).update(`${purpose}:${token}`).digest('hex');

  function getToken(req: Request) {
    const value = req.headers.cookie?.split(';').map(part => part.trim())
      .find(part => part.startsWith(`${cookie}=`))?.slice(cookie.length + 1);
    return value && tokenFormat.test(value) ? value : undefined;
  }

  async function session(db: Executor, token: string | undefined) {
    if (!token) return unauthorized();
    const user = await first(db, `SELECT ${publicFields} ${account}
      JOIN SESSOES s ON s.usuario_id = u.id WHERE s.token_hash = ? AND
      s.expira_em > UTC_TIMESTAMP() AND u.situacao = 'ATIVO'`, [digest('session', token)]);
    if (!user || !roles.safeParse(user.perfil).success) return unauthorized();
    return user as Actor;
  }

  const authenticate: RequestHandler = async (req, res, next) => {
    const token = getToken(req);
    res.locals.actor = await session(pool, token);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const given = req.get('x-csrf-token');
      if (!given || !tokenFormat.test(given) ||
          !timingSafeEqual(Buffer.from(given), Buffer.from(digest('csrf', token!)))) forbidden();
    }
    next();
  };

  function write<T>(req: Request, work: (db: PoolConnection, user: Actor) => Promise<T>) {
    return transaction(pool, async db => {
      await lockWrites(db);
      const user = await session(db, getToken(req));
      return work(db, user);
    });
  }

  const router = Router();
  router.post('/login', rateLimit({
    windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { erro: { codigo: 'LIMITE_LOGIN', mensagem: 'Tente novamente mais tarde.' } }
  }), async (req, res) => {
    if (!req.is('application/json')) invalid();
    if (secure && !req.secure) forbidden();
    const origin = req.get('origin');
    if (req.get('sec-fetch-site') === 'cross-site' || (origin && origin !== `${req.protocol}://${req.get('host')}`)) forbidden();
    const input = z.object({ email, senha: z.string().min(1).max(1000) }).strict().parse(req.body);
    // Preserve espaços na senha, inclusive para hashes de contas antigas.
    const senha = input.senha;
    if (Buffer.byteLength(senha) > 72) unauthorized('Credenciais inválidas.');
    const candidate = await first(pool, `SELECT ${publicFields}, u.senha_hash ${account} WHERE u.email = ?`, [input.email]);
    const matches = await bcrypt.compare(senha, candidate?.senha_hash ?? dummyHash);
    if (!candidate || !matches || candidate.situacao !== 'ATIVO' || !roles.safeParse(candidate.perfil).success)
      return unauthorized('Credenciais inválidas.');
    const token = randomBytes(32).toString('hex');
    const old = getToken(req);
    const user = await transaction(pool, async db => {
      await lockWrites(db);
      const current = await first(db, `SELECT ${publicFields} ${account}
        WHERE u.id = CAST(? AS UNSIGNED) AND u.situacao = 'ATIVO' AND BINARY u.senha_hash = ?`,
      [candidate.id, candidate.senha_hash]);
      if (!current || !roles.safeParse(current.perfil).success) return unauthorized('Credenciais inválidas.');
      await db.execute('DELETE FROM SESSOES WHERE expira_em <= UTC_TIMESTAMP() LIMIT 1000');
      if (old) await db.execute('DELETE FROM SESSOES WHERE token_hash = ?', [digest('session', old)]);
      await db.execute('INSERT INTO SESSOES VALUES (?, ?, TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP()))',
        [digest('session', token), current.id, lifetime]);
      await audit(db, current.id!, 'LOGIN', 'USUARIO', current.id);
      return current;
    });
    res.cookie(cookie, token, { ...options, maxAge: lifetime * 1000 });
    res.json({ ...user, csrf: digest('csrf', token) });
  });
  router.get('/me', authenticate, (req, res) => res.json({ ...actor(res), csrf: digest('csrf', getToken(req)!) }));
  router.post('/logout', authenticate, async (req, res) => {
    await write(req, async (db, user) => {
      await db.execute('DELETE FROM SESSOES WHERE token_hash = ?', [digest('session', getToken(req)!)]);
      await audit(db, user.id, 'LOGOUT', 'USUARIO', user.id);
    });
    res.clearCookie(cookie, options).status(204).end();
  });
  return { router, authenticate, write };
}
export type Auth = ReturnType<typeof auth>;
