export function getSafeErrorMessage(err: unknown, fallbackMessage: string): string {
  if (process.env.NODE_ENV === 'production') {
    return fallbackMessage;
  }
  if (err && typeof err === 'object' && 'message' in err && typeof (err as any).message === 'string') {
    return (err as any).message || fallbackMessage;
  }
  return fallbackMessage;
}
