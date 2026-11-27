# Demonstrações offline do LAVIC

- [Demo 01](lavic-demo-01.html) — primeira versão interativa: o estudo visual estático virou landing, Início com 30 dias de caixa, formulário e comparativo alimentados pelo motor. Só dados sintéticos.
- Fonte: `5a0fdcd` (SHA completo no HTML e no relatório). SHA-256 do HTML: `35ff4aeef00f0b3dc7cda5b900b94848faccf4570df3e33a9f4e399e1ecb2698`.
- [Evidência automatizada](lavic-demo-01-browser.json): 14 observações em Chromium, com verificações a 320, 768 e 1440 px. Sem autenticação, importação real, banco ou teste com leitor de tela.

## Demo 02 — 27/11/2026

- [HTML offline](lavic-demo-02.html): preserva caixa e simulação; adiciona a prévia de CSV com dois exemplos sintéticos, metadados, filtro de linhas e diagnóstico de lote bloqueado. Não recebe arquivos nem altera projeções.
- Fonte: `512d846212761b7606c713b49ef0d116c46e9889`. SHA-256 do HTML: `b16e34b5dcad6135703455dc0f5fb67904c5681eb0d09aff1e266fa45d60a852`.
- [Relatório Chromium/axe](lavic-demo-02-evidence/browser.json) e [verificação da entrega](lavic-demo-02-evidence/verificacao.md). Capturas: [lote válido](lavic-demo-02-evidence/csv-valido-1440.png), [lote bloqueado](lavic-demo-02-evidence/csv-bloqueado-1440.png) e [tabela rolada por teclado a 320 px](lavic-demo-02-evidence/csv-bloqueado-scroll-direita-320.png).
- A Demo 01 e seu relatório permanecem congelados e inalterados.
