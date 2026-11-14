import { defineConfig } from 'vite';

// `vite build --mode game` makes a play-only build (no editor, no draft loading).
// Relative base so the site can live in any subfolder.
export default defineConfig(({ mode }) => {
  const gameOnly = mode === 'game';
  return {
    base: './',
    define: { __EDITOR__: JSON.stringify(!gameOnly) },
    build: {
      outDir: gameOnly ? 'dist-game' : 'dist',
      rollupOptions: { input: gameOnly ? { main: 'index.html' } : { main: 'index.html', editor: 'editor.html' } },
    },
  };
});
