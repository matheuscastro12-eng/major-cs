# xash3d-fwgs

Cópia do pacote `xash3d-fwgs@1.2.2` do npm (integridade `sha512-N2w5uSs3OXDGuvgryuKO42LbCQUOveYXDUr9NqmbRnjxpEjVKzhHC+4sTJe6zUTPtiIZSCfd+rHpEa92Da4Vwg==`).
Está aqui porque o autor marcou o pacote como "deprecated and will be removed": se ele sair do npm, o projeto continua instalando.

Ficaram de fora `raw.js`, `libref_soft.wasm` e `valve/extras.pk3`, que o GOTV não usa. Nenhum arquivo foi alterado além do `package.json`.

- Motor: [Xash3D FWGS](https://github.com/FWGS/xash3d-fwgs), commit `833df889073b25503f912d85bd030256873f96da`, GPL-3.0-or-later (`LICENSE-GPL-3.txt`).
  Partes dele vêm do SDK do Half-Life e trazem no cabeçalho a restrição da Valve a uso não comercial.
- Porte para o navegador: `webxash3d-fwgs`, commit `7c58854`, MIT segundo o registro do npm.
