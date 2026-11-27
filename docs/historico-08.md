# LAVIC — histórico e reexecução sintética

Ponto de partida: Demo 07 (`a11eb77`), congelada. Plano mestre T11, §7.4 e ADR-35. Neste recorte, modelar o histórico local de resultados de um lote revisado, sem UI, banco, publicação ou dados reais.

- Usar `projectActivatedReview` como única fonte do resultado. Arquivar os insumos aprovados (incluindo bytes exatos), a referência de empresa, retrato, cobertura, premissa, versão das regras, cronograma, hash e resultado. Recusa não é resultado financeiro e não entra no histórico; uma série preliminar continua preliminar. Usar envelope serializável de versão explícita; manter os arquivos gerados de testes separados da demo.
- Reexecutar estritamente as entradas arquivadas, nunca buscar cobertura/premissas mais recentes. Divergência em conteúdo ou versão de regras torna replay indisponível com diagnóstico, sem sobrescrever o resultado antigo. Leitura/listagem recebe contexto sintético explícito de empresa e filtros por retrato e cobertura; declarações sintéticas não substituem autenticação e RLS. A estrutura deste recorte não é armazenamento durável de produção.
- TDD com o ledger congelado: mesmo retrato, duas coberturas; versão antiga reproduz hash e centavos originais após novo registro; exibição correta de inconclusivo, recusa e divergência; contexto de outra empresa não lista nem reexecuta o registro; não há referências mutáveis aos insumos. Executar toda a suíte Node e verificar `dist` idêntico ao pin inicial. Commit local sem push.

## Uso local (Node)

Importe `ResultArchive` e `replayArchivedResult` de `src/import/result-archive.ts`.

- `new ResultArchive()` abre um histórico em memória. `record(context, input)` recebe o mesmo `ActivatedReviewInput` do adaptador de projeção e exige `{ synthetic: true, companyId }` da empresa do lote e do retrato. Em caso de sucesso, retorna `status: 'recorded'` e `entry`; repetir o mesmo envelope não cria outra entrada. A cobertura parcial e a classificação `inconclusive` permanecem no resultado. Recusas não criam entradas.
- `list(context, { snapshotVersion, coverageVersion })` lista somente registros da empresa em ordem de registro. Os filtros são opcionais; `coverageVersion: null` seleciona apenas os resultados sem checklist registrado. `read(context, id)` devolve uma cópia independente, ou `undefined` quando não encontrado no escopo.
- `replay(context, id)` reexecuta uma entrada do histórico. Para reexecutar fora da instância, use `replayArchivedResult(context, JSON.stringify(entry))`. Nenhuma das duas operações modifica o histórico. O único motor suportado é o das regras em execução: se a versão arquivada for diferente, a reexecução fica indisponível, sem recorrer à versão atual para substituir o resultado.

O envelope `lavic-result-archive-v1` armazena `format`, `input` e `result` nessa ordem, mais `id` (SHA-256 da representação JSON UTF-8 dos três campos, sem `id`). Preserve a ordem dos campos e os bytes do CSV, representados em Base64; a ordem do retrato também participa do hash de aprovação. O ID do envelope identifica o registro completo e não substitui `result.projection.inputHash`, que identifica a entrada do motor. O replay verifica a integridade, a versão das regras e a igualdade do resultado completo (proveniência, pendências, cronograma, séries, centavos e hash), sem procurar cobertura ou premissa mais recente.

Este módulo não persiste nem publica resultados. Contexto sintético e digest detectam erros de escopo e corrupção acidental; não autenticam usuários nem assinam arquivos. Não use com dados reais. A Demo 07 não muda.

Verificação: `node --test tests/result-archive.test.mjs` (inclui o ledger congelado) e `node --test tests/*.test.mjs`.
