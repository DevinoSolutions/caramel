# Fonts: provenance and licence

`Poppins-Bold.ttf`, `Poppins-ExtraBold.ttf` and `Poppins-Medium.ttf` are unmodified
files of the Poppins family (Indian Type Foundry), licensed under the SIL Open Font
License 1.1. ExtraBold and Medium were downloaded on 2026-12-01 from
`https://github.com/google/fonts/tree/main/ofl/poppins`.

- `Poppins-Bold.ttf`: the hero ticket (`src/components/HeroTicketScene.tsx`) and the
  brand label of the link-preview cards.
- `Poppins-ExtraBold.ttf`: the headline of the link-preview cards
  (`src/lib/og/renderOgCard.tsx`). Its advance widths are copied into
  `src/lib/og/poppinsExtraBoldAdvances.ts`; regenerate that file if this one changes.
- `Poppins-Medium.ttf`: the support line of the link-preview cards.
