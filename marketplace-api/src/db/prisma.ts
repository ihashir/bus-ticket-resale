import path from 'node:path';
import { PrismaClient } from '@prisma/client';

/**
 * Resolves the SQLite database URL for marketplace.db.
 */
export function resolveDatabaseUrl(): string {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0) {
    return process.env.DATABASE_URL;
  }
  const defaultDbPath = path.resolve(__dirname, '../../prisma/marketplace.db');
  return `file:${defaultDbPath}`;
}

/**
 * Creates a PrismaClient bound to the configured SQLite database.
 */
export function createPrismaClient(databaseUrl?: string): PrismaClient {
  const url = databaseUrl ?? resolveDatabaseUrl();
  return new PrismaClient({
    datasources: {
      db: { url },
    },
  });
}

export const prisma = createPrismaClient();
