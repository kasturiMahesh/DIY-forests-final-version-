import { Fragment, type ReactNode } from "react";

/**
 * The literal letters "TED" in TED's brand red, bold. Colours come from the --ted-red* tokens in
 * globals.css. `onDark` puts the word on a light chip so it stays legible inside the dark forest button.
 */
export function Ted({ onDark = false }: { onDark?: boolean }) {
  return <span className={onDark ? "ted ted-chip" : "ted"}>TED</span>;
}

/** Renders a string with every standalone "TED" wrapped in <Ted />. */
export function withTed(text: string): ReactNode {
  return text.split(/\bTED\b/).map((part, i, all) => (
    <Fragment key={i}>
      {part}
      {i < all.length - 1 && <Ted />}
    </Fragment>
  ));
}
