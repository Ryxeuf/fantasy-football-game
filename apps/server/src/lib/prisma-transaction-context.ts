import { AsyncLocalStorage } from "node:async_hooks";
import { serverLog } from "../utils/server-log";

type AfterCommit = () => Promise<unknown>;
type Client = Record<PropertyKey, any>;

interface TransactionScope {
  client: Client;
  afterCommit: AfterCommit[];
  failure?: { error: unknown };
}

const scopes = new WeakMap<Client, AsyncLocalStorage<TransactionScope>>();

/**
 * Keep existing service calls on the connection that owns the transaction.
 * A nested Prisma transaction participates in the outer transaction.
 */
export function withTransactionContext(client: Client): Client {
  const storage = new AsyncLocalStorage<TransactionScope>();
  const contextualClient = new Proxy(client, {
    get(target, property) {
      const scope = storage.getStore();
      if (scope && property === "$transaction") {
        return async (operations: unknown) => {
          try {
            if (typeof operations === "function")
              return await operations(scope.client);
            return await Promise.all(operations as PromiseLike<unknown>[]);
          } catch (error) {
            scope.failure ??= { error };
            throw error;
          }
        };
      }
      const source = scope?.client ?? target;
      const value = Reflect.get(source, property, source);
      return typeof value === "function" ? value.bind(source) : value;
    },
  });
  scopes.set(contextualClient, storage);
  return contextualClient;
}

export async function inPrismaTransaction<T>(
  client: Client,
  run: (transactional: boolean) => Promise<T>,
): Promise<T> {
  const storage = scopes.get(client);
  // Service unit tests can pass plain delegates without a Prisma connection.
  if (!storage) return run(false);
  if (storage.getStore()) return run(true);

  const afterCommit: AfterCommit[] = [];
  const result = await client.$transaction(
    async (tx: Client) => {
      const scope: TransactionScope = { client: tx, afterCommit };
      const value = await storage.run(scope, () => run(true));
      if (scope.failure) throw scope.failure.error;
      return value;
    },
    { maxWait: 5_000, timeout: 30_000 },
  );

  for (const effect of afterCommit) {
    try {
      await effect();
    } catch (error) {
      serverLog.error("[prisma] post-commit effect failed", error);
    }
  }
  return result;
}

export async function afterPrismaCommit(
  client: Client,
  effect: AfterCommit,
): Promise<void> {
  const scope = scopes.get(client)?.getStore();
  if (scope) {
    scope.afterCommit.push(effect);
  } else {
    await effect();
  }
}

export function isPrismaTransactionActive(client: Client): boolean {
  return Boolean(scopes.get(client)?.getStore());
}
