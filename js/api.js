// URL base da API (backend Node.js + MySQL). Pode ser trocada definindo window.API_URL antes deste script.
const API_URL = window.API_URL || 'http://localhost:3000/api';
if (window.location.protocol === 'file:') console.warn('Abra o site por um servidor (ex.: Live Server em http://localhost:5500), não por file://.');

const API = {
  /* ───────────── REQUISIÇÃO BASE ───────────── */
  async _req(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    const token = window.Sessao && Sessao.token();
    if (token) headers.Authorization = `Bearer ${token}`;

    let res;
    try {
      res = await fetch(`${API_URL}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (_e) {
      console.error(`Falha ao acessar a API em ${API_URL}${path}. Verifique se o backend está rodando (npm start) e o CORS_ORIGENS.`, _e);
      const err = new Error('Servidor indisponível. Tente novamente.');
      err.offline = true;
      throw err;
    }

    const txt = await res.text();
    let data = null;
    try { data = txt ? JSON.parse(txt) : null; } catch { /* resposta não-JSON */ }

    if (!res.ok) {
      const err = new Error((data && data.erro) || `Erro ${res.status} ao comunicar com o servidor.`);
      err.status = res.status;
      if (res.status === 401 && !path.startsWith('/login') && !path.startsWith('/senha') && window.Sessao) Sessao.expirou();
      throw err;
    }
    return data;
  },

  /* ───────────── SESSÃO ───────────── */
  login:        (codigo, senha) => API._req('POST', '/login', { codigo, senha }),
  me:           ()              => API._req('GET',  '/me'),
  atualizarMe:  (dados)         => API._req('PUT', '/me', dados),
  exportarMe:   ()              => API._req('GET', '/me/exportar'),
  alterarSenha: (dados)         => API._req('POST', '/senha/alterar', dados),
  alterarMinhaSenha: (dados)    => API._req('PUT', '/me/senha', dados),

  /* ───────────── ESTAGIÁRIOS / CURSOS ───────────── */
  getEstagiarios:      ()          => API._req('GET',    '/estagiarios'),
  getEstagiario:       (id)        => API._req('GET',    `/estagiarios/${id}`),
  criarEstagiario:     (dados)     => API._req('POST',   '/estagiarios', dados),
  atualizarEstagiario: (id, dados) => API._req('PUT',    `/estagiarios/${id}`, dados),
  deletarEstagiario:   (id)        => API._req('DELETE', `/estagiarios/${id}`),
  getCursos:           ()          => API._req('GET',    '/cursos'),

  /* ───────────── COORDENADORES ───────────── */
  getCoordenadores:     ()          => API._req('GET',    '/coordenadores'),
  criarCoordenador:     (dados)     => API._req('POST',   '/coordenadores', dados),
  atualizarCoordenador: (id, dados) => API._req('PUT',    `/coordenadores/${id}`, dados),
  deletarCoordenador:   (id)        => API._req('DELETE', `/coordenadores/${id}`),

  /* ───────────── TAREFAS ───────────── */
  getTarefas:      ()          => API._req('GET',    '/tarefas'),
  criarTarefa:     (dados)     => API._req('POST',   '/tarefas', dados),
  atualizarTarefa: (id, dados) => API._req('PUT',    `/tarefas/${id}`, dados),
  deletarTarefa:   (id)        => API._req('DELETE', `/tarefas/${id}`),
  anexarEntrega:   (id, arquivo)       => API._req('POST',   `/tarefas/${id}/entregas`, { arquivo }),
  removerEntrega:  (id, arquivoId)     => API._req('DELETE', `/tarefas/${id}/entregas/${arquivoId}`),

  /* ───────────── TCE ───────────── */
  getTCEs:      ()          => API._req('GET',  '/tces'),
  criarTCE:     (dados)     => API._req('POST', '/tces', dados),
  assinarTCE:   (id, papel, nome) => API._req('PUT', `/tces/${id}/assinaturas/${papel}`, { nome }),

  /* ───────────── RELATÓRIOS ───────────── */
  getRelatorios:   ()      => API._req('GET',  '/relatorios'),
  enviarRelatorio: (dados) => API._req('POST', '/relatorios', dados),

  /* ───────────── PONTOS (RF5) ───────────── */
  getPontos:      ()          => API._req('GET', '/pontos'),
  criarPonto:     (dados)     => API._req('POST', '/pontos', dados),
  atualizarPonto: (id, dados) => API._req('PUT',  `/pontos/${id}`, dados),

  /* ───────────── AVALIAÇÕES ───────────── */
  getAutoavaliacoes:  ()  => API._req('GET',  '/autoavaliacoes'),
  criarAutoavaliacao: (d) => API._req('POST', '/autoavaliacoes', d),
  getAvaliacoes:      ()  => API._req('GET',  '/avaliacoes'),
  criarAvaliacao:     (d) => API._req('POST', '/avaliacoes', d),

  /* ───────────── MENSAGENS ───────────── */
  getMensagens:   ()      => API._req('GET',  '/mensagens'),
  enviarMensagem: (dados) => API._req('POST', '/mensagens', dados),

  /* ───────────── EMPRESAS / INSTITUIÇÕES ───────────── */
  getEmpresas:      ()      => API._req('GET',  '/empresas'),
  criarEmpresa:     (dados) => API._req('POST', '/empresas', dados),
  getInstituicoes:  ()      => API._req('GET',  '/instituicoes'),
  criarInstituicao: (dados) => API._req('POST', '/instituicoes', dados),

  /* ───────────── MIGRAÇÃO DOS DADOS LOCAIS ───────────── */
  migrarLocal: (dados) => API._req('POST', '/migracao/local', dados),

  /* ───────────── SAÚDE ───────────── */
  /** true somente se a API responde E o banco está conectado com esquema completo. */
  async online() {
    try { await this._req('GET', '/health'); return true; } catch { return false; }
  }
};

window.API = API;
