export function documentData<T>(result: { data: unknown }, transaction: boolean): T | null {
  if (transaction && result.data === null) return null
  if (transaction && result.data && typeof result.data === 'object' && !Array.isArray(result.data)) return result.data as T
  if (!Array.isArray(result.data)) throw Error('Database response invalid')
  return (result.data[0] as T | undefined) ?? null
}

export async function readDocument<T>(ref: { get(): Promise<{ data: unknown }> }, transaction = false): Promise<T | null> {
  try { return documentData<T>(await ref.get(), transaction) }
  catch (error) {
    // SDK 4 throws for an absent document. Never treat permission, collection or transport errors as an empty state.
    if (error && typeof error === 'object' && 'code' in error && error.code === 'DOCUMENT_NOT_FOUND') return null
    throw error
  }
}
