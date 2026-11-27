# ADR-044 — Critérios de aceitação do motor de caixa

Estado: decisão local para o MVP sintético, pendente de verificação independente no candidato corrigido. Referência: revisão do candidato `c341a9150c455da6d731b279127bc0b7071a6db1` e regras da Parte 4.

1. O dia zero é fechamento. Um título explicitamente refletido no saldo pode ser omitido por normalização comprovada (ou por indicação explícita acordada no contrato). Um título ainda em aberto com previsão no corte não desaparece: fica pendente. Uma obrigação sem data de saída válida torna a leitura inconclusiva. Não criar uma saída nova no dia zero por conveniência.
2. O principal é único na simulação. À vista e em etapas totalizam o principal; só a prazo admite encargos confirmados. Inconsistência invalida apenas a condição, sem métricas fabricadas. Não comprar continua sendo a referência mesmo sem condições.
3. Se o retrato contém um residual não faturado, não há cobertura completa com confirmação de ausência de pedidos não faturados. Um residual conciliado permanece na série parcial; o conflito fica à vista e bloqueia a conclusão. Não inferir folha ou impostos de títulos sem categoria normalizada.
4. A versão imutável e a referência da premissa aparecem no resultado, no mesmo cálculo que preserva as outras versões, e no hash. Alterar só a versão muda o hash, não os valores. O oráculo original permanece congelado.

Gate: reproduzir falhas com casos sintéticos, corrigir, verificar regressões e obter re-revisão antes de usar o motor na demonstração. Esta decisão não libera dados reais nem implementa importação e reconciliação.
