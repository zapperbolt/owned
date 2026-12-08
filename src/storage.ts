/**
 * Where the data lives: one Durable Object with its own built-in SQLite database.
 * (Used instead of D1 so it doesn't count toward the account's D1 database limit.)
 */

import { DurableObject } from "cloudflare:workers";
import type { Sql } from "./db";
import { SCHEMA } from "./schema";

type Param = string | number | null;

export class OwnedDb extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    ctx.storage.sql.exec(SCHEMA);
  }

  all(sql: string, params: Param[]): Record<string, Param>[] {
    return this.ctx.storage.sql.exec(sql, ...params).toArray() as Record<string, Param>[];
  }

  run(sql: string, params: Param[]): number {
    const cursor = this.ctx.storage.sql.exec(sql, ...params);
    cursor.toArray(); // run it to completion
    return cursor.rowsWritten;
  }
}

/** The Sql interface, backed by the single "owned" Durable Object. */
export function objectSql(ns: DurableObjectNamespace<OwnedDb>): Sql {
  const db = ns.get(ns.idFromName("owned"));
  return {
    async all<T>(sql: string, ...params: unknown[]) {
      return (await db.all(sql, params as Param[])) as unknown as T[];
    },
    async run(sql: string, ...params: unknown[]) {
      return db.run(sql, params as Param[]);
    },
  };
}
