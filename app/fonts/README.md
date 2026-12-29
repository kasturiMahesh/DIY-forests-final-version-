# Fonts

Self-hosted copies of Google Fonts, loaded with `next/font/local` in `app/layout.tsx` so `next build` (and
the Docker build) never needs to reach fonts.googleapis.com. All are variable fonts, latin (or script) subset,
woff2, as served by Google Fonts.

| File                                               | Family                                   | Axes                     |
| -------------------------------------------------- | ---------------------------------------- | ------------------------ |
| fraunces-latin.woff2 / fraunces-latin-italic.woff2 | Fraunces                                 | wght 100-900, opsz 9-144 |
| work-sans-latin.woff2                              | Work Sans                                | wght 400-700             |
| noto-sans-devanagari.woff2                         | Noto Sans Devanagari (devanagari subset) | wght 100-900             |
| noto-sans-gurmukhi.woff2                           | Noto Sans Gurmukhi (gurmukhi subset)     | wght 100-900             |

All four families are licensed under the SIL Open Font License 1.1 (https://openfontlicense.org), which allows
bundling them with this site.
