/** The part of a PostgreSQL client that the stores use. */
export interface SqlProtocol {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}
