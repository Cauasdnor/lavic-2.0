# LAVIC — prévia de diferenças entre lotes

Depois da Demo 02 (706dfb4), criar um comparador puro para revisar o efeito proposto de um lote sintético frente ao retrato anterior. Primeiro a regra e seus testes, depois a interface. XLSX, ativação, confirmação de cobertura, persistência e dados reais fora deste recorte. Demos 01 e 02 permanecem congeladas.

- Ler `docs/importacao-02.md`, `src/import/csv.ts` e LAVIC-INICIO Parte 4, §§4, 7.4, 8 e ADR-18/19/41. Identidade de título: empresa/fonte/direção/ID/parcela; nunca usar valor e data como identidade. Aceitar apenas entradas explícitas de uma empresa sintética, sem inferir cobertura ou quitação.
- Escrever fixtures e RED: inalterado, novo, alteração lado a lado, desaparecimento dentro de escopo com “baixado?”, fora de escopo com proveniência original, fonte diferente e ambiguidade. Para conta vazia, compromisso ou outro caso em que o escopo não permita conclusão, não inferir desaparecimento. Título pendente da mesma identidade não pode substituir o anterior nem aparecer como falta; se linha rejeitada não puder ser identificada de forma segura, preservar e suprimir inferência no escopo afetado. Lote bloqueado produz diagnóstico, não proposta. Não recalcular vínculos/conversão nesta fase.
- Implementar em `src/import/reconcile.ts` com saída serializável e determinística, sem mutar as entradas. Documentar contrato, políticas provisórias e limites. Executar `node --test tests/*.test.mjs` e verificar que a pasta `dist` continua idêntica a 706dfb4. Sem push.

## Contrato local v0

`reconcileBatch(previous, incoming)` recebe dois envelopes com `synthetic: true` e o mesmo `companyId` não vazio. O marcador é explícito, não autentica a empresa nem detecta dados reais. `previous.positions` contém posições já normalizadas (`kind`, `value`, `origin`); `origin` informa `source`, `batchId`, `baseDate` e a `line` física de cada posição. `incoming` informa o `batchId` e o resultado de `previewCsv(bytes, { includeRejectedIdentity: true })`. A opção, destinada a este comparador sintético, acrescenta apenas a chave validada de rejeições localizadas com identidade segura, nunca o conteúdo bruto da linha. A prévia padrão permanece igual.

O resultado é JSON serializável e não compartilha posições mutáveis com as entradas. `diagnostics` contém as ocorrências de lote e o inventário de linha/tipo/estado/motivo. Com `status: 'blocked'`, `differences` é `null` mesmo que existam linhas legíveis e aceitas. Um contexto sintético inválido não expõe linhas de nenhuma empresa.

Com `status: 'reviewable'`, cada diferença traz `identity`, `status`, `reason`, `before` (todas as posições anteriores com a chave), `after` (apenas uma observação aceita e não ambígua) e `lines` (linhas do lote associadas à chave). A ordem é a primeira ocorrência no retrato, seguida pelas novas chaves na ordem das linhas do lote. O título usa `[empresa, fonte, 'TITULO', direção, ID, parcela]`; conta e compromisso usam `[empresa, fonte, tipo, ID]`. Valores, datas, conta prevista e vínculo informado nunca compõem a identidade. `inalterado` compara os valores normalizados, não o lote de origem; `alterado` mostra ambos os lados e `novo` não tem posição anterior.

- Duplicatas no retrato ou no lote e correspondências pendentes/rejeitadas ficam `pendente`, sem substituição ou indicação de ausência. A linha aceita que tenta mover um título de uma conta anterior explicitamente fora do escopo também fica `pendente`.
- Sem correspondência, posições fora da fonte, do tipo ou da conta declarada ficam `preservado`, com a proveniência original em `before`. A ausência de saldo, compromisso, título sem conta ou título já sem valor em aberto não é conclusiva. Para um título em aberto, só a mesma fonte, `TITULO` no escopo e a conta declarada permitem `baixado?`. O ponto de interrogação é uma pendência de revisão: `after` continua `null` e a posição em `before` não é liquidada nem zerada.
- Se um título rejeitado não tiver identidade segura (inclusive numa prévia padrão sem a chave opcional), nenhuma ausência de título na fonte e nas contas declaradas vira `baixado?`. Não usamos a conta de uma linha rejeitada para estreitar essa proteção: a conta prevista pode ter mudado. Isso não impede comparar linhas aceitas de identidade conhecida ou preservar outras fontes.
- O comparador não cria retratos, não confirma cobertura ou quitação e não altera saldos, vínculos, conversão ou projeção. Não aceita XLSX nem realiza I/O. As regras de v0 são provisórias e só foram exercitadas com fixtures sintéticas.

## Revisão na Demo 03

Abra o HTML pelo [índice das demonstrações](../dist/README.md), selecione **Ver demonstração** e depois **Comparar lotes** no perfil Gestor ou Financeiro. Consulta não oferece essa rota; o seletor não é autenticação nem controle de acesso real. O exemplo revisável compara os bytes versionados de `reconcile-incoming.csv` aos retratos de `reconcile-before.csv` e `reconcile-other-source.csv`, interpretados pelo mesmo parser. O seletor fechado também oferece `import-blocked.csv`: nele só aparecem o escopo declarado e os diagnósticos, sem diferenças, valores ou posições. **Baixado?** indica ausência para revisão; não confirma pagamento. Não há importação de arquivos, confirmação, persistência ou alteração no caixa.

Para reproduzir, use outro checkout no SHA completo de fonte do índice, com as dependências travadas já instaladas. Não escreva sobre as demonstrações congeladas:

```sh
node --test tests/*.test.mjs
node scripts/build-offline.mjs <SHA-completo-da-fonte> /caminho/novo/lavic-demo-03.html
node tests/offline.mjs /caminho/novo/lavic-demo-03.html /caminho/evidencia --batch-comparison --import-preview
```

Para reproduzir a Demo 02, use o gerador no seu próprio commit de fonte `512d846212761b7606c713b49ef0d116c46e9889` em outro checkout. O gerador da Demo 03 recusa os nomes canônicos das Demos 01 e 02, além de qualquer arquivo de saída existente.
