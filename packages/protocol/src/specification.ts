export interface SpecificationFile {
  path: string;
  content: string;
  digest: string;
  commit?: string;
  blob?: string;
}

// Binds the displayed feature, including its companion documents, in their presented order.
export function specificationRevision(files: SpecificationFile[]): string {
  return JSON.stringify(files.map(f => [f.path, f.digest]));
}
