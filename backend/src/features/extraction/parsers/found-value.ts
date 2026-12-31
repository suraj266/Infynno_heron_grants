/** A value that a parser recognised in a text. */
export interface FoundValue<Value> {
  value: Value;
  /** From 0 to 1: how surely the text means exactly this value. */
  certainty: number;
  /** What a person should check, in words for them. */
  warning: string | null;
  /** Where it stands in the text, and how it is written there. */
  index: number;
  text: string;
}
