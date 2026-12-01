export function findMissingRequeuedIds(requeuedIds: string[], openUnassignedIds: Set<string>): string[] {
  return requeuedIds.filter((id) => !openUnassignedIds.has(id));
}
