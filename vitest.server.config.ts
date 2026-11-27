import { defineConfig } from 'vitest/config';

/** Tests für den Server (API, Datenbank, Export) – laufen in Node, nicht im Browser. */
export default defineConfig({
  test: {
    include: ['src/server/**/*.spec.ts'],
    environment: 'node',
    // Jede Testdatei bekommt einen eigenen Prozess (eigene Test-Datenbank)
    pool: 'forks',
  },
});
