/**
 * The literal letters "TED" in TED's brand red, bold. Colours come from the --ted-red* tokens in
 * globals.css. `onDark` puts the word on a light chip so it stays legible inside the dark forest button.
 * Used only in the "Explore on TED" button.
 */
export function Ted({ onDark = false }: { onDark?: boolean }) {
  return <span className={onDark ? "ted ted-chip" : "ted"}>TED</span>;
}
