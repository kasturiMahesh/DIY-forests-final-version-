// tsx compiles the components' JSX to React.createElement (the "classic" transform; Next uses its own), so give
// it a global React. Import this before any component.
import * as React from "react";

(globalThis as unknown as { React: typeof React }).React = React;
