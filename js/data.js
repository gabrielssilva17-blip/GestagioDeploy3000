/**
 * data.js — Núcleo de Modelos, Estado e Utilitários do Gestágio
 * Arquitetura Orientada a Objetos com Modelos de Domínio, Store Centralizado e Dados exclusivamente do MySQL via API (sem LocalStorage).
 */

// ─── ESTADO EM MEMÓRIA ────────────────────────────────────────────────────────
// O MySQL (via API) é a única fonte de dados. Este objeto é apenas o espelho, em memória,
// do que a API devolveu: começa VAZIO e nunca é gravado no navegador.
function estadoVazio() {
  return {
    estagiarios: [], coordenadores: [], tarefas: [], tces: [], relatorios: [], pontos: [],
    avaliacoesCoordenador: [], autoavaliacoes: [], mensagens: []
  };
}

// ─── SEGURANÇA E SANITIZAÇÃO ──────────────────────────────────────────────────
function escaparHTML(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, caractere => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[caractere]));
}
window.escaparHTML = escaparHTML;

// ─── VALIDAÇÕES E FORMATAÇÕES DE DOCUMENTO (RF1, RF2, RF3, RF4) ───────────────
// (validação de CPF/CNPJ sempre ativa; o backend valida novamente)
function apenasDigitos(v) {
  return (v || '').replace(/\D/g, '');
}

function validarCPF(cpf) {
  cpf = apenasDigitos(cpf);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  let soma = 0, resto;
  for (let i = 1; i <= 9; i++) soma += parseInt(cpf.charAt(i - 1)) * (11 - i);
  resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(cpf.charAt(9))) return false;
  soma = 0;
  for (let i = 1; i <= 10; i++) soma += parseInt(cpf.charAt(i - 1)) * (12 - i);
  resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  return resto === parseInt(cpf.charAt(10));
}

function validarCNPJ(cnpj) {
  cnpj = apenasDigitos(cnpj);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calcular = (tam) => {
    let numeros = cnpj.substring(0, tam);
    const digitos = cnpj.substring(tam);
    let soma = 0, pos = tam - 7;
    for (let i = tam; i >= 1; i--) {
      soma += numeros.charAt(tam - i) * pos--;
      if (pos < 2) pos = 9;
    }
    let resultado = soma % 11 < 2 ? 0 : 11 - (soma % 11);
    return resultado === parseInt(digitos.charAt(0));
  };
  if (!calcular(12)) return false;
  let numeros = cnpj.substring(0, 13);
  let soma = 0, pos = 6;
  for (let i = 13; i >= 1; i--) {
    soma += numeros.charAt(13 - i) * pos--;
    if (pos < 2) pos = 9;
  }
  let resultado = soma % 11 < 2 ? 0 : 11 - (soma % 11);
  return resultado === parseInt(cnpj.charAt(13));
}

function formatarCPF(v) {
  v = apenasDigitos(v).slice(0, 11);
  return v
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

function formatarCNPJ(v) {
  v = apenasDigitos(v).slice(0, 14);
  return v
    .replace(/(\d{2})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
}

function formatarDocumento(v) {
  const digitos = apenasDigitos(v);
  return digitos.length > 11 ? formatarCNPJ(v) : formatarCPF(v);
}

function aplicarMascaraDocumento(input) {
  if (!input) return;
  input.addEventListener('input', () => {
    input.value = formatarDocumento(input.value);
  });
}

// ─── LEITURA E FORMATAÇÃO DE ANEXOS ───────────────────────────────────────────
function lerArquivoComoDataURL(arquivo, limiteMB = 8) {
  return new Promise((resolve, reject) => {
    if (!arquivo) return resolve(null);
    if (arquivo.size > limiteMB * 1024 * 1024) {
      reject(new Error(`O arquivo deve ter no máximo ${limiteMB} MB.`));
      return;
    }
    const leitor = new FileReader();
    leitor.onload = () => resolve({
      nome: arquivo.name,
      tipo: arquivo.type || 'application/octet-stream',
      tamanho: arquivo.size,
      dataUrl: leitor.result
    });
    leitor.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
    leitor.readAsDataURL(arquivo);
  });
}

function formatarTamanhoArquivo(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function criarLinkArquivo(arquivo, rotulo = 'Abrir arquivo', tarefaId = null) {
  if (!arquivo?.id || !tarefaId) return '';
  return `<button type="button" class="btn sm" data-download-task="${escaparHTML(String(tarefaId))}" data-download-arq="${escaparHTML(String(arquivo.id))}" data-download-nome="${escaparHTML(arquivo.nome || 'arquivo')}">📎 ${escaparHTML(rotulo)}</button>`;
}

// ─── NOTIFICAÇÕES (TOAST UNIFICADO) ───────────────────────────────────────────
class ToastManager {
  static show(mensagem, tipo = 'info', duracao = 3000) {
    const toastExistente = document.querySelector('.gestagio-toast');
    if (toastExistente) toastExistente.remove();

    const el = document.createElement('div');
    el.className = 'gestagio-toast';

    const temas = {
      success: { bg: 'linear-gradient(90deg, #10b981, #059669)', icone: '✓' },
      error:   { bg: 'linear-gradient(90deg, #ef4444, #dc2626)', icone: '✕' },
      warning: { bg: 'linear-gradient(90deg, #f59e0b, #d97706)', icone: '⚠' },
      info:    { bg: 'linear-gradient(90deg, #4f8ef7, #7c5cfc)', icone: 'ℹ' }
    };
    const t = temas[tipo] || temas.info;

    el.style.cssText = `
      position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%);
      background: ${t.bg}; color: #fff; padding: 10px 18px; border-radius: 10px;
      box-shadow: 0 12px 30px rgba(0,0,0,0.35); z-index: 99999;
      font-size: 13px; font-weight: 600; display: flex; align-items: center;
      gap: 8px; transition: opacity 0.25s, transform 0.25s; opacity: 0;
    `;
    el.innerHTML = `<span>${t.icone}</span> <span>${escaparHTML(mensagem)}</span>`;
    document.body.appendChild(el);

    requestAnimationFrame(() => {
      el.style.opacity = '1';
      el.style.transform = 'translateX(-50%) translateY(0)';
    });

    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(-50%) translateY(10px)';
      setTimeout(() => el.remove(), 250);
    }, duracao);
  }

  static success(msg, duracao) { this.show(msg, 'success', duracao); }
  static error(msg, duracao)   { this.show(msg, 'error', duracao); }
  static warn(msg, duracao)    { this.show(msg, 'warning', duracao); }
  static info(msg, duracao)    { this.show(msg, 'info', duracao); }
}

function toast(texto, duracao) {
  ToastManager.show(texto, 'info', duracao || 2500);
}
window.toast = toast;
window.ToastManager = ToastManager;

// ─── CLASSES DE DOMÍNIO (ORIENTAÇÃO A OBJETOS) ────────────────────────────────

/**
 * EntidadeBase — Representa a superclasse com identificador e timestamps
 */
class EntidadeBase {
  constructor(dados = {}) {
    this.id = dados.id ? String(dados.id) : ('id_' + Math.random().toString(36).substr(2, 9));
    this.criadoEm = dados.criadoEm || new Date().toISOString();
    this.atualizadoEm = dados.atualizadoEm || null;
  }

  atualizarTimestamp() {
    this.atualizadoEm = new Date().toISOString();
  }

  toJSON() {
    return { ...this };
  }
}

/**
 * Usuario — Representa um participante autenticável do sistema
 */
class Usuario extends EntidadeBase {
  constructor(dados = {}) {
    super(dados);
    this.nome = dados.nome || '';
    this.email = dados.email || '';
    this.cpf = dados.cpf ? formatarCPF(dados.cpf) : '';
    this.tipo = dados.tipo || 'estagiario'; // 'estagiario' | 'coordenador' | 'empresa' | 'instituicao'
    this.codigo = dados.codigo || this.cpf || '';
  }

  getIniciais() {
    if (!this.nome) return 'GE';
    return this.nome.split(' ').filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();
  }

  validarDocumento() {
    return validarCPF(this.cpf);
  }
}

/**
 * Estagiario — Estudante em processo de formação prática (Lei nº 11.788/2008)
 */
class Estagiario extends Usuario {
  constructor(dados = {}) {
    super({ ...dados, tipo: 'estagiario' });
    this.curso = dados.curso || 'Não informado';
    this.matricula = dados.matricula || '';
    this.status = dados.status || 'pendente'; // 'pendente' | 'ativo' | 'finalizado'
    this.inicio = dados.inicio || '';
    this.observacoes = dados.observacoes || '';
  }

  isAtivo() {
    return this.status === 'ativo';
  }

  formatarInfoAcademica() {
    return `${this.curso}${this.matricula ? ' · Mat. ' + this.matricula : ''}`;
  }
}

/**
 * Coordenador / Supervisor — Orientador de estágio na empresa
 */
class Coordenador extends Usuario {
  constructor(dados = {}) {
    super({ ...dados, tipo: 'coordenador' });
    this.cargo = dados.cargo || 'Supervisor de Estágio';
    this.departamento = dados.departamento || '';
    this.telefone = dados.telefone || '';
  }
}

/**
 * TCE — Termo de Compromisso de Estágio com formalização e regras da Lei 11.788/2008
 */
class TCE extends EntidadeBase {
  constructor(dados = {}) {
    super(dados);
    this.idEstagiario = dados.idEstagiario || '';
    this.empresa = dados.empresa || '';
    this.instituicao = dados.instituicao || '';
    this.curso = dados.curso || '';
    this.supervisorEmpresa = dados.supervisorEmpresa || '';
    this.orientadorInstituicao = dados.orientadorInstituicao || '';
    this.dataInicio = dados.dataInicio || '';
    this.dataFim = dados.dataFim || '';
    this.cargaHoraria = dados.cargaHoraria || '30h semanais';
    this.bolsa = dados.bolsa || 'R$ 0,00';
    this.status = dados.status || 'pendente'; // 'pendente' | 'aguardando' | 'assinado'

    this.assinaturas = {
      empresa:     { assinado: false, nome: '', data: '', ...(dados.assinaturas?.empresa || {}) },
      instituicao: { assinado: false, nome: '', data: '', ...(dados.assinaturas?.instituicao || {}) },
      estagiario:  { assinado: false, nome: '', data: '', ...(dados.assinaturas?.estagiario || {}) }
    };
  }

  assinar(papel, nome) {
    if (!this.assinaturas[papel]) throw new Error(`Papel inválido para assinatura: ${papel}`);
    if (this.assinaturas[papel].assinado) throw new Error(`${papel} já assinou este TCE.`);

    this.assinaturas[papel] = {
      assinado: true,
      nome: String(nome).trim(),
      data: new Date().toLocaleString('pt-BR')
    };

    this.atualizarStatus();
    this.atualizarTimestamp();
    return this.status;
  }

  atualizarStatus() {
    const ass = this.assinaturas;
    const total = [ass.empresa.assinado, ass.instituicao.assinado, ass.estagiario.assinado].filter(Boolean).length;
    if (total === 3) this.status = 'assinado';
    else if (total > 0) this.status = 'aguardando';
    else this.status = 'pendente';
    return this.status;
  }

  isAssinadoPor(papel) {
    return Boolean(this.assinaturas[papel]?.assinado);
  }

  isTotalmenteAssinado() {
    return this.status === 'assinado';
  }

  validarConformidadeLei() {
    const problemas = [];
    // Validação da carga horária máxima de 30h semanais (Lei 11.788, Art. 10)
    const horasMatch = String(this.cargaHoraria).match(/\d+/);
    if (horasMatch && Number(horasMatch[0]) > 30) {
      problemas.push('Carga horária excede o limite legal de 30 horas semanais (Art. 10 da Lei 11.788/2008).');
    }
    // Duração máxima de 2 anos na mesma empresa (Art. 11)
    if (this.dataInicio && this.dataFim) {
      const inicio = new Date(this.dataInicio);
      const fim = new Date(this.dataFim);
      const diffMeses = (fim.getFullYear() - inicio.getFullYear()) * 12 + (fim.getMonth() - inicio.getMonth());
      if (diffMeses > 24) {
        problemas.push('Duração máxima de estágio na mesma empresa não pode exceder 2 anos (Art. 11 da Lei 11.788/2008).');
      }
    }
    return { valido: problemas.length === 0, problemas };
  }
}

/**
 * Tarefa — Atividade orientada atribuída pelo coordenador ao estagiário
 */
class Tarefa extends EntidadeBase {
  constructor(dados = {}) {
    super(dados);
    this.titulo = dados.titulo || '';
    this.descricao = dados.descricao || '';
    this.idEstagiario = dados.idEstagiario || '';
    this.status = dados.status || 'pendente'; // 'pendente' | 'emandamento' | 'finalizado'
    this.prazo = dados.prazo || '';
    this.prioridade = dados.prioridade || 'media';
    this.progresso = Number.isFinite(dados.progresso) ? dados.progresso : (this.status === 'finalizado' ? 100 : 0);
    this.arquivo = dados.arquivo || null;
    this.entregaArquivos = Array.isArray(dados.entregaArquivos) ? dados.entregaArquivos : (dados.respostaArquivo ? [dados.respostaArquivo] : []);
    this.respostaArquivo = this.entregaArquivos[0] || null;
    this.respostaEm = dados.respostaEm || null;
  }

  atualizarProgresso(valor) {
    this.progresso = Math.min(100, Math.max(0, Number(valor)));
    if (this.progresso >= 100) this.status = 'finalizado';
    else if (this.progresso > 0) this.status = 'emandamento';
    else this.status = 'pendente';
    this.atualizarTimestamp();
  }

  alternarConclusao() {
    if (this.status === 'finalizado') {
      this.status = 'pendente';
      this.progresso = 0;
    } else {
      this.status = 'finalizado';
      this.progresso = 100;
    }
    this.atualizarTimestamp();
  }

  isAtrasada() {
    if (!this.prazo || this.status === 'finalizado') return false;
    const hoje = hojeLocal();
    return this.prazo < hoje;
  }
}

/**
 * RegistroPonto — Controle de Frequência e Jornada Diária (RF5 / Lei 11.788)
 */
class RegistroPonto extends EntidadeBase {
  constructor(dados = {}) {
    super(dados);
    this.idEstagiario = dados.idEstagiario || '';
    this.data = dados.data || dados.dia || hojeLocal();
    this.entrada = dados.entrada || dados.hora_entrada || '';
    this.saida = dados.saida || dados.hora_saida || '';
  }

  calcularHoras() {
    if (!this.entrada || !this.saida) return 0;
    const [he, me] = this.entrada.split(':').map(Number);
    const [hs, ms] = this.saida.split(':').map(Number);
    const minutos = (hs * 60 + ms) - (he * 60 + me);
    if (minutos <= 0) return 0;
    return Number((minutos / 60).toFixed(1));
  }

  isPontual(horaLimite = '09:00') {
    if (!this.entrada) return false;
    return this.entrada <= horaLimite;
  }
}

/**
 * AvaliacaoDesempenho — Avaliação periódica do supervisor (RF8)
 */
class AvaliacaoDesempenho extends EntidadeBase {
  constructor(dados = {}) {
    super(dados);
    this.idEstagiario = dados.idEstagiario || '';
    this.periodo = dados.periodo || '';
    this.pontualidade = Number(dados.pontualidade) || 5;
    this.postura = Number(dados.postura) || 5;
    this.desempenho = Number(dados.desempenho) || 5;
    this.observacao = dados.observacao || '';
    this.data = dados.data || hojeLocal();
  }

  calcularMedia() {
    return Number(((this.pontualidade + this.postura + this.desempenho) / 3).toFixed(1));
  }

  converterPercentual() {
    return Math.round(this.calcularMedia() * 20); // 5 estrelas = 100%
  }
}

/**
 * IndicadorCompetencia — Consolidador do Índice de Competência e Efetivação (>= 70%)
 */
class IndicadorCompetencia {
  static calcular(estado, idEstagiario) {
    if (!estado || !idEstagiario) return null;

    const tarefas = (estado.tarefas || []).filter(t => t.idEstagiario === idEstagiario);
    const pontos = (estado.pontos || []).filter(p => p.idEstagiario === idEstagiario);
    const avaliacoes = (estado.avaliacoesCoordenador || []).filter(a => a.idEstagiario === idEstagiario);

    // 1) Nota de Tarefas (Progresso médio das atividades) - Peso 40%
    const notaTarefas = tarefas.length
      ? tarefas.reduce((soma, t) => soma + (t.progresso ?? (t.status === 'finalizado' ? 100 : 0)), 0) / tarefas.length
      : null;

    // 2) Nota de Pontualidade (Entrada até 09:00) - Peso 30%
    const notaPontualidade = pontos.length
      ? (pontos.filter(p => (p.entrada || p.hora_entrada) && (p.entrada || p.hora_entrada) <= '09:00').length / pontos.length) * 100
      : null;

    // 3) Nota de Avaliação do Coordenador (Média convertida para 0-100) - Peso 30%
    const notaAvaliacoes = avaliacoes.length
      ? (avaliacoes.reduce((soma, a) => soma + (a.pontualidade + a.postura + a.desempenho) / 3, 0) / avaliacoes.length) * 20
      : null;

    const componentes = [];
    if (notaTarefas !== null)      componentes.push({ valor: notaTarefas, peso: 0.40 });
    if (notaPontualidade !== null)  componentes.push({ valor: notaPontualidade, peso: 0.30 });
    if (notaAvaliacoes !== null)    componentes.push({ valor: notaAvaliacoes, peso: 0.30 });

    if (!componentes.length) return null;

    const somaPesos = componentes.reduce((acc, c) => acc + c.peso, 0);
    const efetividade = Math.round(componentes.reduce((acc, c) => acc + (c.valor * c.peso), 0) / somaPesos);

    return {
      efetividade,
      apto: efetividade >= 70, // Linha de corte de 70% conforme especificação e documentação
      detalhes: {
        notaTarefas: notaTarefas !== null ? Math.round(notaTarefas) : null,
        notaPontualidade: notaPontualidade !== null ? Math.round(notaPontualidade) : null,
        notaAvaliacoes: notaAvaliacoes !== null ? Math.round(notaAvaliacoes) : null
      }
    };
  }
}

// ─── GERENCIADOR DE ESTADO E REPOSITÓRIO CENTRALIZADO (GestagioStore) ─────────
class GestagioStore {
  static estado = estadoVazio();
  static listeners = [];

  /** Estado atual em memória (espelho do que veio do banco). */
  static carregar() {
    return this.estado;
  }

  /** Substitui o espelho em memória e avisa as telas. NÃO persiste nada no navegador. */
  static salvar(estado) {
    this.estado = { ...estadoVazio(), ...estado };
    this.notificar(this.estado);
  }

  static limpar() {
    this.estado = estadoVazio();
  }

  static subscribe(listener) {
    if (typeof listener === 'function') this.listeners.push(listener);
  }

  static notificar(estado) {
    this.listeners.forEach(fn => {
      try { fn(estado); } catch (e) { console.error('Erro em listener do Store:', e); }
    });
  }

  /** Recarrega tudo do banco. Em caso de falha o estado NÃO muda e o erro é devolvido. */
  static async sincronizarComAPI() {
    if (window.Sync && typeof window.Sync.pullAll === 'function') {
      try {
        return await window.Sync.pullAll();
      } catch (e) {
        return { ok: false, offline: !!e.offline, erro: e.message };
      }
    }
    return { ok: false, erro: 'Camada de sincronização indisponível.' };
  }
}

// ─── CONTROLADOR BASE (BaseController) ────────────────────────────────────────
class BaseController {
  constructor() {
    this.estado = GestagioStore.carregar();
    this.usuario = usuarioLogado();
    GestagioStore.subscribe(novoEstado => {
      this.estado = novoEstado;
      this.onEstadoAtualizado(novoEstado);
    });
  }

  onEstadoAtualizado(_estado) {
    // Sobrescrever nos controllers filhos quando necessário
  }

  configurarModal(idModal, idAbrir, idFechar, onSalvar) {
    const modal = document.getElementById(idModal);
    if (!modal) return;

    if (idAbrir) {
      document.getElementById(idAbrir)?.addEventListener('click', () => {
        modal.style.display = 'flex';
        modal.querySelector('input, select, textarea')?.focus();
      });
    }

    const fechar = () => {
      modal.style.display = 'none';
      modal.querySelector('form')?.reset();
    };

    if (idFechar) document.getElementById(idFechar)?.addEventListener('click', fechar);
    modal.querySelectorAll('.modal-close, [data-acao="cancelar"]').forEach(btn => btn.addEventListener('click', fechar));

    modal.addEventListener('click', e => {
      if (e.target === modal) fechar();
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && modal.style.display === 'flex') fechar();
    });

    if (onSalvar) {
      const btnSalvar = modal.querySelector('.modal-footer .btn.accent, button[type="submit"]');
      btnSalvar?.addEventListener('click', (e) => {
        e.preventDefault();
        onSalvar();
      });
    }
  }

  /** Carrega os dados do banco e mostra claramente quando o servidor/banco não responde. */
  async inicializarConexao() {
    const r = await GestagioStore.sincronizarComAPI();
    this.estado = GestagioStore.carregar();
    await this.renderizarBadgeBanco(r);
    this.onEstadoAtualizado(this.estado);
    return r;
  }

  async renderizarBadgeBanco(resultado) {
    const headerActions = document.querySelector('.header-actions');
    if (!headerActions) return;

    let badge = document.getElementById('gestagio-db-status');
    if (!badge) {
      badge = document.createElement('div');
      badge.id = 'gestagio-db-status';
      badge.style.cssText = 'font-size: 11px; font-weight: 700; padding: 4px 9px; border-radius: 20px; display: flex; align-items: center; gap: 5px; cursor: pointer;';
      headerActions.insertBefore(badge, headerActions.firstChild);
      badge.addEventListener('click', () => {
        if (badge.dataset.online === 'true') {
          ToastManager.success('Conectado à API e ao banco MySQL.');
        } else {
          alert('SERVIDOR INDISPONÍVEL\n\nOs dados vêm exclusivamente do banco MySQL e não há modo offline.\n\n1. Verifique se o MySQL está rodando.\n2. Confira as credenciais em backend/.env.\n3. Na pasta backend execute: npm start\n\nDetalhe: ' + (badge.dataset.erro || 'sem detalhes'));
        }
      });
    }

    const online = resultado ? !!resultado.ok : await (window.API ? window.API.online() : false);
    badge.dataset.online = String(online);
    badge.dataset.erro = online ? '' : ((resultado && resultado.erro) || 'API não respondeu');
    if (online) {
      badge.style.cssText += ';background:#ECFDF5;color:#065F46;border:1px solid #A7F3D0';
      badge.innerHTML = '<span style="width:7px;height:7px;background:#10B981;border-radius:50%;display:inline-block"></span> Banco: Conectado (MySQL)';
      badge.title = 'Dados carregados do banco MySQL.';
    } else {
      badge.style.cssText += ';background:#FEF2F2;color:#991B1B;border:1px solid #FCA5A5';
      badge.innerHTML = '<span style="width:7px;height:7px;background:#EF4444;border-radius:50%;display:inline-block"></span> Servidor indisponível';
      badge.title = 'Não foi possível carregar os dados do banco. Clique para ver como resolver.';
      if (resultado && !resultado.ok) ToastManager.error('Não foi possível carregar os dados: ' + resultado.erro, 6000);
    }
  }
}

// ─── FUNÇÕES DE COMPATIBILIDADE LEGADA COM VERSÕES ANTERIORES ─────────────────
function carregarEstado() { return GestagioStore.carregar(); }
function salvarEstado(estado) { GestagioStore.salvar(estado); }
function calcularEfetividade(estado, id) { return IndicadorCompetencia.calcular(estado, id); }

/** Resumo do perfil logado (só exibição). Quem autentica e autoriza é o backend. */
function usuarioLogado() {
  return window.Sessao ? window.Sessao.usuario() : null;
}

function aplicarSessao(nomePadrao) {
  const usuario = usuarioLogado();
  document.querySelectorAll('[data-sessao-nome]').forEach(el => {
    el.textContent = (usuario && usuario.nome) ? usuario.nome : nomePadrao;
  });
}

/** Data local (AAAA-MM-DD) — toISOString() usaria UTC e viraria o dia à noite no Brasil. */
function hojeLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Senha temporária forte (10 caracteres) quando o usuário não define uma. */
function gerarSenhaTemporaria() {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint32Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => alfabeto[b % alfabeto.length]).join('');
}

function iniciais(nome) {
  return (nome || '').split(' ').filter(Boolean).map(p => p[0]).slice(0, 2).join('').toUpperCase() || 'GE';
}

function avatar(nome, tamanho = 38) {
  const cores = ['#4f8ef7','#7c5cfc','#22c55e','#f59e0b','#ef4444','#06b6d4'];
  const bg = cores[(nome || 'G').charCodeAt(0) % cores.length];
  return `<div class="avatar" style="width:${tamanho}px;height:${tamanho}px;background:${bg}20;color:${bg};border-radius:${tamanho > 40 ? '12px' : '50%'};display:flex;align-items:center;justify-content:center;font-weight:700;font-size:${tamanho > 40 ? 16 : 13}px;flex-shrink:0">${iniciais(nome)}</div>`;
}

function badgeStatus(status) {
  const map = {
    pendente:    ['yellow', 'Pendente'],
    ativo:       ['green',  'Ativo'],
    finalizado:  ['blue',   'Finalizado'],
    emandamento: ['blue',   'Em andamento'],
    assinado:    ['green',  'Assinado'],
    aguardando:  ['blue',   'Aguardando assinatura'],
  };
  const [cor, label] = map[status] || ['yellow', status];
  return `<span class="badge ${cor}">${label}</span>`;
}

function encontrarNomeEstagiario(estado, id) {
  const e = (estado.estagiarios || []).find(e => e.id === id);
  return e ? e.nome : '—';
}

// ─── DEFINIÇÕES DAS ENTIDADES DO SISTEMA ──────────────────────────────────────
const ENTIDADES = {
  estagiario: {
    sigla: 'ES',
    titulo: 'Estagiário',
    texto: 'Estudante vinculado a uma instituição de ensino que realiza atividades práticas em uma empresa (Lei 11.788/2008). Acompanha suas tarefas, registra frequência, envia relatórios e acompanha o Termo de Compromisso de Estágio (TCE).'
  },
  coordenador: {
    sigla: 'CO',
    titulo: 'Coordenador / Supervisor',
    texto: 'Profissional responsável pela orientação direta e acompanhamento das atividades práticas do estagiário no ambiente de trabalho. Atribui tarefas, avalia desempenho e aprova entregas.'
  },
  empresa: {
    sigla: 'EM',
    titulo: 'Empresa Concedente',
    texto: 'Organização que oferece a oportunidade de estágio supervisionado. Responsável por garantir ambiente adequado de aprendizado, contratar seguro obrigatório e firmar o TCE.'
  },
  instituicao: {
    sigla: 'IE',
    titulo: 'Instituição de Ensino',
    texto: 'Escola técnica ou instituição de ensino superior responsável por avaliar as instalações da concedente, indicar orientador acadêmico e fiscalizar a conformidade legal do estágio.'
  },
  tce: {
    sigla: 'TCE',
    titulo: 'Termo de Compromisso de Estágio',
    texto: 'Documento jurídico tripartite fundamental que formaliza a relação entre estagiário, empresa e instituição de ensino, estabelecendo vigência, carga horária legal e benefícios.'
  },
  tarefa: {
    sigla: 'TA',
    titulo: 'Tarefa de Aprendizado',
    texto: 'Atividade prática supervisionada atribuída ao estudante, com descrição clara, prazo e acompanhamento de progresso percentual.'
  },
  relatorio: {
    sigla: 'RE',
    titulo: 'Relatório Periódico de Atividades',
    texto: 'Prestação periódica de contas das atividades desempenhadas pelo estagiário, exigida semestralmente pelo Art. 7º da Lei 11.788/2008.'
  },
  ponto: {
    sigla: 'PT',
    titulo: 'Registro de Ponto e Frequência',
    texto: 'Controle de entrada e saída para garantir o cumprimento estrito dos limites legais de carga horária (máximo 6h diárias e 30h semanais).'
  },
  avaliacao: {
    sigla: 'AV',
    titulo: 'Avaliação de Desempenho',
    texto: 'Diagnóstico periódico de competências realizado pelo supervisor corporativo com foco em pontualidade, postura profissional e domínio técnico.'
  },
  autoavaliacao: {
    sigla: 'AU',
    titulo: 'Autoavaliação e Percepção',
    texto: 'Espaço de escuta para o estudante registrar sua evolução pessoal e o grau de suporte recebido da instituição e da empresa.'
  },
};

function preencherDefinicoes() {
  document.querySelectorAll('[data-definicao]').forEach(el => {
    const chave = el.getAttribute('data-definicao');
    const def = ENTIDADES[chave];
    if (!def) return;
    el.classList.add('definicao');
    el.innerHTML = `
      <div class="definicao-icone">${def.sigla}</div>
      <div class="definicao-texto">
        <strong>O que é ${def.titulo}?</strong>
        <p>${def.texto}</p>
      </div>
    `;
  });
}

// ─── EXPORTAÇÃO GLOBAL ────────────────────────────────────────────────────────
window.Gestagio = {
  Models: {
    EntidadeBase,
    Usuario,
    Estagiario,
    Coordenador,
    TCE,
    Tarefa,
    RegistroPonto,
    AvaliacaoDesempenho,
    IndicadorCompetencia
  },
  Store: GestagioStore,
  Toast: ToastManager,
  BaseController
};

window.carregarEstado = carregarEstado;
window.salvarEstado = salvarEstado;
window.calcularEfetividade = calcularEfetividade;
window.usuarioLogado = usuarioLogado;
window.aplicarSessao = aplicarSessao;
window.hojeLocal = hojeLocal;
window.gerarSenhaTemporaria = gerarSenhaTemporaria;
window.iniciais = iniciais;
window.avatar = avatar;
window.badgeStatus = badgeStatus;
window.encontrarNomeEstagiario = encontrarNomeEstagiario;
window.ENTIDADES = ENTIDADES;
window.preencherDefinicoes = preencherDefinicoes;
window.apenasDigitos = apenasDigitos;
window.validarCPF = validarCPF;
window.validarCNPJ = validarCNPJ;
window.formatarCPF = formatarCPF;
window.formatarCNPJ = formatarCNPJ;
window.formatarDocumento = formatarDocumento;
window.aplicarMascaraDocumento = aplicarMascaraDocumento;
window.lerArquivoComoDataURL = lerArquivoComoDataURL;
window.formatarTamanhoArquivo = formatarTamanhoArquivo;
window.criarLinkArquivo = criarLinkArquivo;

document.addEventListener('click', async (event) => {
  const botao = event.target.closest('[data-download-task][data-download-arq]');
  if (!botao) return;
  const tarefaId = botao.dataset.downloadTask;
  const arquivoId = botao.dataset.downloadArq;
  const nome = botao.dataset.downloadNome || 'arquivo';
  try {
    const token = window.Sessao && Sessao.token();
    const resposta = await fetch(`${window.API_URL || 'http://localhost:3000/api'}/tarefas/${encodeURIComponent(tarefaId)}/arquivos/${encodeURIComponent(arquivoId)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!resposta.ok) throw new Error(resposta.status === 404 ? 'Arquivo não encontrado.' : 'Não foi possível baixar o arquivo.');
    const blob = await resposta.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = nome;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (erro) {
    if (window.ToastManager) ToastManager.error(erro.message);
  }
});

// Classes expostas no escopo global para facilidade de uso
window.EntidadeBase = EntidadeBase;
window.Usuario = Usuario;
window.Estagiario = Estagiario;
window.Coordenador = Coordenador;
window.TCE = TCE;
window.Tarefa = Tarefa;
window.RegistroPonto = RegistroPonto;
window.AvaliacaoDesempenho = AvaliacaoDesempenho;
window.IndicadorCompetencia = IndicadorCompetencia;
window.GestagioStore = GestagioStore;
window.BaseController = BaseController;

document.addEventListener('DOMContentLoaded', () => {
  preencherDefinicoes();
});