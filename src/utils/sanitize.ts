export function sanitizeForFirestore(name: string): string {
  return name.toLowerCase().replaceAll("/", "_");
}
