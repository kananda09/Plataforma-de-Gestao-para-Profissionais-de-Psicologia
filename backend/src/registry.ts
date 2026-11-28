import bcrypt from 'bcryptjs';
import type { PoolConnection } from 'mysql2/promise';
import { Router } from 'express';
import { z } from 'zod';
import { actor, allow, audit, roles, type Actor, type Auth } from './auth';
import { first, insert, rows, update, type Database, type Executor, type Param } from './db';
import { accountStatus, active, conflict, date, email, filters, id, invalid, missing, page, param, password, search, text, today } from './http';

const users = 'FROM USUARIOS u JOIN PERFIS pf ON pf.id=u.perfil_id';
const userFields = 'u.id, u.nome, u.email, u.situacao, pf.nome AS perfil';
const psychologists = 'FROM PSICOLOGOS p JOIN USUARIOS u ON u.id=p.usuario_id';
const professionalFields = 'p.id, p.usuario_id, p.numero_crp, p.area_atuacao, p.telefone, u.nome, u.email, u.situacao';
const clientFields = 'c.id, c.nome, c.email, c.telefone, c.data_nascimento, c.situacao';
export const links = `FROM VINCULOS_PSICOLOGO_CLIENTE v JOIN CLIENTES c ON c.id=v.cliente_id
  JOIN PSICOLOGOS p ON p.id=v.psicologo_id JOIN USUARIOS u ON u.id=p.usuario_id`;
const linkFields = `v.id, v.psicologo_id, v.cliente_id, v.iniciado_em, v.encerrado_em, v.situacao,
  c.nome AS cliente, u.nome AS psicologo`;
const linkedClient = `EXISTS (SELECT 1 FROM VINCULOS_PSICOLOGO_CLIENTE v
  WHERE v.cliente_id=c.id AND v.psicologo_id=CAST(? AS UNSIGNED) AND v.situacao='ATIVO')`;
const phrase = { q: text(120).optional() };
const editableAccount = z.object({ nome: text(120), email }).strict();
const accountInput = editableAccount.extend({ senha: password, perfil: roles });
const statusInput = z.object({ situacao: accountStatus }).strict();
// Na edição, todos os campos são opcionais, mas precisa vir pelo menos um.
const accountEdit = z.object({ nome: text(120).optional(), email: email.optional(), perfil: roles.optional() })
  .strict().refine(dados => Object.keys(dados).length > 0, 'Informe ao menos um campo.');
const clinicalProfile = z.object({
  numero_crp: text(30).nullable().optional(),
  area_atuacao: text(120).nullable().optional(),
  telefone: text(30).nullable().optional()
}).strict();
const professionalInput = z.union([
  clinicalProfile.extend({ usuario_id: id }),
  clinicalProfile.extend(editableAccount.shape).extend({ senha: password })
]);
const clientInput = z.object({
  nome: text(120), email: email.nullable().optional(),
  telefone: text(30).nullable().optional(),
  data_nascimento: date.refine(value => value <= today()).nullable().optional()
}).strict();
const linkInput = z.object({ psicologo_id: id, cliente_id: id, iniciado_em: date.optional() }).strict();

export async function professional(db: Executor, user: Actor, key: string) {
  if (user.perfil === 'psicologo' && user.psicologo_id !== key) return missing();
  const fields = user.perfil === 'atendente' ? 'p.id, u.nome, u.situacao, p.area_atuacao' : professionalFields;
  return await first(db, `SELECT ${fields} ${psychologists} WHERE p.id=CAST(? AS UNSIGNED)`, [key]) ?? missing();
}

export async function client(db: Executor, user: Actor, key: string) {
  const scoped = user.perfil === 'psicologo';
  return await first(db, `SELECT ${clientFields} FROM CLIENTES c WHERE c.id=CAST(? AS UNSIGNED)${scoped ? ` AND ${linkedClient}` : ''}`,
    scoped ? [key, user.psicologo_id] : [key]) ?? missing();
}

export async function link(db: Executor, user: Actor, key: string) {
  const scoped = user.perfil === 'psicologo';
  return await first(db, `SELECT ${linkFields}, c.situacao AS cliente_situacao, u.situacao AS psicologo_situacao
    ${links} WHERE v.id=CAST(? AS UNSIGNED)${scoped ? ' AND v.psicologo_id=CAST(? AS UNSIGNED)' : ''}`,
  scoped ? [key, user.psicologo_id] : [key]) ?? missing();
}

export function requireActiveLink(value: Awaited<ReturnType<typeof link>>) {
  if (value.situacao !== 'ATIVO' || value.cliente_situacao !== 'ATIVO' || value.psicologo_situacao !== 'ATIVO')
    conflict('Vínculo, cliente e psicólogo precisam estar ativos.');
}

export function registry(pool: Database, auth: Auth) {
  const router = Router();

  async function createAccount(db: PoolConnection,
    user: Actor, input: z.infer<typeof accountInput>, hash: string) {
    const profile = await first(db, 'SELECT id FROM PERFIS WHERE nome=?', [input.perfil]);
    if (!profile) invalid('Perfil indisponível.');
    const key = await insert(db, 'USUARIOS', { nome: input.nome, email: input.email, perfil_id: profile.id, senha_hash: hash });
    await audit(db, user.id, 'CRIAR', 'USUARIO', key);
    return key;
  }

  async function setStatus(db: PoolConnection,
    user: Actor, key: string, situacao: z.infer<typeof accountStatus>) {
    const current = await first(db, `SELECT ${userFields} ${users} WHERE u.id=CAST(? AS UNSIGNED)`, [key]);
    if (!current) missing();
    if (current.situacao === situacao) return;
    if (key === user.id && situacao !== 'ATIVO') conflict('Você não pode desativar sua própria conta.');
    if (current.perfil === 'administrador' && situacao !== 'ATIVO' && !await first(db,
      `SELECT u.id ${users} WHERE pf.nome='administrador' AND u.situacao='ATIVO' AND u.id<>CAST(? AS UNSIGNED) LIMIT 1`, [key]))
      conflict('Mantenha pelo menos um administrador ativo.');
    await update(db, 'USUARIOS', key, { situacao });
    await db.execute('DELETE FROM SESSOES WHERE usuario_id=CAST(? AS UNSIGNED)', [key]);
    await audit(db, user.id, 'ALTERAR_SITUACAO', 'USUARIO', key);
  }

  // Edita nome, e-mail e perfil de um usuário (só o administrador chega aqui).
  async function editAccount(db: PoolConnection,
    user: Actor, key: string, input: z.infer<typeof accountEdit>) {
    const current = await first(db, `SELECT ${userFields} ${users} WHERE u.id=CAST(? AS UNSIGNED)`, [key]);
    if (!current) missing();
    const fields: Record<string, Param> = {};
    if (input.nome !== undefined) fields.nome = input.nome;
    if (input.email !== undefined) fields.email = input.email;

    const trocouPerfil = input.perfil !== undefined && input.perfil !== current.perfil;
    if (trocouPerfil) {
      // Ninguém mexe no próprio perfil, para ninguém se dar mais permissão.
      if (key === user.id) conflict('Você não pode alterar o seu próprio perfil.');
      // Quem já tem cadastro de psicólogo não pode virar outro perfil, senão os vínculos ficam soltos.
      if (await first(db, 'SELECT id FROM PSICOLOGOS WHERE usuario_id=CAST(? AS UNSIGNED)', [key]))
        conflict('Este usuário tem cadastro de psicólogo e não pode trocar de perfil.');
      // Sempre precisa sobrar um administrador ativo.
      if (current.perfil === 'administrador' && current.situacao === 'ATIVO' && !await first(db,
        `SELECT u.id ${users} WHERE pf.nome='administrador' AND u.situacao='ATIVO' AND u.id<>CAST(? AS UNSIGNED) LIMIT 1`, [key]))
        conflict('Mantenha pelo menos um administrador ativo.');
      const profile = await first(db, 'SELECT id FROM PERFIS WHERE nome=?', [input.perfil!]);
      if (!profile) invalid('Perfil indisponível.');
      fields.perfil_id = profile.id!;
    }

    await update(db, 'USUARIOS', key, fields);
    // Com o perfil novo, a pessoa precisa entrar de novo.
    if (trocouPerfil) await db.execute('DELETE FROM SESSOES WHERE usuario_id=CAST(? AS UNSIGNED)', [key]);
    await audit(db, user.id, 'EDITAR', 'USUARIO', key);
  }

  router.get('/perfis', async (_req, res) => {
    allow(actor(res), 'administrador');
    res.json(await rows(pool, `SELECT id, nome, descricao FROM PERFIS
      WHERE nome IN ('administrador','psicologo','atendente') ORDER BY nome`));
  });
  router.get('/usuarios', async (req, res) => {
    allow(actor(res), 'administrador');
    const f = filters(req, { ...phrase, situacao: accountStatus.optional(), perfil: roles.optional() });
    const where: string[] = [], values: Param[] = [];
    search(where, values, f.q, 'u.nome', 'u.email');
    if (f.situacao) { where.push('u.situacao=?'); values.push(f.situacao); }
    if (f.perfil) { where.push('pf.nome=?'); values.push(f.perfil); }
    res.json(await page(pool, f, `${users} LEFT JOIN PSICOLOGOS p ON p.usuario_id=u.id`,
      `${userFields}, p.id AS psicologo_id`, where, values, 'u.nome, u.id'));
  });
  router.post('/usuarios', async (req, res) => {
    allow(actor(res), 'administrador');
    const input = accountInput.parse(req.body);
    const hash = await bcrypt.hash(input.senha, 12);
    const result = await auth.write(req, async (db, user) => {
      allow(user, 'administrador');
      const key = await createAccount(db, user, input, hash);
      return first(db, `SELECT ${userFields} ${users} WHERE u.id=CAST(? AS UNSIGNED)`, [key]);
    });
    res.status(201).json(result);
  });
  router.patch('/usuarios/:id', async (req, res) => {
    const key = param(req), input = accountEdit.parse(req.body);
    const result = await auth.write(req, async (db, user) => {
      allow(user, 'administrador');
      await editAccount(db, user, key, input);
      return first(db, `SELECT ${userFields} ${users} WHERE u.id=CAST(? AS UNSIGNED)`, [key]);
    });
    res.json(result);
  });
  router.patch('/usuarios/:id/situacao', async (req, res) => {
    const key = param(req), { situacao } = statusInput.parse(req.body);
    await auth.write(req, async (db, user) => {
      allow(user, 'administrador');
      await setStatus(db, user, key, situacao);
    });
    res.status(204).end();
  });

  router.get('/psicologos', async (req, res) => {
    const user = actor(res), f = filters(req, { ...phrase, situacao: accountStatus.optional() });
    const where: string[] = [], values: Param[] = [];
    if (user.perfil === 'psicologo') { where.push('p.id=CAST(? AS UNSIGNED)'); values.push(user.psicologo_id); }
    if (f.situacao) { where.push('u.situacao=?'); values.push(f.situacao); }
    const fields = user.perfil === 'atendente' ? 'p.id, u.nome, u.situacao, p.area_atuacao' : professionalFields;
    search(where, values, f.q, 'u.nome', 'p.area_atuacao');
    res.json(await page(pool, f, psychologists, fields, where, values, 'u.nome, p.id'));
  });
  router.get('/psicologos/:id', async (req, res) => res.json(await professional(pool, actor(res), param(req))));
  router.post('/psicologos', async (req, res) => {
    allow(actor(res), 'administrador');
    const input = professionalInput.parse(req.body);
    const hash = 'senha' in input ? await bcrypt.hash(input.senha, 12) : undefined;
    const result = await auth.write(req, async (db, user) => {
      allow(user, 'administrador');
      let accountId;
      if ('usuario_id' in input) {
        const owner = await first(db, `SELECT ${userFields} ${users} WHERE u.id=CAST(? AS UNSIGNED)`, [input.usuario_id]);
        if (!owner) missing();
        if (owner.perfil !== 'psicologo' || owner.situacao !== 'ATIVO') conflict('Selecione uma conta ativa de psicólogo.');
        accountId = input.usuario_id;
      } else {
        accountId = await createAccount(db, user, { ...input, perfil: 'psicologo' }, hash!);
      }
      const key = await insert(db, 'PSICOLOGOS', { usuario_id: accountId, numero_crp: input.numero_crp ?? null,
        telefone: input.telefone ?? null, area_atuacao: input.area_atuacao ?? null });
      await audit(db, user.id, 'CRIAR', 'PSICOLOGO', key);
      return professional(db, user, key);
    });
    res.status(201).json(result);
  });
  router.patch('/psicologos/:id', async (req, res) => {
    const key = param(req);
    res.json(await auth.write(req, async (db, user) => {
      allow(user, 'administrador', 'psicologo');
      const current = await professional(db, user, key);
      const input = user.perfil === 'administrador'
        ? clinicalProfile.extend(editableAccount.partial().shape).parse(req.body)
        : clinicalProfile.omit({ numero_crp: true }).parse(req.body);
      const { nome, email: address, ...profile } = input as z.infer<typeof clinicalProfile> & Partial<z.infer<typeof editableAccount>>;
      if (nome !== undefined || address !== undefined)
        await update(db, 'USUARIOS', current.usuario_id!, { ...(nome === undefined ? {} : { nome }),
          ...(address === undefined ? {} : { email: address }) });
      await update(db, 'PSICOLOGOS', key, profile);
      await audit(db, user.id, 'EDITAR', 'PSICOLOGO', key);
      return professional(db, user, key);
    }));
  });
  router.patch('/psicologos/:id/situacao', async (req, res) => {
    const key = param(req), { situacao } = statusInput.parse(req.body);
    await auth.write(req, async (db, user) => {
      allow(user, 'administrador');
      await setStatus(db, user, (await professional(db, user, key)).usuario_id!, situacao);
    });
    res.status(204).end();
  });

  router.get('/clientes', async (req, res) => {
    const user = actor(res), f = filters(req, { ...phrase, situacao: active.optional() });
    const where: string[] = [], values: Param[] = [];
    if (user.perfil === 'psicologo') { where.push(linkedClient); values.push(user.psicologo_id); }
    if (f.situacao) { where.push('c.situacao=?'); values.push(f.situacao); }
    search(where, values, f.q, 'c.nome');
    res.json(await page(pool, f, 'FROM CLIENTES c', clientFields, where, values, 'c.nome, c.id'));
  });
  router.get('/clientes/:id', async (req, res) => res.json(await client(pool, actor(res), param(req))));
  router.post('/clientes', async (req, res) => {
    const input = clientInput.parse(req.body);
    res.status(201).json(await auth.write(req, async (db, user) => {
      allow(user, 'administrador', 'atendente');
      const key = await insert(db, 'CLIENTES', input);
      await audit(db, user.id, 'CRIAR', 'CLIENTE', key);
      return client(db, user, key);
    }));
  });
  router.patch('/clientes/:id', async (req, res) => {
    const key = param(req), input = clientInput.partial().parse(req.body);
    res.json(await auth.write(req, async (db, user) => {
      allow(user, 'administrador', 'atendente');
      await client(db, user, key);
      await update(db, 'CLIENTES', key, input);
      await audit(db, user.id, 'EDITAR', 'CLIENTE', key);
      return client(db, user, key);
    }));
  });
  router.patch('/clientes/:id/situacao', async (req, res) => {
    const key = param(req), input = z.object({ situacao: active }).strict().parse(req.body);
    await auth.write(req, async (db, user) => {
      allow(user, 'administrador');
      await client(db, user, key);
      await update(db, 'CLIENTES', key, input);
      await audit(db, user.id, 'ALTERAR_SITUACAO', 'CLIENTE', key);
    });
    res.status(204).end();
  });

  router.get('/vinculos', async (req, res) => {
    const user = actor(res), f = filters(req, { ...phrase, situacao: active.optional(),
      psicologo_id: id.optional(), cliente_id: id.optional() });
    const where: string[] = [], values: Param[] = [];
    if (user.perfil === 'psicologo') { where.push('v.psicologo_id=CAST(? AS UNSIGNED)'); values.push(user.psicologo_id); }
    for (const key of ['situacao', 'psicologo_id', 'cliente_id'] as const) {
      if (f[key]) { where.push(`v.${key}=${key !== 'situacao' ? 'CAST(? AS UNSIGNED)' : '?'}`); values.push(f[key]); }
    }
    search(where, values, f.q, 'c.nome', 'u.nome');
    res.json(await page(pool, f, links, linkFields, where, values, 'c.nome, u.nome, v.id'));
  });
  router.post('/vinculos', async (req, res) => {
    const input = linkInput.parse(req.body), iniciado_em = input.iniciado_em ?? today();
    if (iniciado_em > today()) invalid('O início do vínculo deve ser hoje ou anterior.');
    res.status(201).json(await auth.write(req, async (db, user) => {
      allow(user, 'administrador');
      const p = await professional(db, user, input.psicologo_id), c = await client(db, user, input.cliente_id);
      if (p.situacao !== 'ATIVO' || c.situacao !== 'ATIVO') conflict('Cliente e psicólogo precisam estar ativos.');
      if (await first(db, `SELECT id FROM VINCULOS_PSICOLOGO_CLIENTE
        WHERE psicologo_id=CAST(? AS UNSIGNED) AND cliente_id=CAST(? AS UNSIGNED) AND situacao='ATIVO'`, [p.id, c.id]))
        conflict('Já existe um vínculo ativo para este par.');
      const key = await insert(db, 'VINCULOS_PSICOLOGO_CLIENTE', { ...input, iniciado_em });
      await audit(db, user.id, 'CRIAR', 'VINCULO', key);
      return link(db, user, key);
    }));
  });
  router.patch('/vinculos/:id/encerrar', async (req, res) => {
    const key = param(req);
    z.object({}).strict().parse(req.body ?? {});
    await auth.write(req, async (db, user) => {
      allow(user, 'administrador');
      const current = await link(db, user, key);
      if (current.situacao !== 'ATIVO') conflict('O vínculo já foi encerrado.');
      if (current.iniciado_em! > today()) conflict('O vínculo ainda não iniciou.');
      await update(db, 'VINCULOS_PSICOLOGO_CLIENTE', key, { situacao: 'INATIVO', encerrado_em: today() });
      await audit(db, user.id, 'ENCERRAR', 'VINCULO', key);
    });
    res.status(204).end();
  });
  return router;
}
