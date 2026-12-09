/**
 * React Query's default hash is JSON.stringify, which throws
 * "Do not know how to serialize a BigInt". Wagmi query keys and catalog
 * outcome shares both carry bigint values.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (Object.prototype.toString.call(value) !== "[object Object]") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

export function hashQueryKey(queryKey: readonly unknown[]): string {
  return JSON.stringify(queryKey, (_key, value: unknown) => {
    if (typeof value === "bigint") return value.toString();
    if (isPlainObject(value)) {
      return Object.keys(value)
        .sort()
        .reduce<Record<string, unknown>>((result, key) => {
          result[key] = value[key];
          return result;
        }, {});
    }
    return value;
  });
}

export function queryKeyIncludes(queryKey: readonly unknown[], needle: string) {
  return hashQueryKey(queryKey).includes(needle);
}
