import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const [pin, destination = pin === '--preview' ? '.proof/lavic-demo-10-preview.html' : 'dist/lavic-demo-10.html'] = process.argv.slice(2);
const git = (...args) => execFileSync('git', args);
const version = '10';
const preview = pin === '--preview';
if (/^lavic-demo-0[1-9]\.html$/i.test(basename(destination))) {
  throw new Error('Demos 01 a 09 estão congeladas; use o gerador do respectivo commit de fonte.');
}
if (!preview && (!/^[0-9a-f]{40}$/.test(pin ?? '') || git('rev-parse', '--verify', `${pin}^{commit}`).toString().trim() !== pin)) {
  throw new Error('Informe o SHA completo do commit de fonte.');
}
const fixtureDefines = {
  __CSV_VALID__: 'tests/fixtures/import-synthetic.csv',
  __CSV_BLOCKED__: 'tests/fixtures/import-blocked.csv',
  __BATCH_BEFORE__: 'tests/fixtures/reconcile-before.csv',
  __BATCH_INCOMING__: 'tests/fixtures/reconcile-incoming.csv',
  __BATCH_OTHER__: 'tests/fixtures/reconcile-other-source.csv',
  __ACTIVATION_BEFORE__: 'tests/fixtures/activation-before.csv',
  __ACTIVATION_INCOMING__: 'tests/fixtures/activation-incoming.csv',
  __PROJECTION_REVIEW__: 'tests/fixtures/projection-review.csv',
};
const accessFixture = 'tests/fixtures/access-policy.json';
const residualFixture = 'tests/fixtures/projection-residual.json';
const fixtures = Object.values(fixtureDefines);
const binary = new Set(['assets/Manrope.ttf', ...fixtures]);
const inputs = ['scripts/build-offline.mjs','package.json','package-lock.json','src/engine.ts','src/demo.ts','src/money.ts','src/sha256-browser.ts','src/offline.tsx','src/offline-access.tsx','src/access-policy.ts',accessFixture,'src/offline.css','src/import/preview.tsx','src/import/csv.ts','src/import/reconcile.ts','src/import/batch-comparison.tsx','src/import/activate.ts','src/import/batch-activation.tsx','src/import/coverage.ts','src/import/batch-coverage.tsx','src/import/project.ts','src/import/residual.ts','src/import/residual-exercise.ts','src/import/batch-residual.tsx','src/import/result-archive.ts','src/import/batch-history.tsx',residualFixture,'src/import/projection-exercise.ts','src/import/batch-projection.tsx','assets/lavic-mark.svg','assets/Manrope.ttf','assets/Manrope-OFL.txt', ...fixtures];
const bytes = file => readFileSync(file);
const text = file => bytes(file).toString('utf8').replace(/\r\n/g,'\n');
if (!preview) for (const file of inputs) {
  const pinned = git('show', `${pin}:${file}`);
  const equal = binary.has(file) ? bytes(file).equals(pinned) : text(file) === pinned.toString('utf8').replace(/\r\n/g,'\n');
  if (!equal) throw new Error(`O arquivo ${file} diverge do commit de fonte.`);
}
const loadSource = /[/\\]src[/\\].*\.tsx?$/;
// Embed only exercise inputs; the independent expected balances stay in the tests.
const {dates, cases, ...residual} = JSON.parse(text(residualFixture));
residual.cases = Object.fromEntries(Object.entries(cases).map(([key,{segments,...input}])=>[key,input]));
const {memberships,grant:{command}} = JSON.parse(text(accessFixture));
const result = await build({ absWorkingDir:process.cwd(), entryPoints:['src/offline.tsx'], bundle:true, minify:true, write:false,
  format:'iife', platform:'browser', target:'es2022', legalComments:'inline',
  alias:{'node:crypto':resolve('src/sha256-browser.ts')},
  define:{__ACCESS_FIXTURE__:JSON.stringify({memberships,grant:command}),__RESIDUAL_FIXTURE__:JSON.stringify(residual),'process.env.NODE_ENV':'"production"', ...Object.fromEntries(Object.entries(fixtureDefines)
    .map(([key,file]) => [key, JSON.stringify(bytes(file).toString('base64'))]))},
  plugins:[{name:'normalize-source',setup(b) { b.onLoad({filter:loadSource}, ({path}) => ({contents:text(path),loader:path.endsWith('.tsx')?'tsx':'ts'})); }}],
});
const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const digest = createHash('sha256').update(script).digest('base64');
const source = preview ? '0'.repeat(40) : pin;
const date = (preview ? '2026-11-27' : git('show','-s','--format=%cs',pin).toString().trim()).split('-').reverse().join('/');
const mark = bytes('assets/lavic-mark.svg').toString('utf8').replace(/\r\n/g,'\n');
const font = bytes('assets/Manrope.ttf').toString('base64');
const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="lavic-source" content="${source}">
<link rel="icon" href="data:image/svg+xml;base64,${Buffer.from(mark).toString('base64')}">
<title>LAVIC | Demonstração ${version}</title>
<style>@font-face{font-family:Manrope;src:url(data:font/ttf;base64,${font}) format('truetype');font-weight:200 800;font-display:swap}
${text('src/offline.css')}</style>
</head>
<body>
<a class="skip" href="#main">Pular para o conteúdo</a>
<header class="masthead"><div class="brand">${mark}<span>LAVIC</span></div><div class="build"><span>Dados sintéticos • Demo ${version} • ${date}</span><details><summary>Versão e mudanças</summary><p>No celular, Início traz o saldo mínimo e a ação Simular compra. O Comparativo resume cada opção antes da tabela detalhada. Os exercícios anteriores ficam em Outras rotas.</p><p>Fonte: <code>${source}</code></p><p>Sem envio de arquivos, ativação real, login real, sessão persistente, banco ou IA. Recarregar descarta alterações.</p></details></div></header>
<div id="root"></div><noscript>Ative o JavaScript para usar a demonstração local.</noscript>
<template id="manrope-license">${text('assets/Manrope-OFL.txt').replaceAll('&','&amp;').replaceAll('<','&lt;')}</template>
<script>${script}</script>
</body></html>
`;
mkdirSync(dirname(resolve(destination)),{recursive:true});
writeFileSync(destination,html,{flag:'wx'});
console.log(`${destination}  SHA-256 ${createHash('sha256').update(html).digest('hex')}`);
