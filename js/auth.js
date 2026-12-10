/**
 * auth.js — Sessão do usuário (substitui o antigo cadastro/login em localStorage).
 *
 *  • Credenciais e cadastros vivem SOMENTE no MySQL (via API). Nenhuma senha é guardada aqui.
 *  • O navegador guarda apenas o token de sessão (sessionStorage: some ao fechar a aba) e um
 *    resumo do perfil para exibir nome/tela. Esse resumo NÃO autentica ninguém: toda requisição
 *    é validada pelo backend, que também aplica as permissões de cada perfil.
 */
const Sessao = (() => {
  const K_TOKEN = 'gestagio_token';
  const K_USER = 'gestagio_usuario';
  const K_AVISO = 'gestagio_aviso';
  const lerJSON = (k) => { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } };

  const PAGINAS = { 'empresa.html': 'empresa', 'instituicao.html': 'instituicao', 'coordenador.html': 'coordenador', 'estagiario.html': 'estagiario' };
  const INICIAL = { empresa: 'empresa.html', instituicao: 'instituicao.html', coordenador: 'coordenador.html', estagiario: 'estagiario.html' };

  const api = {
    token: () => sessionStorage.getItem(K_TOKEN),
    usuario: () => lerJSON(K_USER),
    paginaInicial: (tipo) => INICIAL[tipo] || 'index.html',

    iniciar({ token, usuario }) {
      sessionStorage.setItem(K_TOKEN, token);
      sessionStorage.setItem(K_USER, JSON.stringify(usuario));
    },
    atualizarUsuario(usuario) { sessionStorage.setItem(K_USER, JSON.stringify(usuario)); },
    encerrar() {
      sessionStorage.removeItem(K_TOKEN);
      sessionStorage.removeItem(K_USER);
      if (window.GestagioStore) GestagioStore.limpar();
    },
    /** Chamado quando a API responde 401 (sessão expirada/inválida). */
    expirou() {
      api.encerrar();
      sessionStorage.setItem(K_AVISO, 'Sua sessão expirou. Entre novamente.');
      if (!/index\.html$|\/$/.test(location.pathname)) location.replace('index.html');
    },
    avisoPendente() {
      const a = sessionStorage.getItem(K_AVISO);
      sessionStorage.removeItem(K_AVISO);
      return a;
    },
    /** Bloqueia páginas internas sem sessão e páginas de outro perfil. O backend revalida tudo. */
    protegerPagina() {
      const pagina = location.pathname.split('/').pop() || 'index.html';
      const interna = pagina in PAGINAS || pagina === 'tce.html' || pagina === 'migracao.html';
      if (!interna) return;
      const u = api.usuario();
      if (!api.token() || !u) { location.replace('index.html'); return; }
      if (PAGINAS[pagina] && PAGINAS[pagina] !== u.tipo) location.replace(INICIAL[u.tipo] || 'index.html');
    }
  };
  return api;
})();

window.Sessao = Sessao;
Sessao.protegerPagina();

// Aviso (não destrutivo) quando ainda existem dados de versões antigas no navegador.
document.addEventListener('DOMContentLoaded', () => {
  const pagina = location.pathname.split('/').pop() || 'index.html';
  if (!Sessao.token() || pagina === 'migracao.html' || pagina === 'index.html') return;
  const legado = ['app-state', 'usuarios'].some(k => localStorage.getItem(k) !== null);
  if (!legado) return;
  const faixa = document.createElement('div');
  faixa.style.cssText = 'background:#FFFBEB;border-bottom:1px solid #FDE68A;color:#92400E;padding:8px 16px;font-size:13px;text-align:center';
  faixa.innerHTML = 'Há dados antigos neste navegador (versão sem banco). <a href="migracao.html" style="font-weight:700;color:#92400E">Revisar e migrar para o banco</a>';
  document.body.insertBefore(faixa, document.body.firstChild);
});
