# Motor de caixa — fase 1

`src/engine.ts` exporta `project(input: ProjectionInput): Projection`. A função é pura: recebe datas e versões explícitas, não consulta relógio, rede ou armazenamento e não altera a entrada. Os rótulos descrevem a projeção; nenhum autoriza compra.

## Contrato

- Datas civis de Brasília no formato `YYYY-MM-DD`, sem hora ou regra de dia útil. `baseDate` representa o fechamento (dia zero); a série cobre os 30 dias civis seguintes. `evaluationDate` não precede `baseDate` e valida vigência das confirmações e datas simuladas. Atrasos do fluxo são avaliados no corte do retrato, não pelo relógio nem pela data de simulação.
- Posições carregam o saldo por conta no fechamento. Só saldos conciliados e movimentos das contas conciliadas entram na série; saldo não conciliado, ausência de posições e conta desconhecida bloqueiam a conclusão. Conta prevista omitida, nula ou vazia afeta só o consolidado. Transferências já chegam como duas pernas normalizadas, com contas conhecidas e valores opostos na mesma data; o motor não procura vínculos.
- Movimentos usam identidade normalizada única, valor em aberto positivo, vencimento e data esperada (nula se desconhecida). Não se presume baixa nem nova data. Movimentos do dia zero não são somados ao fechamento; títulos anteriores ao corte ainda em aberto precisam de nova data confirmada após o corte. Recebíveis assim reprogramados só entram com a política habilitada; obrigações sem data válida bloqueiam a conclusão. `residual` é a parte ainda não convertida em títulos nem cancelada, já calculada a montante; quando não conciliada, não entra no fluxo e bloqueia a conclusão.
- A cobertura versionada reúne saldo conciliado, atrasos, folha, impostos e pedidos não faturados. Só `confirmed` e `confirmed-absent`, do mesmo retrato e com `confirmedOn <= evaluationDate <= validThrough`, completam a cobertura.
- Reserva explícita em centavos, inclusive zero. Valores são inteiros seguros, com acumulação exata e rejeição de saída que não caiba em um inteiro seguro. Folga é o menor saldo consolidado menos a reserva, com primeiro dia em empate.
- `none` é a referência. As outras opções precisam de cronograma confirmado: uma saída à vista ou parcelas/lotes explícitos, somando preço mais encargos. As datas devem ser posteriores ao corte e não anteriores à avaliação. O motor não inventa parcelas nem distribui arredondamento; recebe os valores já fechados. Sem condição utilizável, retorna apenas `missing-conditions`. Saídas simuladas sem conta afetam só o consolidado. Pagamentos no dia 30 entram no cálculo; posteriores aparecem em `after`, sem reduzir o saldo no horizonte.
- Prioridade: `missing-conditions`, `inconclusive`, `negative-balance`, `below-reserve`, `at-reserve`, `above-reserve`. As séries `inconclusive` são parciais e vêm com pendências; não sustentam uma conclusão.
- `inputHash` usa SHA-256 do JSON UTF-8 compacto de `{ rulesVersion, input }`. Chaves são ordenadas sem regras de localidade; posições por ID da conta, movimentos por ID e pagamentos por data e valor. Campos opcionais `undefined` são omitidos pelo JSON. O resultado traz versões de retrato, cobertura e regras.

## Verificação local

Da raiz, execute `node --test` e `python3 tests/oracle.py` (Node com execução nativa de TypeScript e Python 3, sem dependências do projeto). O teste chama o oráculo Python original e compara os **120 pontos diários** e os resumos dos quatro cenários. Todos têm pior dia em `2026-11-28`:

| Cenário | Menor saldo (¢) | Folga (¢) | Parcelas futuras |
|---|---:|---:|---:|
| Não comprar | 3.120.000 | 1.120.000 | 0 |
| À vista | −880.000 | −2.880.000 | 0 |
| A prazo | 3.120.000 | 1.120.000 | 2 |
| Em etapas | 1.120.000 | −880.000 | 1 |

RED: a suíte falhou inicialmente na asserção dos quatro cenários (motor vazio), depois nas asserções de cobertura, classificação e pendências, e finalmente em condições, replay e validação. GREEN: verificação da suíte completa, inclusive limites de ±1 centavo, dia 30/31 e hash de um envelope sintético calculado separadamente em Python. Aplicação visual, importação, reconciliação de origem e uso de dados reais não fazem parte desta fase.
