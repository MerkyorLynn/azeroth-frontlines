import {build} from 'esbuild';
await build({entryPoints:['tools/pvp/server.mjs'],bundle:true,platform:'node',target:'node20',
  format:'esm',outfile:'dist-pvp/server.mjs',banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);"}});
