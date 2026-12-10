/**
 * navegacao.js
 * Centraliza a navegação das telas internas do Gestágio.
 *
 * REGRA:
 * - VOLTAR = retorna para a tela anterior do sistema.
 * - SAIR   = encerra a sessão e vai para o login.
 *
 * O login usa location.replace() após uma autenticação bem-sucedida,
 * portanto a tela de login não fica como "tela anterior" do sistema.
 */

const ROTAS_PRINCIPAIS = {
  instituicao: "instituicao.html",
  empresa: "empresa.html",
  coordenador: "coordenador.html",
  estagiario: "estagiario.html"
};

function obterUsuarioLogado() {
  return (window.Sessao && Sessao.usuario()) || {};
}

/**
 * Retorna à tela anterior sem mandar o usuário para o login.
 * Se a tela foi aberta diretamente, usa a tela principal do perfil
 * como fallback.
 */
function voltarTelaAnterior(evento) {
  if (evento) evento.preventDefault();

  const paginaAnterior = document.referrer;

  try {
    const urlAnterior = paginaAnterior
      ? new URL(paginaAnterior, window.location.href)
      : null;

    const mesmaOrigem = urlAnterior && urlAnterior.origin === window.location.origin;
    const anteriorEraLogin = urlAnterior &&
      /(^|\/)(index|senha)\.html$/i.test(urlAnterior.pathname);

    if (mesmaOrigem && !anteriorEraLogin) {
      window.history.back();
      return false;
    }
  } catch (_) {
    // Em caso de referência inválida, usa o fallback abaixo.
  }

  const usuario = obterUsuarioLogado();
  const rota = ROTAS_PRINCIPAIS[String(usuario.tipo || "").toLowerCase()];

  if (rota && !window.location.pathname.endsWith(rota)) {
    window.location.replace(rota);
  }

  return false;
}

/**
 * Única ação que deve levar o usuário ao login.
 */
function sairSistema(evento) {
  if (evento) evento.preventDefault();

  if (window.Sessao) Sessao.encerrar();
  sessionStorage.clear();

  // replace evita que a tela atual permaneça como destino imediato
  // ao navegar novamente pelo histórico.
  window.location.replace("index.html");

  return false;
}
