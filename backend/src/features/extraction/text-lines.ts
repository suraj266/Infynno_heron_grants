/** Turns the text of a PDF into lines and cells, and removes what only matters to the eye. */

/** Words on one line that belong together. In a table, this is one cell. */
export interface Cell {
  text: string;
  /** The column where it starts. What is aligned on the page starts in nearly the same column. */
  start: number;
}

/** The cells of one line, from left to right. An empty line has none. */
export type TextLine = readonly Cell[];

/** Texts that are aligned on the page can still start a character or two apart. */
export const ALIGNMENT_TOLERANCE = 2;

/**
 * No page is wider than this. Most rules look at one line, and some of them need four times as long
 * for a line of twice the length. So this keeps them quick for a hostile PDF.
 */
const MAX_LINE_LENGTH = 1_000;

/** Splits text into lines, and each line into cells wherever there is more than one space. */
export function readLines(text: string): TextLine[] {
  return tidy(text)
    .split('\n')
    .map((line) =>
      [...line.matchAll(/\S+(?: \S+)*/g)].map((match) => ({ text: match[0], start: match.index })),
    );
}

/** The column after the last character of a cell. */
export function endOf(cell: Cell): number {
  return cell.start + cell.text.length;
}

/** Whether two cells stand in the same column. */
export function isAligned(a: { start: number }, b: { start: number }): boolean {
  return Math.abs(a.start - b.start) <= ALIGNMENT_TOLERANCE;
}

/**
 * Text as running sentences: one line for each paragraph, and for each row of a table. For values
 * that stand in a sentence and have no label.
 */
export function toParagraphs(lines: readonly TextLine[]): string {
  return lines
    .map((line) => {
      const text = line.map((cell) => cell.text).join(' ');
      return line.length === 0 || isTableRow(line) ? `\n${text}\n` : text;
    })
    .join(' ')
    .replaceAll(/\s*\n\s*/g, '\n')
    .trim();
}

/** Two spaces are often just a typing habit, but more only stand between columns. */
function isTableRow(line: TextLine): boolean {
  return line.some((cell, index) => {
    const previous = line[index - 1];
    return previous !== undefined && cell.start - endOf(previous) > 2;
  });
}

/**
 * Word processors use many characters that look the same. Each kind becomes the plain one, so that
 * labels and values can be compared. Whatever is replaced by spaces keeps its width, because the
 * columns of a table have to stay in place.
 */
function tidy(text: string): string {
  return (
    text
      .replaceAll(/\r\n?|[\f\v\u0085\u2028\u2029]/g, '\n')
      .replaceAll(new RegExp(`^(.{${MAX_LINE_LENGTH}}).+`, 'gm'), '$1')
      // Ligatures, such as the single character for "ffi".
      .replaceAll(/[\uFB00-\uFB06]/g, (ligature) => ligature.normalize('NFKC'))
      // "é" can also be stored as an "e" and an accent.
      .normalize('NFC')
      .replaceAll(/[\u2018\u2019\u201B\u2032\u02BC]/g, "'")
      .replaceAll(/[\u201C-\u201F\u2033]/g, '"')
      // The soft hyphen too: some programs write it for every hyphen that can be seen.
      .replaceAll(/[\u00AD\u2010\u2011]/g, '-')
      .replaceAll(/[\u200B-\u200D\u2060\uFEFF]/g, '')
      .replaceAll(/[\t\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
      // Lines between the cells of a table.
      .replaceAll(/[|¦\u2500-\u257F]/g, '  ')
      // Dots, underscores or dashes that lead the eye from a label to its value.
      .replaceAll(/(?:[._·…=-] ?){3,}|…{2,}/g, (leader) => ' '.repeat(leader.length))
      // A colon that stands apart from its label, often in a column of its own.
      .replaceAll(/(?<! )( +):(?= )/g, ':$1')
      // Bullets and tick boxes. Many come from symbol fonts, in the range for private use.
      .replaceAll(/^( *)[•●○◦▪■□▫‣∙·*☐☑☒✓✔➢►\uE000-\uF8FF-](?= )/gm, '$1 ')
      .replaceAll(/(?!\n)\p{Cc}/gu, '')
  );
}
