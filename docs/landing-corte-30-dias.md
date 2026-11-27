# O corte dos 30 dias 1.1

Abra o [HTML offline](../dist/lavic-landing-corte-30-dias-1.1.html) diretamente no navegador. Para testar o caminho principal, abra **Ver demonstração**, escolha **Gestor**, abra **Ver demonstração** na demo e siga **Simulação → Comparar opções**. Use somente dados sintéticos. Veja as [evidências da versão](../dist/lavic-landing-corte-30-dias-1.1-evidence/verificacao.md).

## Reproduzir sem importar o histórico da landing anterior

A fonte original é `fcee93b1c89aea6d5cbf804584d061757d788613`; o artefato foi fixado em `82d7c502ae40d6e1eba854f136062abc749ed03f`. O commit de integração `107e35e3ddcc1669be0b7dd20e95c336453d2ce5` contém os mesmos blobs usados na geração. O modo `--reproduzir-1.1` mantém a data e o SHA históricos no banner e só grava a saída se todo o HTML tiver o SHA-256 aprovado. Não requer obter os commits originais. Se o histórico for reescrito, use o SHA completo de um commit com os mesmos insumos, em lugar do SHA de integração abaixo.

```sh
FONTE=107e35e3ddcc1669be0b7dd20e95c336453d2ce5
HTML=dist/lavic-landing-corte-30-dias-1.1.html
SAIDA=$(mktemp -d)
node scripts/build-landing-corte-30-dias.mjs "$FONTE" "$SAIDA/landing.html" --reproduzir-1.1
cmp "$SAIDA/landing.html" "$HTML"
sha256sum "$HTML"
```

Para o teste da landing, com as dependências do lockfile instaladas: `node tests/landing-corte-30-dias.mjs "$HTML" "$SAIDA/landing-evidence"`. O teste avulso da Demo 10.1 e suas opções constam nas evidências da versão.
