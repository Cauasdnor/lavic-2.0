# LAVIC — ativação sintética (primeiro recorte)

Base: Demo 03 (`89d2b3c`), que permanece congelada. Objetivo: modelar a ativação explícita de um lote revisado, criando um novo retrato versionado e mantendo o anterior intacto. Sem persistência, XLSX, baixa, vínculo pedido–título, publicação, dados reais ou UI neste recorte. **Ativar nunca confirma cobertura**.

- Ler `docs/reconciliacao-03.md`, `src/import/reconcile.ts` e o plano mestre (Parte 4, §§7.4, 7.5, 8.4 e ADR-41). Registrar contrato puro com saída serializável. Receber o retrato atual, lote e aprovação explícita vinculada à empresa, identidades, conteúdo e versão do retrato revisados. Revalidar contra as entradas efetivas: mudanças invalidam aprovação anterior. Sem dado do relógio, rede ou efeitos de banco. Retrato anterior e origem dos registros mantidos precisam permanecer intactos.
- Primeira regra conservadora: ativar apenas o recorte inequívoco, sem pendências, baixas ou vínculos que exijam resolução. Se houver linha rejeitada, pendente, `baixado?`, conflito, alteração que dependa de conciliação de vínculo ou lote bloqueado, recusar este recorte com motivo. Não interpretar ausência de saldo ou compromisso como remoção. Preservar as posições fora do escopo e a proveniência original; incluir novas posições e alterações inequívocas. A versão de cobertura anterior não é reutilizada; novo retrato exige cobertura própria. Não atualizar o motor, saldos visíveis ou histórico da Demo 03.
- TDD e testes sintéticos: confirmação ausente, expirada por versão/diferença de conteúdo, troca de empresa, lote bloqueado, pendência, ausência não equivale a baixa, preservação de posições e proveniência, ativação feliz com dados de cobertura não confirmados. Executar Node tests e conferir que `dist` permanece idêntico a 89d2b3c. Antes de implementar a interface, revisar regras, limitações da decisão provisória e evidência dos testes. Commit local, sem push.

## Contrato local v0

- `reviewActivation(current, incoming)` aceita um retrato normalizado e serializável (`synthetic: true`, `companyId`, `version`, `coverageVersion`, `positions`) e um lote da mesma empresa (`synthetic: true`, `companyId`, `batchId`, `bytes`, `encoding?`). Reprocessa os bytes pelo parser CSV e compara contra o retrato efetivo. Retorna `reviewable` com as diferenças e `reviewId`, ou `refused` com um motivo e sem proposta. Os diagnósticos detalhados continuam disponíveis na prévia/comparação, não na ativação.
- `activateBatch(current, incoming, { approved: true, reviewId })` exige decisão afirmativa separada e recomputa a proposta. O identificador vincula as diferenças (incluindo identidades), o retrato inteiro e sua versão, empresa, ID do lote, escolha de codificação e SHA-256 dos bytes exatos. Usa a ordem de serialização JSON v0; não promete equivalência entre representações reordenadas. Não há expiração por relógio: a aprovação fica obsoleta quando a entrada revisada muda. O identificador não é segredo nem autentica o revisor; `synthetic: true` tampouco detecta dados reais.
- O lote inteiro é recusado se o contexto for inválido, o lote for bloqueado ou não tiver dados, houver linha rejeitada ou pendente, ou uma diferença for `pendente`/`baixado?`. Neste recorte, reduzir o valor em aberto de título existente ou introduzir título com aberto zero exige revisão fora da ativação simples. Também ficam de fora títulos novos ou alterados com vínculo anterior ou proposto e compromissos novos ou alterados referenciados por título da mesma fonte, mesmo se o título estiver fora do escopo. Não se tenta validar ou recalcular vínculo, baixa ou conversão.
- Em caso de sucesso, o resultado `activated` contém um novo `snapshot`, com versão determinística própria, `previousVersion`, `coverageVersion: null` e `coverageStatus: 'unconfirmed'`. Apenas `novo` e `alterado` recebem valores e origem do lote; posições inalteradas e preservadas mantêm valores e origem anteriores. Ausência de saldo ou compromisso não remove a posição. As entradas não são alteradas nem compartilham posições mutáveis com o resultado.

Verificação local: `node --test tests/*.test.mjs` e `git diff --exit-code 89d2b3c -- dist`. O plano mestre (Parte 4 e ADR-41) não está neste checkout; as regras provisórias seguem o escopo acima e o contrato de reconciliação da Demo 03. Validar os limites contra o plano mestre antes de ampliar para interface ou persistência.

## Exercício offline — Demo 04

A interface segue a separação descrita no plano mestre (§§7.4, 7.5 e 8.4): ativar gera uma nova versão, preserva a anterior e não confirma cobertura. Neste exercício, as versões são identificadores sintéticos determinísticos, não versões sequenciais de um banco. Não se implementam as demais etapas do pipeline.

No [índice das demonstrações](../dist/README.md), abra a Demo 04, escolha **Ver demonstração → Ativar lote** no perfil Gestor ou Financeiro e selecione o lote apto. **Revisar lote** exibe saldos anteriores e propostos; só **Confirmar ativação sintética** aplica a versão. **Cancelar revisão**, trocar o exemplo ou sair da tela descarta a revisão. O lote bloqueado oferece apenas diagnóstico, inclusive depois de ativar o outro exemplo. A conta A muda, C é adicionada, B permanece fora do escopo e D é mantida apesar de ausente no lote. Cada posição carrega sua origem; o retrato anterior continua legível. O exercício permite uma ativação por carregamento e a descarta ao recarregar. Consulta não oferece essa rota; o seletor não é autenticação nem autorização real.

Somente os CSVs exatos incorporados ao HTML chegam ao exercício. Não há upload, confirmação de cobertura, atualização do caixa, vínculo, baixa, rede, persistência ou dados reais. A cobertura escolhida para o caixa é independente do retrato do exercício.

Reproduza em outro checkout do SHA completo de fonte publicado no índice, usando as dependências travadas:

```sh
node --test tests/*.test.mjs
node scripts/build-offline.mjs <SHA-completo-da-fonte> /caminho/novo/lavic-demo-04.html
node tests/offline.mjs /caminho/novo/lavic-demo-04.html /caminho/evidencia --import-preview --batch-comparison --batch-activation
```
