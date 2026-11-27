import mysql from 'mysql2';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';

export function settings(env = process.env) {
  return z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DB_HOST: z.string().min(1).default('127.0.0.1'),
    DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
    DB_NAME: z.string().regex(/^[A-Za-z0-9_]+$/).default('AuraPsi'),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string().min(1),
    SESSION_SECRET: z.string().min(32),
    TRUST_PROXY: z.string().regex(/^[a-fA-F0-9:.]+(?:\/\d{1,3})?$/).optional()
  }).parse(env);
}
export type Config = ReturnType<typeof settings>;

export function database(config: Config) {
  const pool = mysql.createPool({
    host: config.DB_HOST, port: config.DB_PORT, database: config.DB_NAME,
    user: config.DB_USER, password: config.DB_PASSWORD,
    supportBigNumbers: true, bigNumberStrings: true, dateStrings: true,
    connectionLimit: 10, queueLimit: 40, connectTimeout: 4000,
    multipleStatements: false
  });
  pool.on('connection', connection => {
    connection.query("SET time_zone = '+00:00'", error => {
      if (error) connection.destroy();
    });
  });
  return pool.promise();
}

export type Database = ReturnType<typeof database>;
export type Executor = Database | PoolConnection;
export type Param = string | number | null;
export type Row = Record<string, string | null>;

export async function rows(db: Executor, sql: string, params: Param[] = []): Promise<Row[]> {
  const [result] = await db.execute<RowDataPacket[]>(sql, params);
  return result.map(row => Object.fromEntries(
    Object.entries(row).map(([name, value]) => [name.toLowerCase(), value])
  ));
}

export async function first(db: Executor, sql: string, params: Param[] = []) {
  return (await rows(db, sql, params))[0];
}

export async function insert(db: PoolConnection, table: string, fields: Record<string, Param>) {
  const columns = Object.keys(fields);
  await db.execute(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    Object.values(fields));
  return (await first(db, 'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id')).id!;
}

export async function update(db: PoolConnection, table: string, id: string, fields: Record<string, Param>) {
  if (Object.keys(fields).length) {
    await db.execute(`UPDATE ${table} SET ${Object.keys(fields).map(key => `${key} = ?`).join(', ')} WHERE id = CAST(? AS UNSIGNED)`,
      [...Object.values(fields), id]);
  }
}

export async function transaction<T>(pool: Database, work: (conn: PoolConnection) => Promise<T>) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const value = await work(conn);
    await conn.commit();
    return value;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}
