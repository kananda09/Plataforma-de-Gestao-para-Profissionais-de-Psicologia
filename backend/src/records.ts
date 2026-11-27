import { Router } from 'express';
import { z } from 'zod';
import { actor, allow, audit, type Actor, type Auth } from './auth';
import { first, insert, update, type Database, type Executor, type Param } from './db';
import { conflict, date, filters, id, invalid, missing, now, page, param, text, today } from './http';
import { link, requireActiveLink } from './registry';

const fields = 'p.id, p.vinculo_id, p.situacao, p.aberto_em, p.encerrado_em';
const clinicalInput = z.object({
  categoria: z.enum(['evolucao', 'avaliacao', 'documento', 'outro']).default('evolucao'),
  conteudo: text(10000)
}).strict();

async function ownedRecord(db: Executor, user: Actor, key: string) {
  allow(user, 'psicologo');
  return await first(db, `SELECT ${fields} FROM PRONTUARIOS p
    JOIN VINCULOS_PSICOLOGO_CLIENTE v ON v.id=p.vinculo_id
    WHERE p.id=CAST(? AS UNSIGNED) AND v.psicologo_id=CAST(? AS UNSIGNED)`, [key, user.psicologo_id]) ?? missing();
}

async function metadata(db: Executor, key: string) {
  return await first(db, `SELECT ${fields} FROM PRONTUARIOS p WHERE p.vinculo_id=CAST(? AS UNSIGNED)`, [key]) ?? missing();
}

export function records(pool: Database, auth: Auth) {
  const router = Router();
  router.get('/vinculos/:id/prontuario', async (req, res) => {
    const user = actor(res), key = param(req);
    allow(user, 'administrador', 'psicologo');
    await link(pool, user, key);
    res.json(await metadata(pool, key));
  });
  router.post('/vinculos/:id/prontuario', async (req, res) => {
    const key = param(req);
    z.object({}).strict().parse(req.body ?? {});
    res.status(201).json(await auth.write(req, async (db, user) => {
      allow(user, 'administrador', 'psicologo');
      requireActiveLink(await link(db, user, key));
      const record = await insert(db, 'PRONTUARIOS', { vinculo_id: key, aberto_em: today() });
      await audit(db, user.id, 'ABRIR', 'PRONTUARIO', record);
      return metadata(db, key);
    }));
  });
  router.get('/prontuarios/:id/evolucoes', async (req, res) => {
    const key = param(req), f = filters(req, {});
    res.json(await auth.write(req, async (db, user) => {
      await ownedRecord(db, user, key);
      const listed = await page(db, f, 'FROM EVOLUCOES_PRONTUARIO',
        'id, prontuario_id, autor_usuario_id, registrado_em, categoria, conteudo',
        ['prontuario_id=CAST(? AS UNSIGNED)'], [key], 'registrado_em DESC, id DESC');
      await audit(db, user.id, 'LER_EVOLUCOES', 'PRONTUARIO', key);
      return listed;
    }));
  });
  router.post('/prontuarios/:id/evolucoes', async (req, res) => {
    const key = param(req), input = clinicalInput.parse(req.body);
    res.status(201).json(await auth.write(req, async (db, user) => {
      const record = await ownedRecord(db, user, key);
      if (record.situacao !== 'ABERTO') conflict('O prontuário já está encerrado.');
      requireActiveLink(await link(db, user, record.vinculo_id!));
      const evolution = await insert(db, 'EVOLUCOES_PRONTUARIO', {
        ...input, autor_usuario_id: user.id, prontuario_id: key, registrado_em: now()
      });
      await audit(db, user.id, 'REGISTRAR_EVOLUCAO', 'EVOLUCAO', evolution);
      return first(db, `SELECT id, prontuario_id, autor_usuario_id, registrado_em, categoria, conteudo
        FROM EVOLUCOES_PRONTUARIO WHERE id=CAST(? AS UNSIGNED)`, [evolution]);
    }));
  });
  router.post('/prontuarios/:id/encerrar', async (req, res) => {
    const key = param(req);
    z.object({}).strict().parse(req.body ?? {});
    res.json(await auth.write(req, async (db, user) => {
      const record = await ownedRecord(db, user, key);
      if (record.situacao !== 'ABERTO') conflict('O prontuário já está encerrado.');
      if (record.aberto_em! > today()) conflict('O prontuário ainda não foi aberto.');
      await update(db, 'PRONTUARIOS', key, { situacao: 'ENCERRADO', encerrado_em: today() });
      await audit(db, user.id, 'ENCERRAR', 'PRONTUARIO', key);
      return metadata(db, record.vinculo_id!);
    }));
  });
  router.get('/auditoria', async (req, res) => {
    allow(actor(res), 'administrador');
    const f = filters(req, { acao: text(80).optional(), tipo_registro: text(60).optional(),
      usuario_id: id.optional(), de: date.optional(), ate: date.optional() });
    if (f.de && f.ate && f.ate < f.de) invalid('Período inválido.');
    const where: string[] = [], values: Param[] = [];
    for (const key of ['acao','tipo_registro','usuario_id'] as const) {
      if (f[key]) { where.push(`r.${key}=${key === 'usuario_id' ? 'CAST(? AS UNSIGNED)' : '?'}`); values.push(f[key]); }
    }
    if (f.de) { where.push('r.criado_em>=?'); values.push(`${f.de} 00:00:00`); }
    if (f.ate) { where.push('r.criado_em<=?'); values.push(`${f.ate} 23:59:59`); }
    res.json(await page(pool, f, 'FROM REGISTROS_ACOES r',
      'r.id, r.usuario_id, r.acao, r.tipo_registro, r.registro_id, r.criado_em',
      where, values, 'r.id DESC'));
  });
  return router;
}
