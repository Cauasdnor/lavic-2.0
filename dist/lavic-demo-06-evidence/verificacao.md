# Verificação — Demo 06 offline

- Fonte: `3b16b46f747fe34a72329de664509ba7a4d06a79`. HTML SHA-256: `a4083621259e5d376a87ff6e39059f7dd7a8c911664e328cf2e38d3132fc0dc8`. Builds de checkouts LF e CRLF produziram exatamente os mesmos bytes.
- RED: `--batch-projection` falhou na Demo 05 congelada (`0 !== 1`, rota ausente). GREEN: HTML final executou os cinco percursos, conforme o [relatório](browser.json). São 65 observações no Chromium 143.0.7499.0, com 57 capturas geradas (as 15 de projeção estão neste diretório), sem violações detectadas pelo axe, tentativas externas ou erros de página. As cinco leituras foram exercitadas a 320, 768 e 1440 px.
- O saldo de cada um dos 30 dias sem compra e à vista, os mínimos e as folgas foram confrontados com o ledger independente. Com confirmação vigente: mínimo sem compra de −R$ 9,99 em 04/03/2024 e à vista de −R$ 19,99 em 05/03/2024. Nas séries parciais esses valores são conhecidos, sem classificação ou folga conclusiva. A recusa por falta de atestação não apresenta série nem hash de resultado.
- Versões e hashes conferidos com Node; troca de opção remove o resultado anterior, e reexecutar o pin reproduz o hash. Também foram exercitados foco por teclado, rolagem horizontal contida a 320 px, nomes/papéis na árvore de acessibilidade, isolamento do caixa de Início e descarte ao recarregar.
- Node: 80 testes passaram, nenhum pulado, tanto em `UTC` quanto em `America/Sao_Paulo`. A suíte inclui as recusas para cobertura de outra empresa ou retrato, além do oráculo Python do Início no teste de navegador. Checagem estrita de tipos sem diagnósticos.

Comando do HTML final, a partir da raiz:

```sh
node tests/offline.mjs dist/lavic-demo-06.html .proof/final --import-preview --batch-comparison --batch-activation --coverage-confirmation --batch-projection
```

Limites: offline e sintético; sem teste com leitor de tela real, outro motor de navegador, backend, autenticação ou autorização de produção.
