# LAVIC — O corte dos 30 dias, revisão offline 1.1

- Fonte histórica (registrada no banner): `fcee93b1c89aea6d5cbf804584d061757d788613`
- [HTML para abrir direto no navegador](../lavic-landing-corte-30-dias-1.1.html) · SHA-256 `f73a4b0adcf8f860ccda130c8454af93da026f0562ea886a8a8b908447c9be26`
- Demo 10.1 incorporada, comparada byte a byte: `e9403510455c2a20813789afea7d081dea80ac4881fdb947eea8f9278da330fc`. Sem alteração no launcher, CSP, sandbox, marca, preços, dados sintéticos ou motor.

## Bloqueios da revisão

1. **CTA na primeira dobra.** Com Manrope carregada e `scrollY=0`, o CTA antigo terminava em 390,52 px (800×320) e 400,83 px (844×390). Agora termina em 294,72 px e 296,88 px, respectivamente, sem rolagem horizontal. O clique por coordenadas, sem rolagem automática do teste, abriu a demo nas duas telas e o retorno restaurou o foco. O teste também cobre 767×320 e 768×320, os dois lados da transição para duas colunas.
2. **Isolamento do iframe.** O teste reproduziu `contentDocument !== null` com os argumentos antigos. O runner da landing agora usa os defaults do Playwright sem herdar as opções do pacote que relaxavam a segurança web. Depois de renderizar a UI, a página pai obteve `contentDocument === null` em quatro jornadas. O formulário ainda levou ao Comparativo, e o retorno restaurou o foco. O teste usa `file://`, proxy local inoperante e bloqueio HTTP(S)/WS(S). Isso verifica a separação de origem do iframe, não a sandbox de processos do Chromium.

## Reproduzir a partir do worktree

Com as dependências do `package-lock.json` instaladas, execute da raiz de um checkout que contenha a integração 1.1. O gerador lê os blobs de `HEAD`, sem precisar do commit histórico. O modo de reprodução mantém a proveniência original no banner, exige o SHA-256 aprovado e recusa sobrescrever a saída.

```sh
FONTE=$(git rev-parse HEAD)
HTML=dist/lavic-landing-corte-30-dias-1.1.html
SAIDA=$(mktemp -d)
node scripts/build-landing-corte-30-dias.mjs "$FONTE" "$SAIDA/landing.html" --reproduzir-1.1
cmp "$SAIDA/landing.html" "$HTML"
sha256sum "$HTML"
node --test tests/*.test.mjs
node tests/landing-corte-30-dias.mjs "$HTML" "$SAIDA/landing-evidence"
node tests/offline.mjs dist/lavic-demo-10.1.html "$SAIDA/demo-evidence" \
  --mobile-gestor --access-audit --result-history --import-preview \
  --batch-comparison --batch-activation --coverage-confirmation \
  --batch-projection --residual-projection
```

**Resultados:** `cmp` idêntico; 131 testes Node, sem falhas nem pulos. [Landing em Chromium 143.0.7499.0](browser.json): 10 viewports, 13 casos de toque emulado com eventos confiáveis, quatro envios de formulário dentro do iframe, zero violações axe observadas, chamadas externas ou erros de página. Capturas da primeira dobra: [800×320](landing-800x320.png) e [844×390](landing-844x390.png). O JSON também cataloga as outras capturas geradas localmente pelo runner.

[Demo 10.1 avulsa](demo-10.1-browser.json): os nove conjuntos opcionais listados no comando foram executados, com 115 observações e zero violações axe, chamadas externas ou erros de página; nesse teste de regressão separado foi usado o wrapper local `CHROMIUM_BIN` sem GPU. A comprovação de isolamento é do runner da landing, não desse teste avulso.

Não houve teste em dispositivo físico ou com leitor de tela real. Nada foi publicado.
