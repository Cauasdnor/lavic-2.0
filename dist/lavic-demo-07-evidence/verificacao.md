# Verificação — Demo 07 offline

- Fonte: `23c099f8901111185cba933dfbf5fb9c1ef83384`. HTML SHA-256: `aede2a5075f8111b64376cdf90af3ff33be7db05a04f29f1e57103a6b2e893cf`. Builds em checkouts LF e CRLF produziram bytes idênticos.
- RED: `--residual-projection` falhou na Demo 06 congelada (`0 !== 1`, rota ausente). GREEN: os seis percursos foram executados no HTML fixado. O [relatório](browser.json) contém 80 observações e registra 72 capturas geradas em Chromium 143.0.7499.0. As 15 capturas do residual (cinco casos × 320, 768 e 1440 px) estão neste diretório. Não foram detectados violações pelo axe, tentativas externas ou erros de página.
- Conferidos com o ledger independente: todos os centavos dos 30 dias de cada caso publicável, no consolidado sem compra e à vista e na conta A, além das datas e valores dos mínimos e das folgas quando publicáveis. Os centavos e datas do cronograma, o saldo em aberto e o residual foram verificados separadamente. O conflito mantém os saldos do caso parcialmente pago e não classifica nem publica folga; a recusa não publica série nem hash.
- Aprovação, retrato, cobertura, versão de regras e hash conferidos com Node. Também foram verificados replay, troca de caso, descarte ao recarregar, acesso pelos perfis sintéticos, foco e rolagem contida por teclado, árvore de acessibilidade e isolamento do caixa de Início. Os HTMLs e as evidências das Demos 01 a 06 não foram alterados.
- Node: 105 testes passaram, nenhum pulado, tanto em `UTC` quanto em `America/Sao_Paulo`. Checagem estrita de tipos sem diagnósticos.

Na raiz do repositório, para reproduzir a verificação:

```sh
node tests/offline.mjs dist/lavic-demo-07.html .proof/final --import-preview --batch-comparison --batch-activation --coverage-confirmation --batch-projection --residual-projection
```

Limites: somente dados sintéticos. Nenhum leitor de tela real, outro motor de navegador, backend, autenticação ou autorização de produção foi testado.
