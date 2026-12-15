/** One CSV cell. Quotes when needed and defuses spreadsheet formula injection (=, +, -, @ at the start). */
export function csvCell(value: string | number | null | undefined): string {
  let s = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csvRow = (cells: (string | number | null | undefined)[]) =>
  cells.map(csvCell).join(",");
