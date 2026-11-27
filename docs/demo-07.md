# Demo 07 — residual não faturado

Abra `dist/lavic-demo-07.html` diretamente no navegador, sem servidor. Em **Ver demonstração → Residual não faturado**, como Gestor ou Financeiro, escolha um caso e acione **Calcular projeção residual**.

| Caso sintético | O que observar |
| --- | --- |
| Título parcialmente pago | R$ 8,70 ainda em aberto no título; residual de R$ 65,65, com R$ 27,89 em 04/03/2024 e R$ 37,76 no dia 30 (01/04/2024). |
| Título quitado | O aberto cai a zero. O mesmo residual de R$ 65,65 mantém o cronograma. |
| Pedido sem residual | Nenhuma saída de residual programada; permanece o título com R$ 8,70 em aberto. |
| Conflito de cobertura | O checklist confirma ausência apesar do residual positivo. Os mesmos saldos conhecidos do caso parcialmente pago ficam preliminares, sem classificação ou folga sobre a reserva. |
| Atestação incompleta | Projeção recusada sem série nem hash do resultado. |

Abra **Ver saldos do residual dia a dia** para comparar 30 datas sem compra, à vista e na conta A. O residual afeta o consolidado, não a conta. A aprovação arquivada, o retrato e a cobertura são específicos da carteira do exercício. Trocar o caso limpa o resultado; o caixa de **Início** e o exercício **Projeção do lote** não são alterados.

O HTML contém só entradas sintéticas fechadas. Não recebe arquivos; a prévia XLSX continua sendo um utilitário local separado. Não há autenticação real, persistência, banco, envio ou aprovação para produção. Recarregar reinicia o exercício.
