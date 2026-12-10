/**
 * sync.js — Carrega do MySQL (via API) o estado que as telas exibem.
 *
 * O banco é a única fonte da verdade:
 *  • lista vazia vinda da API  → a tela mostra lista vazia;
 *  • API fora do ar / erro     → o estado NÃO é alterado e o erro é informado (nunca vira "lista vazia");
 *  • nada é mesclado com dados locais, e não existe fallback offline.
 *
 * Ordem de <script>: data.js → auth.js → api.js → sync.js → <módulo>.js
 */
const Sync = (() => {
  const COLECOES = {
    estagiarios:           () => API.getEstagiarios(),
    coordenadores:         () => API.getCoordenadores(),
    tarefas:               () => API.getTarefas(),
    tces:                  () => API.getTCEs(),
    relatorios:            () => API.getRelatorios(),
    pontos:                () => API.getPontos(),
    autoavaliacoes:        () => API.getAutoavaliacoes(),
    avaliacoesCoordenador: () => API.getAvaliacoes(),
    mensagens:             () => API.getMensagens()
  };

  /** Busca TODAS as coleções; só substitui o estado se todas responderem com sucesso. */
  async function pullAll() {
    const nomes = Object.keys(COLECOES);
    const resultados = await Promise.allSettled(nomes.map((n) => COLECOES[n]()));
    const falha = resultados.find((r) => r.status === 'rejected');
    if (falha) {
      const erro = falha.reason;
      return { ok: false, offline: !!erro.offline, erro: erro.message || 'Falha ao consultar o servidor.' };
    }
    const novo = {};
    nomes.forEach((n, i) => { novo[n] = resultados[i].value; });
    GestagioStore.salvar(novo);
    return { ok: true, estado: novo };
  }

  /** Insere/atualiza um item já CONFIRMADO pelo backend no estado em memória. */
  function aplicar(colecao, item) {
    const estado = GestagioStore.carregar();
    const lista = estado[colecao] = estado[colecao] || [];
    const i = lista.findIndex((x) => String(x.id) === String(item.id));
    if (i >= 0) lista[i] = item; else lista.unshift(item);
    GestagioStore.salvar(estado);
    return item;
  }

  function remover(colecao, id) {
    const estado = GestagioStore.carregar();
    estado[colecao] = (estado[colecao] || []).filter((x) => String(x.id) !== String(id));
    GestagioStore.salvar(estado);
  }

  return { pullAll, aplicar, remover };
})();

window.Sync = Sync;
