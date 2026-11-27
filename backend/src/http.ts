import type { ErrorRequestHandler, Request } from 'express';
import { z } from 'zod';
import { first, rows, type Executor, type Param } from './db';

export class ApiError extends Error {
  constructor(public status: number, public codigo: string, mensagem: string) {
    super(mensagem);
  }
}

export function invalid(message = 'Dados inválidos.') : never { throw new ApiError(400, 'VALIDACAO', message); }
export function unauthorized(message = 'Sessão inválida ou expirada.'): never { throw new ApiError(401, 'NAO_AUTENTICADO', message); }
export function forbidden(): never { throw new ApiError(403, 'PROIBIDO', 'Operação não permitida.'); }
export function missing(): never { throw new ApiError(404, 'NAO_ENCONTRADO', 'Registro não encontrado.'); }
export function conflict(message: string): never { throw new ApiError(409, 'CONFLITO', message); }

export const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  let failure = error;
  if (error instanceof z.ZodError) {
    const fields = [...new Set(error.issues.map(issue => issue.path.join('.')).filter(Boolean))];
    failure = new ApiError(400, 'VALIDACAO', fields.length ? `Confira os campos: ${fields.join(', ')}.` : 'Dados inválidos.');
  } else if (error?.type === 'entity.too.large') {
    failure = new ApiError(413, 'CORPO_GRANDE', 'Corpo da requisição excede o limite.');
  } else if (error?.status === 400 || error?.status === 415) {
    failure = new ApiError(error.status, 'VALIDACAO', 'Requisição inválida.');
  } else if (['ER_DUP_ENTRY', 'ER_NO_REFERENCED_ROW_2', 'ER_ROW_IS_REFERENCED_2'].includes(error?.code)) {
    failure = new ApiError(409, 'CONFLITO', 'Registro duplicado ou dependência inválida.');
  } else if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT', 'ER_CON_COUNT_ERROR', 'ECONNREFUSED',
    'ECONNRESET', 'PROTOCOL_CONNECTION_LOST', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH',
    'ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR', 'ER_NO_SUCH_TABLE'].includes(error?.code) ||
    ['Queue limit reached.', 'Pool is closed.'].includes(error?.message)) {
    failure = new ApiError(503, 'INDISPONIVEL', 'Serviço temporariamente indisponível.');
  }
  if (!(failure instanceof ApiError)) failure = new ApiError(500, 'INTERNO', 'Erro interno.');
  res.status(failure.status).json({ erro: { codigo: failure.codigo, mensagem: failure.message } });
};

export const id = z.string().regex(/^[1-9][0-9]{0,19}$/)
  .refine(value => value.length < 20 || value <= "18446744073709551615");
export const active = z.enum(['ATIVO', 'INATIVO']);
export const accountStatus = z.enum(['ATIVO', 'INATIVO', 'BLOQUEADO']);
export const text = (max: number) => z.string().trim().min(1).max(max);
export const email = z.string().trim().max(254).email().toLowerCase();
export const password = z.string().min(10).refine(value => Buffer.byteLength(value) <= 72);

export const date = z.string().regex(/^[1-9]\d{3}-\d{2}-\d{2}$/).refine(value => {
  const instant = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(instant.getTime()) && instant.toISOString().startsWith(value);
});

const bahia = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
export const now = () => bahia.format(new Date());
export const today = () => now().slice(0, 10);

export const localDateTime = z.string().transform((value, context) => {
  const match = /^([1-9]\d{3}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/.exec(value);
  if (match && date.safeParse(match[1]).success) {
    const time = `${match[2]}:${match[3]}:${match[4] ?? '00'}`;
    if (!match[5]) return `${match[1]} ${time}`;
    const instant = new Date(`${match[1]}T${time}${match[5]}`);
    if (Number.isFinite(instant.getTime())) {
      const converted = bahia.format(instant);
      if (/^\d{4}-/.test(converted)) return converted;
    }
  }
  context.addIssue({ code: 'custom', message: 'Data e hora inválidas.' });
  return z.NEVER;
});

export function param(req: Request, key = 'id') { return id.parse(req.params[key]); }

const pageFilters = {
  page: z.string().regex(/^[1-9]\d{0,5}$/).transform(Number).optional(),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).pipe(z.number().max(100)).optional()
};

export function filters<T extends z.ZodRawShape>(req: Request, shape: T) {
  return z.object({ ...pageFilters, ...shape }).strict().parse(req.query);
}

export async function page(db: Executor, paging: { page?: number; limit?: number },
  from: string, fields: string, where: string[], values: Param[], order: string) {
  const pagina = paging.page ?? 1;
  const limite = paging.limit ?? 25;
  const source = `${from}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`;
  const total = await first(db, `SELECT COUNT(*) AS total ${source}`, values);
  const dados = await rows(db, `SELECT ${fields} ${source} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...values, limite, (pagina - 1) * limite]);
  return { dados, total: Number(total?.total ?? 0), pagina, limite };
}

export function search(where: string[], values: Param[], term: string | undefined, ...columns: string[]) {
  if (!term) return;
  where.push(`(${columns.map(column => `LOCATE(?, ${column}) > 0`).join(' OR ')})`);
  values.push(...columns.map(() => term));
}
