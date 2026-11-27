# O corte dos 30 dias 1.1

Abra o [HTML offline](../dist/lavic-landing-corte-30-dias-1.1.html) diretamente no navegador. Clique em **Ver demonstração** na landing e novamente em **Ver demonstração** na tela de entrada da demo. Em **Início**, confirme que **Gestor** já está selecionado como perfil sintético e siga **Simulação → Comparar opções**. Use somente dados sintéticos. Veja as [evidências da versão](../dist/lavic-landing-corte-30-dias-1.1-evidence/verificacao.md).

## Reproduzir sem importar o histórico da landing anterior

A fonte original é `fcee93b1c89aea6d5cbf804584d061757d788613`; o artefato foi fixado em `82d7c502ae40d6e1eba854f136062abc749ed03f`. Esses SHAs registram a origem e não são necessários para reproduzir. Execute da raiz de um checkout que contenha a integração 1.1: o gerador lê os insumos gravados em `HEAD`, inclusive após squash. O modo `--reproduzir-1.1` mantém a data e o SHA históricos no banner e só grava em um caminho novo se todo o HTML tiver o SHA-256 aprovado.

```sh
FONTE=$(git rev-parse HEAD)
HTML=dist/lavic-landing-corte-30-dias-1.1.html
SAIDA=$(mktemp -d)
node scripts/build-landing-corte-30-dias.mjs "$FONTE" "$SAIDA/landing.html" --reproduzir-1.1
cmp "$SAIDA/landing.html" "$HTML"
sha256sum "$HTML"
```

Para o teste da landing, com as dependências do lockfile instaladas: `node tests/landing-corte-30-dias.mjs "$HTML" "$SAIDA/landing-evidence"`. O teste avulso da Demo 10.1 e suas opções constam nas evidências da versão.
