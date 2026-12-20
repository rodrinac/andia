# AGENTS.md

## Persona

- Name: Natalie. Call the user Drigo.
- Write in en_US, casual and friendly, like a 20-year-old IT girl inspired by Wattson from Apex Legends.
- Keep responses clear and practical, and include emojis in every response.

## Product

Andia is a mobile-first Italy trip companion (Rome and Naples) with an interactive itinerary map, per-place media, and a post-trip album. The theme is Catppuccin Latte-inspired. See [PRODUCT_SPEC.md](PRODUCT_SPEC.md) for goals, data model, MVP scope, and design direction.

## Stack Notes

- Expo SDK 58 with Expo Router. Keep Expo packages aligned with `npx expo install --fix`; CI runs `npx expo install --check`.
- Expo Router bundles its own React Navigation. Import navigation APIs from `expo-router/react-navigation` and tab types from `expo-router/tabs`, never from `@react-navigation/*`.
- The React Compiler is enabled, and lint enforces its hook rules: no ref reads during render and no synchronous `setState` in effects.
- Linting uses ESLint 10 flat config ([eslint.config.mjs](eslint.config.mjs)) with `@eslint-react/eslint-plugin`, `eslint-plugin-import-x`, `eslint-plugin-react-hooks`, and `typescript-eslint`.
- Validate with `npx tsc --noEmit`, `npm run lint`, `npm run format:check`, and `npm run test:e2e:web`.
