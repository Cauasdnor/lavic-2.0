# Motor de caixa — fase 1

`src/engine.ts` exporta `project(input: ProjectionInput): Projection`. A função é pura: recebe datas e versões explícitas, não consulta relógio, rede ou armazenamento e não altera a entrada. Os rótulos descrevem a projeção; nenhum autoriza compra.

## Contrato

- Datas civis de Brasília no formato `YYYY-MM-DD`, sem hora ou regra de dia útil. `baseDate` representa o fechamento (dia zero); a série cobre os 30 dias civis seguintes. `evaluationDate` não precede `baseDate` e valida vigência das confirmações e datas simuladas. Atrasos do fluxo são avaliados no corte do retrato, não pelo relógio nem pela data de simulação.
- Posições carregam o saldo por conta no fechamento. Só saldos conciliados e movimentos das contas conciliadas entram na série; saldo não conciliado, ausência de posições e conta desconhecida bloqueiam a conclusão. Conta prevista omitida, nula ou vazia afeta só o consolidado. Transferências já chegam como duas pernas normalizadas, com contas conhecidas e valores opostos na mesma data; o motor não procura vínculos.
- Movimentos usam identidade normalizada única, valor em aberto positivo, vencimento e data esperada (nula se desconhecida). Não se presume baixa nem nova data. No dia zero não se soma movimento: título já refletido no fechamento deve ser omitido na normalização ou vir com `reflectedInOpening: true`; título ainda em aberto com previsão no corte fica pendente. Títulos vencidos antes do corte ainda em aberto precisam de nova data confirmada após o corte. Recebíveis assim reprogramados só entram com a política habilitada; obrigações sem data utilizável bloqueiam a conclusão. `residual` é a parte ainda não convertida em títulos nem cancelada, já calculada a montante; quando não conciliada, não entra no fluxo e bloqueia a conclusão.
- A cobertura versionada reúne saldo conciliado, atrasos, folha, impostos e pedidos não faturados. Só `confirmed` e `confirmed-absent`, do mesmo retrato e com `confirmedOn <= evaluationDate <= validThrough`, são elegíveis. `confirmed-absent` para `unbilledOrders` contradiz um `residual` no retrato: a pendência `coverage-conflict` bloqueia a conclusão, mas o residual conciliado e com data utilizável permanece na série parcial. Não se infere folha nem impostos de títulos sem categoria normalizada.
- Reserva explícita em centavos, inclusive zero. Valores são inteiros seguros, com acumulação exata e rejeição de saída que não caiba em um inteiro seguro. Folga é o menor saldo consolidado menos a reserva, com primeiro dia em empate.
- `none` é a referência mesmo sem condições. `purchasePrincipalCents` é o principal único e positivo; o `priceCents` de cada condição confirmada deve corresponder a ele. À vista há uma saída; em etapas, lotes explícitos: ambos somam somente o principal e têm `feesCents: 0`. Só a prazo a soma pode incluir encargos confirmados. As datas devem ser posteriores ao corte e não anteriores à avaliação. O motor não inventa parcelas nem distribui arredondamento; recebe os valores já fechados. Uma condição ausente ou inconsistente retorna apenas `missing-conditions` para aquela opção. Saídas simuladas sem conta afetam só o consolidado. Pagamentos no dia 30 entram no cálculo; posteriores aparecem em `after`, sem reduzir o saldo no horizonte.
- Prioridade: `missing-conditions`, `inconclusive`, `negative-balance`, `below-reserve`, `at-reserve`, `above-reserve`. As séries `inconclusive` são parciais e vêm com pendências; não sustentam uma conclusão.
- `premise: { id, version }` identifica a premissa por referência e versão imutável explícitas. A projeção devolve essa referência e preserva as versões de retrato, cobertura, premissa e regras (`1.1`). `inputHash` usa SHA-256 do JSON UTF-8 compacto de `{ rulesVersion, input }`, incluindo a premissa inteira. Alterar só a versão muda o hash, não os valores calculados. Chaves são ordenadas sem regras de localidade; posições por ID da conta, movimentos por ID e pagamentos por data e valor. Campos opcionais `undefined` são omitidos pelo JSON.

## Verificação local

Da raiz, execute `node --test` e `python3 tests/oracle.py` (Node com execução nativa de TypeScript e Python 3, sem dependências do projeto). O teste chama o oráculo Python original e compara os **120 pontos diários** e os resumos dos quatro cenários. Todos têm pior dia em `2026-11-28`:

| Cenário | Menor saldo (¢) | Folga (¢) | Parcelas futuras |
|---|---:|---:|---:|
| Não comprar | 3.120.000 | 1.120.000 | 0 |
| À vista | −880.000 | −2.880.000 | 0 |
| A prazo | 3.120.000 | 1.120.000 | 2 |
| Em etapas | 1.120.000 | −880.000 | 1 |

RED: a suíte falhou inicialmente na asserção dos quatro cenários (motor vazio), depois nas asserções de cobertura, classificação e pendências, e finalmente em condições, replay e validação. GREEN: verificação da suíte completa, inclusive limites de ±1 centavo, dia 30/31 e hash de um envelope sintético calculado separadamente em Python. Aplicação visual, importação, reconciliação de origem e uso de dados reais não fazem parte desta fase.

### Regressões do gate (ADR-044)

`node --test --test-name-pattern='gate:'` executa as quatro regressões. Cada teste falhou antes da respectiva correção:

| Caso | RED observado | GREEN verificado |
|---|---|---|
| Fechamento de 100¢, reserva de 20¢ e obrigação aberta de 90¢ no corte | `above-reserve` em vez de `inconclusive` | Pendência bloqueante sem debitar 90¢; título explicitamente refletido ou omitido na normalização não gera pendência |
| Principal comum e encargos | À vista com 3¢ de encargos produzia `below-reserve` com métricas | Apenas a condição inválida retorna `missing-conditions`, sem métricas; a prazo com encargos confirmados e `none` continuam válidos |
| Residual conciliado de 90¢ e ausência confirmada de pedidos não faturados | `below-reserve` em vez de `inconclusive` | Conflito bloqueante; a série parcial mantém o saldo de 10¢ após pagar o residual |
| Premissa versionada | `result.premise` era `undefined` | Referência e versões presentes; trocar só a versão muda o hash sem mudar o cálculo |

O oráculo financeiro original permanece inalterado. A demonstração continua fora deste commit e depende de re-revisão independente.
