import { Router } from 'express';
import { z } from 'zod';
import type { PoolConnection } from 'mysql2/promise';
import { actor, allow, audit, type Actor, type Auth } from './auth';
import { first, insert, rows, update, type Database, type Executor, type Param } from './db';
import { conflict, date, filters, id, invalid, localDateTime, missing, now, page, param, search, text } from './http';
import { link, requireActiveLink } from './registry';

const status = z.enum(['AGENDADO', 'CONFIRMADO', 'REALIZADO', 'CANCELADO', 'NAO_COMPARECEU']);
const appointment = z.object({
  inicio_em: localDateTime, fim_em: localDateTime,
  modalidade: z.enum(['PARTICULAR', 'CONVENIO']),
  formato_atendimento: z.enum(['PRESENCIAL', 'ONLINE']),
  cliente_plano_id: id.nullable().optional()
}).strict();
type Appointment = z.infer<typeof appointment>;
const agenda = `FROM ATENDIMENTOS a JOIN VINCULOS_PSICOLOGO_CLIENTE v ON v.id=a.vinculo_id
  JOIN CLIENTES c ON c.id=v.cliente_id JOIN PSICOLOGOS p ON p.id=v.psicologo_id
  JOIN USUARIOS u ON u.id=p.usuario_id`;
const fields = 'a.*, v.cliente_id, v.psicologo_id, c.nome AS cliente, u.nome AS psicologo';

function scope(user: Actor, where: string[], values: Param[]) {
  if (user.perfil === 'psicologo') { where.push('v.psicologo_id=CAST(? AS UNSIGNED)'); values.push(user.psicologo_id); }
}

async function getAppointment(db: Executor, user: Actor, key: string) {
  const where = ['a.id=CAST(? AS UNSIGNED)'], values: Param[] = [key];
  scope(user, where, values);
  return await first(db, `SELECT ${fields} ${agenda} WHERE ${where.join(' AND ')}`, values) ?? missing();
}

async function checkSlot(db: PoolConnection, user: Actor, linkId: string, value: Appointment, excluding: string | null) {
  const relation = await link(db, user, linkId);
  requireActiveLink(relation);
  if (value.inicio_em >= value.fim_em) invalid('O fim precisa ser posterior ao início.');
  if (value.inicio_em.slice(0,10) < relation.iniciado_em!) conflict('O horário antecede o vínculo.');
  const clientPlan = value.cliente_plano_id ?? null;
  if ((value.modalidade === 'CONVENIO') !== Boolean(clientPlan)) invalid('Informe um plano somente para convênio.');
  await first(db, 'SELECT id FROM PSICOLOGOS WHERE id=CAST(? AS UNSIGNED) FOR UPDATE', [relation.psicologo_id]);
  await first(db, 'SELECT id FROM CLIENTES WHERE id=CAST(? AS UNSIGNED) FOR UPDATE', [relation.cliente_id]);
  if (clientPlan) {
    const startDate = value.inicio_em.slice(0,10), endDate = value.fim_em.slice(0,10);
    const accepted = await first(db, `SELECT cp.id FROM CLIENTE_PLANOS cp
      JOIN PLANOS_SAUDE p ON p.id=cp.plano_saude_id
      JOIN PSICOLOGO_PLANOS pp ON pp.plano_saude_id=p.id
      WHERE cp.id=CAST(? AS UNSIGNED) AND cp.cliente_id=CAST(? AS UNSIGNED) AND cp.situacao='ATIVO' AND p.situacao='ativo'
      AND pp.psicologo_id=CAST(? AS UNSIGNED) AND pp.situacao='ATIVO' AND pp.aceito_desde<=?
      AND (cp.valido_ate IS NULL OR cp.valido_ate>=?)
      AND (pp.aceito_ate IS NULL OR pp.aceito_ate>=?)`,
    [clientPlan, relation.cliente_id, relation.psicologo_id, startDate, endDate, endDate]);
    if (!accepted) conflict('O convênio não está disponível para este atendimento.');
  }
  if (await first(db, `SELECT a.id ${agenda}
    WHERE (v.psicologo_id=CAST(? AS UNSIGNED) OR v.cliente_id=CAST(? AS UNSIGNED)) AND a.situacao<>'CANCELADO'
    AND a.inicio_em<? AND a.fim_em>? AND (? IS NULL OR a.id<>CAST(? AS UNSIGNED)) LIMIT 1`,
  [relation.psicologo_id, relation.cliente_id, value.fim_em, value.inicio_em, excluding, excluding]))
    conflict('O horário conflita com outro atendimento.');
  return { ...value, cliente_plano_id: clientPlan };
}

const transitions = {
  confirmar: { from: ['AGENDADO'], to: 'CONFIRMADO' },
  cancelar: { from: ['AGENDADO','CONFIRMADO'], to: 'CANCELADO' },
  realizar: { from: ['CONFIRMADO'], to: 'REALIZADO' },
  'nao-compareceu': { from: ['CONFIRMADO'], to: 'NAO_COMPARECEU' }
} as const;

export function schedule(pool: Database, auth: Auth) {
  const router = Router();
  router.get('/atendimentos', async (req, res) => {
    const f = filters(req, { q: text(120).optional(), situacao: status.optional(),
      vinculo_id: id.optional(), de: date.optional(), ate: date.optional() });
    if (f.de && f.ate && f.ate < f.de) invalid('Período inválido.');
    const where: string[] = [], values: Param[] = [];
    scope(actor(res), where, values);
    search(where, values, f.q, 'c.nome', 'u.nome');
    for (const key of ['situacao', 'vinculo_id'] as const) {
      if (f[key]) { where.push(`a.${key}=${key === 'vinculo_id' ? 'CAST(? AS UNSIGNED)' : '?'}`); values.push(f[key]); }
    }
    if (f.de) { where.push('a.inicio_em>=?'); values.push(`${f.de} 00:00:00`); }
    if (f.ate) { where.push('a.inicio_em<=?'); values.push(`${f.ate} 23:59:59`); }
    res.json(await page(pool, f, agenda, fields, where, values, 'a.inicio_em, a.id'));
  });
  router.get('/atendimentos/:id', async (req, res) => res.json(await getAppointment(pool, actor(res), param(req))));
  router.post('/atendimentos', async (req, res) => {
    const { vinculo_id, ...input } = appointment.extend({ vinculo_id: id }).parse(req.body);
    res.status(201).json(await auth.write(req, async (db, user) => {
      const slot = await checkSlot(db, user, vinculo_id, input, null);
      const key = await insert(db, 'ATENDIMENTOS', { ...slot, vinculo_id, criado_por_usuario_id: user.id });
      await audit(db, user.id, 'AGENDAR', 'ATENDIMENTO', key);
      return getAppointment(db, user, key);
    }));
  });
  router.patch('/atendimentos/:id', async (req, res) => {
    const key = param(req), input = appointment.partial().parse(req.body);
    res.json(await auth.write(req, async (db, user) => {
      const current = await getAppointment(db, user, key);
      if (current.situacao !== 'AGENDADO') conflict('Somente atendimentos agendados podem ser editados.');
      const merged = appointment.parse({ inicio_em: current.inicio_em, fim_em: current.fim_em,
        modalidade: current.modalidade, formato_atendimento: current.formato_atendimento,
        cliente_plano_id: current.cliente_plano_id, ...input });
      const slot = await checkSlot(db, user, current.vinculo_id!, merged, key);
      await update(db, 'ATENDIMENTOS', key, slot);
      await audit(db, user.id, 'EDITAR', 'ATENDIMENTO', key);
      return getAppointment(db, user, key);
    }));
  });

  for (const [action, transition] of Object.entries(transitions)) {
    router.post(`/atendimentos/:id/${action}`, async (req, res) => {
      const key = param(req);
      z.object({}).strict().parse(req.body ?? {});
      res.json(await auth.write(req, async (db, user) => {
        if (action === 'realizar' || action === 'nao-compareceu') allow(user, 'psicologo');
        const current = await getAppointment(db, user, key);
        if (!(transition.from as readonly string[]).includes(current.situacao!))
          conflict('A situação atual não permite esta transição.');
        if (action === 'confirmar') {
          await checkSlot(db, user, current.vinculo_id!, appointment.parse({
            inicio_em: current.inicio_em, fim_em: current.fim_em, modalidade: current.modalidade,
            formato_atendimento: current.formato_atendimento, cliente_plano_id: current.cliente_plano_id
          }), key);
        }
        await update(db, 'ATENDIMENTOS', key, {
          situacao: transition.to, ...(action === 'confirmar' ?
            { confirmado_em: now(), confirmado_por_usuario_id: user.id } : {})
        });
        await audit(db, user.id, action.toUpperCase().replace('-', '_'), 'ATENDIMENTO', key);
        return getAppointment(db, user, key);
      }));
    });
  }

  router.get('/dashboard', async (_req, res) => {
    const user = actor(res);
    allow(user, 'administrador', 'psicologo');
    const instant = now(), day = instant.slice(0, 10);
    const own = user.perfil === 'psicologo';
    const condition = own ? ' WHERE v.psicologo_id=CAST(? AS UNSIGNED)' : '';
    const terms = own ? [user.psicologo_id] : [];
    const [clients, professionals, counts, proximos, accounts] = await Promise.all([
      first(pool, own ? `SELECT COUNT(DISTINCT v.cliente_id) AS total FROM VINCULOS_PSICOLOGO_CLIENTE v
        WHERE v.psicologo_id=CAST(? AS UNSIGNED) AND v.situacao='ATIVO'` : 'SELECT COUNT(*) AS total FROM CLIENTES', terms),
      first(pool, 'SELECT COUNT(*) AS total FROM PSICOLOGOS' + (own ? ' WHERE id=CAST(? AS UNSIGNED)' : ''), terms),
      first(pool, `SELECT COUNT(CASE WHEN a.inicio_em>=? AND a.inicio_em<=? AND a.situacao<>'CANCELADO' THEN 1 END) AS hoje,
        COUNT(CASE WHEN a.situacao='CONFIRMADO' THEN 1 END) AS confirmados ${agenda}${condition}`,
      [`${day} 00:00:00`, `${day} 23:59:59`, ...terms]),
      rows(pool, `SELECT ${fields} ${agenda} WHERE a.inicio_em>=? AND a.situacao IN ('AGENDADO','CONFIRMADO')
        ${own ? 'AND v.psicologo_id=CAST(? AS UNSIGNED)' : ''} ORDER BY a.inicio_em, a.id LIMIT 6`, [instant, ...terms]),
      // Só o administrador vê quantos usuários existem e em qual situação estão.
      own ? undefined : first(pool, `SELECT COUNT(*) AS total,
        COUNT(CASE WHEN situacao='ATIVO' THEN 1 END) AS ativos,
        COUNT(CASE WHEN situacao='INATIVO' THEN 1 END) AS inativos,
        COUNT(CASE WHEN situacao='BLOQUEADO' THEN 1 END) AS bloqueados FROM USUARIOS`)
    ]);
    res.json({ clientes: Number(clients?.total), profissionais: Number(professionals?.total),
      atendimentos_hoje: Number(counts?.hoje), confirmados: Number(counts?.confirmados), proximos,
      usuarios: accounts && { total: Number(accounts.total), ativos: Number(accounts.ativos),
        inativos: Number(accounts.inativos), bloqueados: Number(accounts.bloqueados) } });
  });
  return router;
}
