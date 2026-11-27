import { Router } from 'express';
import { z } from 'zod';
import { actor, allow, audit, type Actor, type Auth } from './auth';
import { first, insert, update, type Database, type Executor, type Param } from './db';
import { active, conflict, date, filters, forbidden, id, invalid, missing, page, param, search, text } from './http';
import { client, professional } from './registry';

const address = z.object({
  tipo: z.enum(['RESIDENCIAL', 'COMERCIAL', 'CONSULTORIO', 'OUTRO']).optional(),
  cep: z.string().regex(/^\d{5}-?\d{3}$/).nullable().optional(),
  logradouro: text(150), numero: text(20).nullable().optional(),
  complemento: text(100).nullable().optional(), bairro: text(100).nullable().optional(),
  cidade: text(100), uf: z.enum(['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG',
    'PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'])
}).strict();
const owners = { usuario_id: id.optional(), cliente_id: id.optional() };
const catalogStatus = z.enum(['ativo', 'inativo']);
const catalog = z.object({ nome: text(120), codigo_ans: text(30).nullable().optional(),
  telefone_contato: text(30).nullable().optional(), situacao: catalogStatus.optional() }).strict();
const professionalPlan = z.object({
  aceito_desde: date, aceito_ate: date.nullable().optional(), situacao: active.optional()
}).strict();
const clientPlan = z.object({
  numero_carteira: text(60).nullable().optional(), valido_ate: date.nullable().optional(), situacao: active.optional()
}).strict();

function ownerKey(owner: { usuario_id?: string | null; cliente_id?: string | null }) {
  if (Boolean(owner.usuario_id) === Boolean(owner.cliente_id)) invalid('Informe exatamente um proprietário.');
  return owner.usuario_id ? 'usuario_id' : 'cliente_id';
}

async function addressAccess(db: Executor, user: Actor,
  owner: { usuario_id?: string | null; cliente_id?: string | null }, editing = false) {
  const key = ownerKey(owner);
  if (key === 'cliente_id') {
    if (editing && user.perfil === 'psicologo') forbidden();
    await client(db, user, owner.cliente_id!);
  } else {
    if (user.perfil !== 'administrador' && owner.usuario_id !== user.id) missing();
    if (!await first(db, 'SELECT id FROM USUARIOS WHERE id=CAST(? AS UNSIGNED)', [owner.usuario_id!])) missing();
  }
  return key;
}

async function plan(db: Executor, key: string) {
  return await first(db, 'SELECT id, nome, codigo_ans, telefone_contato, situacao FROM PLANOS_SAUDE WHERE id=CAST(? AS UNSIGNED)',
    [key]) ?? missing();
}

export function coverage(pool: Database, auth: Auth) {
  const router = Router();
  router.get('/enderecos', async (req, res) => {
    const f = filters(req, owners);
    const key = await addressAccess(pool, actor(res), f);
    res.json(await page(pool, f, 'FROM ENDERECOS', '*', [`${key}=CAST(? AS UNSIGNED)`], [f[key]!], 'id'));
  });
  router.post('/enderecos', async (req, res) => {
    const { usuario_id, cliente_id, ...input } = address.extend(owners).parse(req.body);
    res.status(201).json(await auth.write(req, async (db, user) => {
      await addressAccess(db, user, { usuario_id, cliente_id }, true);
      const key = await insert(db, 'ENDERECOS', { ...input, usuario_id: usuario_id ?? null, cliente_id: cliente_id ?? null });
      await audit(db, user.id, 'CRIAR', 'ENDERECO', key);
      return first(db, 'SELECT * FROM ENDERECOS WHERE id=CAST(? AS UNSIGNED)', [key]);
    }));
  });
  router.patch('/enderecos/:id', async (req, res) => {
    const key = param(req), input = address.partial().parse(req.body);
    res.json(await auth.write(req, async (db, user) => {
      const current = await first(db, 'SELECT * FROM ENDERECOS WHERE id=CAST(? AS UNSIGNED)', [key]);
      if (!current) missing();
      await addressAccess(db, user, current, true);
      await update(db, 'ENDERECOS', key, input);
      await audit(db, user.id, 'EDITAR', 'ENDERECO', key);
      return first(db, 'SELECT * FROM ENDERECOS WHERE id=CAST(? AS UNSIGNED)', [key]);
    }));
  });
  router.get('/planos-saude', async (req, res) => {
    const f = filters(req, { q: text(120).optional(), situacao: catalogStatus.optional() });
    const where: string[] = [], values: Param[] = [];
    search(where, values, f.q, 'nome');
    if (f.situacao) { where.push('situacao=?'); values.push(f.situacao); }
    res.json(await page(pool, f, 'FROM PLANOS_SAUDE', 'id, nome, codigo_ans, telefone_contato, situacao',
      where, values, 'nome, id'));
  });
  router.post('/planos-saude', async (req, res) => {
    const input = catalog.parse(req.body);
    res.status(201).json(await auth.write(req, async (db, user) => {
      allow(user, 'administrador');
      const key = await insert(db, 'PLANOS_SAUDE', input);
      await audit(db, user.id, 'CRIAR', 'PLANO_SAUDE', key);
      return plan(db, key);
    }));
  });
  router.patch('/planos-saude/:id', async (req, res) => {
    const key = param(req), input = catalog.partial().parse(req.body);
    res.json(await auth.write(req, async (db, user) => {
      allow(user, 'administrador');
      await plan(db, key);
      await update(db, 'PLANOS_SAUDE', key, input);
      await audit(db, user.id, 'EDITAR', 'PLANO_SAUDE', key);
      return plan(db, key);
    }));
  });

  for (const config of [
    { route: 'psicologos', table: 'PSICOLOGO_PLANOS', key: 'psicologo_id', schema: professionalPlan,
      lookup: professional, canEdit: ['administrador', 'psicologo'] as const },
    { route: 'clientes', table: 'CLIENTE_PLANOS', key: 'cliente_id', schema: clientPlan,
      lookup: client, canEdit: ['administrador', 'atendente'] as const }
  ]) {
    const { route, table, key, schema, lookup, canEdit } = config;
    const prefix = `/${route}/:id/planos`;
    const fields = 'a.*, p.nome AS plano, p.situacao AS plano_situacao';
    const from = `FROM ${table} a JOIN PLANOS_SAUDE p ON p.id=a.plano_saude_id`;
    const getAssociation = async (db: Executor, owner: string, association: string) =>
      await first(db, `SELECT ${fields} ${from} WHERE a.${key}=CAST(? AS UNSIGNED) AND a.id=CAST(? AS UNSIGNED)`, [owner, association]) ?? missing();
    const checkDates = (start: string | null | undefined, end: string | null | undefined) => {
      if (start && end && end < start) invalid('O fim da vigência deve ser igual ou posterior ao início.');
    };

    router.get(prefix, async (req, res) => {
      const owner = param(req), f = filters(req, { situacao: active.optional() });
      await lookup(pool, actor(res), owner);
      const where = [`a.${key}=CAST(? AS UNSIGNED)`], values: Param[] = [owner];
      if (f.situacao) { where.push('a.situacao=?'); values.push(f.situacao); }
      res.json(await page(pool, f, from, fields, where, values, 'p.nome, a.id'));
    });
    router.post(prefix, async (req, res) => {
      const owner = param(req), input = schema.extend({ plano_saude_id: id }).parse(req.body);
      res.status(201).json(await auth.write(req, async (db, user) => {
        allow(user, ...canEdit);
        const ownerData = await lookup(db, user, owner);
        if (ownerData.situacao !== 'ATIVO' || (await plan(db, input.plano_saude_id)).situacao !== 'ativo')
          conflict('O titular e o plano precisam estar ativos.');
        if ('aceito_desde' in input) checkDates(input.aceito_desde, input.aceito_ate);
        const association = await insert(db, table, { ...input, [key]: owner });
        await audit(db, user.id, 'CRIAR', table, association);
        return getAssociation(db, owner, association);
      }));
    });
    router.patch(`${prefix}/:associacaoId`, async (req, res) => {
      const owner = param(req), association = param(req, 'associacaoId'), input = schema.partial().parse(req.body);
      res.json(await auth.write(req, async (db, user) => {
        allow(user, ...canEdit);
        const ownerData = await lookup(db, user, owner);
        const current = await getAssociation(db, owner, association);
        if (input.situacao === 'ATIVO' && (current.plano_situacao !== 'ativo' || ownerData.situacao !== 'ATIVO'))
          conflict('O titular e o plano precisam estar ativos.');
        if (route === 'psicologos') {
          const dates = input as Partial<z.infer<typeof professionalPlan>>;
          checkDates(dates.aceito_desde ?? current.aceito_desde,
            dates.aceito_ate === undefined ? current.aceito_ate : dates.aceito_ate);
        }
        await update(db, table, association, input);
        await audit(db, user.id, 'EDITAR', table, association);
        return getAssociation(db, owner, association);
      }));
    });
  }
  return router;
}
