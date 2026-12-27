export function pageDifferences(base?: string): { file: string; rule: string; detail: string }[];
export function comparePages(base?: string): {
  pairs: { web: string; design: string; comparison: string }[];
  issues: ReturnType<typeof pageDifferences>;
};
