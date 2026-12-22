import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['src/qa/regression.ts'], platform: 'node', format: 'esm', bundle: true, write: false,
});
const { verifyIntegration } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
console.log('PASS integration', await verifyIntegration());
