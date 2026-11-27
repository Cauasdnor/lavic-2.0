# Demonstrações offline do LAVIC

**O corte dos 30 dias 1.1:** [HTML offline](lavic-landing-corte-30-dias-1.1.html) · [evidências da versão](lavic-landing-corte-30-dias-1.1-evidence/verificacao.md) · [reprodução a partir da integração](../docs/landing-corte-30-dias.md). A landing inclui a Demo 10.1 inalterada, com dados sintéticos. Fonte original: `fcee93b1c89aea6d5cbf804584d061757d788613`. SHA-256: `f73a4b0adcf8f860ccda130c8454af93da026f0562ea886a8a8b908447c9be26`.

- [Demo 01](lavic-demo-01.html) — primeira versão interativa: o estudo visual estático virou landing, Início com 30 dias de caixa, formulário e comparativo alimentados pelo motor. Só dados sintéticos.
- Fonte: `5a0fdcd` (SHA completo no HTML e no relatório). SHA-256 do HTML: `35ff4aeef00f0b3dc7cda5b900b94848faccf4570df3e33a9f4e399e1ecb2698`.
- [Evidência automatizada](lavic-demo-01-browser.json): 14 observações em Chromium, com verificações a 320, 768 e 1440 px. Sem autenticação, importação real, banco ou teste com leitor de tela.

## Demo 02 — 27/11/2026

- [HTML offline](lavic-demo-02.html): preserva caixa e simulação; adiciona a prévia de CSV com dois exemplos sintéticos, metadados, filtro de linhas e diagnóstico de lote bloqueado. Não recebe arquivos nem altera projeções.
- Fonte: `512d846212761b7606c713b49ef0d116c46e9889`. SHA-256 do HTML: `b16e34b5dcad6135703455dc0f5fb67904c5681eb0d09aff1e266fa45d60a852`.
- [Relatório Chromium/axe](lavic-demo-02-evidence/browser.json) e [verificação da entrega](lavic-demo-02-evidence/verificacao.md). Capturas: [lote válido](lavic-demo-02-evidence/csv-valido-1440.png), [lote bloqueado](lavic-demo-02-evidence/csv-bloqueado-1440.png) e [tabela rolada por teclado a 320 px](lavic-demo-02-evidence/csv-bloqueado-scroll-direita-320.png).
- A Demo 01 e seu relatório permanecem congelados e inalterados.

## Demo 03 — 27/11/2026

- [HTML offline](lavic-demo-03.html): **Comparar lotes** mostra posições anteriores e propostas lado a lado, com origem, filtro de diferenças e diagnóstico de lote bloqueado sem proposta. Só exemplos sintéticos; não confirma baixa nem altera o caixa.
- Fonte: `3ed703acffe38c0c956fa76ff0a8d0a096b6d5b2`. SHA-256 do HTML: `e8e4f3dd5b94aa5cf64677b7588d7fefefe600628ed813fe6a2c11a9c6e75fe1`.
- [Relatório Chromium/axe](lavic-demo-03-evidence/browser.json), [verificação da entrega](lavic-demo-03-evidence/verificacao.md) e capturas: [revisão](lavic-demo-03-evidence/lotes-revisao-1440.png), [bloqueio](lavic-demo-03-evidence/lotes-bloqueado-1440.png) e [rolagem por teclado](lavic-demo-03-evidence/lotes-rolagem-320.png).
- Demos 01 e 02 e suas evidências permanecem inalteradas.

## Demo 04 — 27/11/2026

- [HTML offline](lavic-demo-04.html): **Ativar lote** cria um novo retrato do exercício somente após revisão e confirmação explícita. O anterior permanece disponível, a cobertura da nova versão fica não confirmada e o caixa não muda. O lote bloqueado só oferece diagnóstico.
- Fonte: `38c37107ad03b437e45ea8fb10bdebe29b02447f`. SHA-256 do HTML: `8ac2137dda149f8462f83190b938e51b93a0be36df527cc1aa856d2a83f5db0a`.
- [Relatório Chromium/axe](lavic-demo-04-evidence/browser.json), [verificação](lavic-demo-04-evidence/verificacao.md) e capturas: [revisão](lavic-demo-04-evidence/ativacao-revisao-1440.png), [bloqueio](lavic-demo-04-evidence/ativacao-bloqueada-1440.png) e [retrato ativado](lavic-demo-04-evidence/ativacao-concluida-1440.png).
- Demos 01 a 03 e suas evidências permanecem inalteradas.

## Demo 05 — 27/11/2026

- [HTML offline](lavic-demo-05.html): após ativar o lote apto, **Confirmar cobertura** abre um checklist separado. Só o registro explícito cria uma versão do exercício. Zero e ausência são distintos; estimativa e confirmação vencida mantêm a leitura parcial. A versão anterior fica em memória e o caixa não muda.
- Fonte: `3d7aef8ab70982becf13e90f366d77356e6d0f06`. SHA-256 do HTML: `b1bf314af9968ffb96a492ffe21b7f47be55913906bf3cb43a50cb60acd3f818`.
- [Relatório Chromium/axe](lavic-demo-05-evidence/browser.json), [verificação](lavic-demo-05-evidence/verificacao.md) e capturas: [sem confirmação](lavic-demo-05-evidence/cobertura-nao-confirmada-320.png), [revisão](lavic-demo-05-evidence/cobertura-revisao-768.png), [completa](lavic-demo-05-evidence/cobertura-completa-1440.png), [estimada](lavic-demo-05-evidence/cobertura-estimada-1440.png) e [vencida](lavic-demo-05-evidence/cobertura-vencida-1440.png).
- Demos 01 a 04 e suas evidências permanecem inalteradas.

## Demo 06 — 27/11/2026

- [HTML offline](lavic-demo-06.html): **Projeção do lote** reexecuta a aprovação sintética arquivada e mostra 30 dias de caixa sem compra e à vista. A cobertura é fixada ao retrato; ausência, estimativa e vencimento mantêm a leitura preliminar. Sem atestação de saldo, o cálculo é recusado.
- Fonte: `3b16b46f747fe34a72329de664509ba7a4d06a79`. SHA-256 do HTML: `a4083621259e5d376a87ff6e39059f7dd7a8c911664e328cf2e38d3132fc0dc8`.
- [Relatório Chromium/axe](lavic-demo-06-evidence/browser.json), [verificação](lavic-demo-06-evidence/verificacao.md) e capturas: [cobertura completa](lavic-demo-06-evidence/projecao-complete-1440.png), [estimada](lavic-demo-06-evidence/projecao-estimated-768.png) e [recusa](lavic-demo-06-evidence/projecao-refused-320.png).
- Demos 01 a 05 e suas evidências permanecem inalteradas.

## Demo 07 — 27/11/2026

- [HTML offline](lavic-demo-07.html): **Residual não faturado** separa aberto dos títulos, residual programado e caixa por conta em cinco casos sintéticos. O conflito de cobertura preserva os saldos conhecidos sem conclusão; a recusa não mostra série nem hash.
- Fonte: `23c099f8901111185cba933dfbf5fb9c1ef83384`. SHA-256 do HTML: `aede2a5075f8111b64376cdf90af3ff33be7db05a04f29f1e57103a6b2e893cf`.
- [Como testar](../docs/demo-07.md), [relatório Chromium/axe](lavic-demo-07-evidence/browser.json), [verificação](lavic-demo-07-evidence/verificacao.md) e capturas: [título parcialmente pago](lavic-demo-07-evidence/residual-partial-1440.png), [conflito](lavic-demo-07-evidence/residual-conflict-768.png) e [recusa](lavic-demo-07-evidence/residual-refused-320.png).
- Demos 01 a 06, suas evidências e o caixa histórico permanecem inalterados.

## Demo 08 — 27/11/2026

- [HTML offline](lavic-demo-08.html): **Resultados anteriores** filtra dois registros do mesmo retrato e reexecuta cada um com sua própria cobertura. O registro completo conserva seu resultado mesmo com cobertura posterior disponível; o registro parcial continua preliminar, sem conclusão sobre a reserva.
- Fonte: `62d63e5977905bb2b60e1b1512d4878ef9f72e3c`. SHA-256 do HTML: `95c0585a8c774c351a15e09aae093e139132f424eb9932f0ae86a09403920c79`.
- [Como testar](../docs/demo-08.md), [relatório Chromium/axe](lavic-demo-08-evidence/browser.json), [verificação](lavic-demo-08-evidence/verificacao.md) e capturas: [lista](lavic-demo-08-evidence/historico-lista-1440.png), [leitura preliminar](lavic-demo-08-evidence/historico-preliminar-768.png) e [registro reexecutado](lavic-demo-08-evidence/historico-reexecutado-320.png).
- Demos 01 a 07 e todas as suas evidências permanecem inalteradas.

## Demo 09 — 27/11/2026

- [HTML offline](lavic-demo-09.html): **Acessos**, no perfil sintético **Gestor**, demonstra revisão, concessão, revogação e restauração explícita de vínculos fictícios. A trilha registra apenas mudanças concluídas na empresa selecionada. As alterações não afetam o caixa e desaparecem ao recarregar.
- Fonte: `015b7d415dbc6273b045e777cfe862a84cbdc615`. SHA-256 do HTML: `6e27d92dcb9b6eaab90840b39b388a98532802c9be7b27c6b58b89408a84e30b`.
- [Como testar](../docs/demo-09.md), [relatório Chromium/axe](lavic-demo-09-evidence/browser.json), [verificação](lavic-demo-09-evidence/verificacao.md) e capturas: [revisão](lavic-demo-09-evidence/acessos-revisao-320.png), [auditoria](lavic-demo-09-evidence/acessos-auditoria-1440.png) e [recusa](lavic-demo-09-evidence/acessos-recusado-768.png).
- Demos 01 a 08 e todas as suas evidências permanecem inalteradas.

## Demo 10 — 27/11/2026

- [HTML offline](lavic-demo-10.html): **Início → Simular compra → Comparar opções**. Em telas estreitas, **Outras rotas** reúne os exercícios secundários. O **Comparativo** resume o menor saldo e sua data, a situação da reserva quando válida e o total a pagar após 30 dias. A tabela completa fica disponível sob demanda.
- Fonte: `8adcfb5c7e4729e5ca3b3fae3dfb86c69e0c4534`. SHA-256 do HTML: `8baead54dc06ecc1b6e873f3a2ae96382493107cc791206dfe01bf7138ddf731`.
- [Como testar](../docs/demo-10.md), [relatório Chromium/axe](lavic-demo-10-evidence/browser.json) e [verificação](lavic-demo-10-evidence/verificacao.md). Capturas: [Início a 320 × 740](lavic-demo-10-evidence/gestor-inicio-dobra-320.png), [cobertura parcial](lavic-demo-10-evidence/gestor-inicio-parcial-dobra-320.png) e [Comparativo móvel](lavic-demo-10-evidence/gestor-comparativo-resumo-320.png).
- Demos 01 a 09 e todas as suas evidências permanecem inalteradas.

## Demo 10.1 — 27/11/2026

- [HTML offline](lavic-demo-10.1.html): corrige a perda de foco na tabela do Comparativo ao redimensionar e no seletor de cobertura do Início ao fechar **Outras rotas**.
- Fonte: `a7713e59cd91513ca99dc15fb8108d6c36d8ce6d`. SHA-256 do HTML: `e9403510455c2a20813789afea7d081dea80ac4881fdb947eea8f9278da330fc`.
- [Como testar e verificação](lavic-demo-10.1-evidence/verificacao.md), [relatório Chromium/axe](lavic-demo-10.1-evidence/browser.json) e capturas do [foco na tabela](lavic-demo-10.1-evidence/gestor-foco-tabela-redimensionada-320.png) e do [foco no seletor](lavic-demo-10.1-evidence/gestor-foco-cobertura-320.png).
- Demos 01 a 10 e todas as suas evidências permanecem inalteradas.
