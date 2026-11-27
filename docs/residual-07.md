# LAVIC — saldo não faturado de pedidos (recorte sintético)

Base: fd8dcbd (XLSX local), sem alterar `dist`, demos, ativação ou projeção. Plano mestre §4 e §7.4, ADR-06/17 ainda sujeitos a QA antes da liberação. Primeiro validar a regra isolada, sem liberar conclusões de caixa.

- Registrar evidência sintética explícita por empresa, retrato e pedido. Cada título vinculado é identificado por fonte, direção, ID estável e parcela; valor convertido confirmado separado do aberto. Cancelamento confirmado da parte ainda não faturada é outro registro identificável. Nunca inferir vínculos por datas ou valores. Residual = valor assumido − valores convertidos confirmados − cancelamentos confirmados da parte não convertida. Baixa reduz apenas valor aberto do título e não recria residual. Não emitir saída para zero.
- Validar valores em centavos seguros e somas exatas. Exigir cronograma explícito para residual positivo, somando exatamente o residual antes de considerá-lo conciliado. Evidência ausente/ambígua, duplicidade, total excedente e divergência de cronograma deixam o caso pendente, sem fabricar fluxo ou classificar caixa. Nenhum valor de checklist vira lançamento.
- Primeiro congelar casos com valores independentes e executar RED. Implementar TypeScript puro em `src/import/residual.ts`; documentar limites e código de diagnósticos. Rodar full Node tests e comparar `dist` com fd8dcbd. Commit local, nada de push ou dados reais.

## Contrato isolado

`calculateResidual(input)` recebe um pedido sintético por vez. O envelope da evidência deve repetir exatamente empresa, versão do retrato, pedido e data-base. `complete` atesta que as duas listas (vínculos e cancelamentos) estão completas; uma lista vazia só atesta ausência nesse envelope. O cálculo não autentica a atestação nem verifica uso do mesmo título em pedidos diferentes. Esses controles ficam para a integração. Não lê CSV, XLSX ou cobertura.

- Vínculos confirmados usam chave `[fonte, direção, ID, parcela]`; apenas títulos a pagar (`P`) são aceitos neste recorte. `convertedCents` é positivo e `openCents` fica entre zero e o convertido. Cancelamentos confirmam apenas a parte não convertida, têm ID próprio, valor positivo, responsável e data civil até a data-base, inclusive. A função não deduz esses registros de valores, datas, baixas ou do desaparecimento de linhas.
- `reconciled` devolve centavos, evidência copiada e cronograma explícito, com uma quantia positiva por data civil estritamente posterior à data-base. Datas repetidas ficam pendentes (agregação por dia deve ser explícita na entrada). Não há limite de 30 dias aqui. `zero` conserva os totais de auditoria, sem cronograma; um cronograma não vazio contradiz zero. `pending` devolve apenas o primeiro diagnóstico, sem quantia ou cronograma publicável. Nenhum dos estados gera lançamento ou classificação de caixa.

| Diagnóstico | Condição |
| --- | --- |
| `invalid-context`, `invalid-assumed-amount` | Contexto não sintético ou malformado; valor assumido fora dos centavos inteiros seguros e não negativos. |
| `missing-evidence`, `scope-mismatch` | Inventário ausente/incompleto; envelope pertence a outro contexto. |
| `unconfirmed-evidence` | Vínculo ou cancelamento sem confirmação explícita. |
| `invalid-title`, `duplicate-title` | Chave ou valores incompatíveis; mesma chave de título repetida. |
| `invalid-cancellation`, `duplicate-cancellation` | ID, quantia, data ou responsável inválido; mesmo ID repetido. |
| `deductions-exceed-order` | Conversões e cancelamentos confirmados somam mais que o assumido. |
| `missing-schedule`, `invalid-schedule`, `schedule-mismatch` | Cronograma ausente para saldo positivo, item/data inválido ou total divergente. |

## Evidência sintética

O caso congelado em `e409dee` calcula `12.345 − 3.001 − 2.002 − 777 = 6.565` centavos, com `870` centavos ainda em aberto nos títulos. Cronograma: `2.789 + 3.776 = 6.565`. Zerar o aberto mantém o residual em `6.565`. As oito provas falharam com a implementação vazia e passaram em `TZ=UTC` e `TZ=Pacific/Honolulu` com `node --test tests/residual.test.mjs`. A suíte `node --test tests/*.test.mjs` passou com 95 testes, sem saltos. `git diff --exit-code fd8dcbd -- dist src/import/project.ts src/import/activate.ts src/engine.ts src/offline.tsx package.json package-lock.json` não apontou mudanças. O `tsc` separado não foi executado: o limite de tamanho do guard impediu iniciar o compilador local; os testes Node executaram o módulo diretamente.
