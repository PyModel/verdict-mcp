export interface JevQuestion {
  type: "noul" | "choice" | "score";
  instructions: unknown;
  criteria?: unknown;
}

export const noul = (instructions: unknown = null, criteria?: unknown): JevQuestion => ({
  type: "noul",
  instructions,
  criteria,
});

export const choice = (instructions: unknown, criteria?: unknown): JevQuestion => ({
  type: "choice",
  instructions,
  criteria,
});

export const score = (instructions: unknown, criteria?: unknown): JevQuestion => ({
  type: "score",
  instructions,
  criteria,
});
