/**
 * coordenador.js — Controlador do Painel de Gestão do Coordenador / Supervisor
 * Orientado a Objetos (CoordenadorController extends BaseController)
 * Modelos de Domínio: Coordenador, Tarefa, AvaliacaoDesempenho. Dados vêm e vão exclusivamente pela API (MySQL).
 */

class CoordenadorController extends BaseController {
  constructor() {
    super();
  }

  init() {
    this.aplicarIdentificacao();
    this.renderizarTudo();
    this.registrarEventos();
    this.inicializarConexao();
  }

  aplicarIdentificacao() {
    if (typeof aplicarSessao === 'function') {
      const nome = this.usuario?.nome || 'Coordenador';
      aplicarSessao(`Coordenador: ${nome}`);
    }
  }

  onEstadoAtualizado() {
    this.renderizarTudo();
  }

  renderizarTudo() {
    this.atualizarStats();
    this.renderizarTarefas();
    this.renderizarAvaliacoes();
    this.renderizarRelatorios();
  }

  // ─── ESTATÍSTICAS DO PAINEL ──────────────────────────────────────────────────
  atualizarStats() {
    const tarefas = this.estado.tarefas || [];
    const pendentes  = tarefas.filter(t => t.status === 'pendente').length;
    const andamento  = tarefas.filter(t => t.status === 'emandamento').length;
    const concluidas = tarefas.filter(t => t.status === 'finalizado').length;
    const totalEstagiarios = (this.estado.estagiarios || []).length;

    const setVal = (id, valor) => {
      const el = document.getElementById(id);
      if (el) el.textContent = valor;
    };

    setVal('stat-estagiarios', totalEstagiarios);
    setVal('stat-pendentes', pendentes);
    setVal('stat-andamento', andamento);
    setVal('stat-concluidas', concluidas);
  }

  // ─── GESTÃO DE TAREFAS ──────────────────────────────────────────────────────
  renderizarTarefas() {
    const lista = document.getElementById('task-list');
    if (!lista) return;
    lista.innerHTML = '';

    const tarefas = (this.estado.tarefas || []).map(t => new Tarefa(t));

    if (!tarefas.length) {
      lista.innerHTML = '<div class="muted">Nenhuma tarefa atribuída no momento. Clique em "+ Nova Tarefa" para começar.</div>';
      return;
    }

    const paleta = { finalizado: '#10B981', emandamento: '#4F8EF7', pendente: '#F59E0B' };

    lista.innerHTML = tarefas.map(tarefa => {
      const isDone = tarefa.status === 'finalizado';
      const cor = paleta[tarefa.status] || paleta.pendente;
      const nomeEst = encontrarNomeEstagiario(this.estado, tarefa.idEstagiario);
      const entregas = tarefa.entregaArquivos;

      return `
        <div class="task-card ${isDone ? 'done' : ''}">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div style="display:flex;gap:10px;align-items:flex-start;flex:1;min-width:0">
              <div style="width:8px;height:8px;border-radius:50%;background:${cor};margin-top:5px;flex-shrink:0"></div>
              <div>
                <div class="task-title">${escaparHTML(tarefa.titulo)}</div>
                <div class="task-meta">
                  Estagiário: <strong>${escaparHTML(nomeEst)}</strong> · Prazo: ${escaparHTML(tarefa.prazo || '—')} · Progresso: <strong>${tarefa.progresso}%</strong>
                  ${tarefa.prioridade ? ` · <span class="prioridade-badge prioridade-${tarefa.prioridade}">${tarefa.prioridade}</span>` : ''}
                  ${tarefa.isAtrasada() ? '<span style="color:#EF4444;font-weight:700">· Atrasada</span>' : ''}
                </div>
                ${tarefa.descricao ? `<div class="muted" style="font-size:12px;margin-top:4px">${escaparHTML(tarefa.descricao)}</div>` : ''}

                ${tarefa.arquivo ? `
                  <div style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                    <span class="badge blue">📎 Atividade enviada: ${escaparHTML(tarefa.arquivo.nome)} · ${formatarTamanhoArquivo(tarefa.arquivo.tamanho)}</span>
                    ${criarLinkArquivo(tarefa.arquivo, 'Abrir arquivo', tarefa.id)}
                  </div>` : ''}

                ${entregas.length ? `
                  <div style="margin-top:8px;padding:9px 10px;border-radius:9px;background:#F8FAFC;border:1px solid var(--borda)">
                    <div style="font-size:12px;font-weight:700">✓ Respostas do estagiário (${entregas.length} arquivo(s)):</div>
                    ${entregas.map(a => `
                      <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:6px">
                        <span class="muted" style="font-size:12px;flex:1;min-width:180px">${escaparHTML(a.nome)} · ${formatarTamanhoArquivo(a.tamanho)} · ${escaparHTML(a.data || '')}</span>
                        ${criarLinkArquivo(a, 'Abrir entrega', tarefa.id)}
                      </div>
                    `).join('')}
                  </div>` : ''}
              </div>
            </div>
            ${badgeStatus(tarefa.status)}
          </div>
          <div class="task-actions" style="margin-top:10px;display:flex;gap:8px">
            <button class="btn sm" data-acao="editar" data-id="${tarefa.id}">Editar</button>
            <button class="btn sm ${isDone ? '' : 'accent'}" data-acao="concluir" data-id="${tarefa.id}">
              ${isDone ? 'Reabrir' : 'Concluir'}
            </button>
            <button class="btn sm danger" data-acao="remover" data-id="${tarefa.id}">Remover</button>
          </div>
        </div>
      `;
    }).join('');

    lista.querySelectorAll('button[data-acao]').forEach(btn => {
      const { acao, id } = btn.dataset;
      if (acao === 'editar')   btn.addEventListener('click', () => this.abrirModalEditarTarefa(id));
      if (acao === 'concluir') btn.addEventListener('click', () => this.alternarConclusaoTarefa(id));
      if (acao === 'remover')  btn.addEventListener('click', () => this.removerTarefa(id));
    });
  }

  async alternarConclusaoTarefa(id) {
    const tDados = (this.estado.tarefas || []).find(t => t.id === id);
    if (!tDados) return;

    const novoStatus = tDados.status === 'finalizado' ? 'pendente' : 'finalizado';
    try {
      const atualizada = await API.atualizarTarefa(id, { status: novoStatus });   // o banco confirma antes da tela mudar
      Sync.aplicar('tarefas', atualizada);
      this.estado = GestagioStore.carregar();
      this.renderizarTarefas();
      this.atualizarStats();
      ToastManager.success(novoStatus === 'finalizado' ? 'Tarefa concluída com sucesso' : 'Tarefa reaberta');
    } catch (e) {
      ToastManager.error('Não foi possível atualizar a tarefa: ' + e.message);
    }
  }

  async removerTarefa(id) {
    if (!confirm('Deseja realmente remover esta tarefa?')) return;
    try {
      await API.deletarTarefa(id);
      Sync.remover('tarefas', id);
      this.estado = GestagioStore.carregar();
      this.renderizarTarefas();
      this.atualizarStats();
      ToastManager.info('Tarefa removida.');
    } catch (e) {
      ToastManager.error('Não foi possível remover a tarefa: ' + e.message);
    }
  }

  // ─── AVALIAÇÕES DE DESEMPENHO (RF8) ──────────────────────────────────────────
  renderizarAvaliacoes() {
    const container = document.getElementById('coord-avaliacoes');
    if (!container) return;

    const avaliacoes = (this.estado.avaliacoesCoordenador || [])
      .map(a => new AvaliacaoDesempenho(a))
      .sort((a, b) => (a.data < b.data ? 1 : -1));

    if (!avaliacoes.length) {
      container.innerHTML = '<div class="muted">Nenhuma avaliação periódica registrada ainda.</div>';
      return;
    }

    container.innerHTML = avaliacoes.map(av => {
      const nome = encontrarNomeEstagiario(this.estado, av.idEstagiario);
      const media = av.calcularMedia();
      return `
        <div class="card" style="flex-direction:column;align-items:flex-start;gap:6px">
          <div style="display:flex;align-items:center;gap:10px;width:100%;justify-content:space-between">
            <div style="display:flex;align-items:center;gap:10px">
              ${avatar(nome)}
              <div>
                <div style="font-weight:600">${escaparHTML(nome)}</div>
                <div class="muted" style="font-size:12px">Período: ${escaparHTML(av.periodo)} · Avaliado em: ${escaparHTML(av.data)}</div>
              </div>
            </div>
            <div style="font-weight:800;font-size:16px;color:#1E3A8A">${media} / 5.0</div>
          </div>
          <div style="font-size:12px;color:var(--muted)">
            Pontualidade: ${av.pontualidade}/5 · Postura Profissional: ${av.postura}/5 · Desempenho Técnico: ${av.desempenho}/5
          </div>
          ${av.observacao ? `<div style="font-size:13px;margin-top:4px;line-height:1.4">"${escaparHTML(av.observacao)}"</div>` : ''}
        </div>
      `;
    }).join('');
  }

  // ─── RELATÓRIOS RECEBIDOS ────────────────────────────────────────────────────
  renderizarRelatorios() {
    const container = document.getElementById('coord-reports');
    if (!container) return;

    const rels = [...(this.estado.relatorios || [])].sort((a, b) => (a.data < b.data ? 1 : -1));

    if (!rels.length) {
      container.innerHTML = '<div class="muted">Nenhum relatório de atividades recebido dos estagiários ainda.</div>';
      return;
    }

    container.innerHTML = rels.map(r => {
      const nome = encontrarNomeEstagiario(this.estado, r.idEstagiario);
      return `
        <div class="card" style="flex-direction:column;align-items:flex-start;gap:8px">
          <div style="display:flex;align-items:center;gap:10px;width:100%">
            ${avatar(nome)}
            <div>
              <div style="font-weight:600">${escaparHTML(nome)}</div>
              <div class="muted" style="font-size:12px">${escaparHTML(r.data)}</div>
            </div>
          </div>
          <div style="font-size:13px;line-height:1.5;padding-left:2px">${escaparHTML(r.texto)}</div>
        </div>
      `;
    }).join('');
  }

  // ─── MODAL: NOVA TAREFA ─────────────────────────────────────────────────────
  abrirModalNovaTarefa() {
    const modal = document.getElementById('modal-nova-tarefa');
    if (!modal) return;
    modal.style.display = 'flex';
    document.getElementById('form-nova-tarefa')?.reset();

    const preview = document.getElementById('arquivo-tarefa-preview');
    if (preview) preview.textContent = '';

    const select = document.getElementById('estagiario-tarefa');
    if (select) {
      select.innerHTML = '<option value="">Selecione um estagiário</option>';
      (this.estado.estagiarios || []).forEach(est => {
        const opt = document.createElement('option');
        opt.value = est.id;
        opt.textContent = `${est.nome} (${est.curso})`;
        select.appendChild(opt);
      });
    }

    if (!(this.estado.estagiarios || []).length) {
      ToastManager.warn('Nenhum estagiário vinculado à sua empresa. Um TCE precisa ser cadastrado antes de atribuir tarefas.', 6000);
    }

    const prazoInput = document.getElementById('prazo-tarefa');
    if (prazoInput) {
      const d = new Date();
      d.setDate(d.getDate() + 7);
      prazoInput.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    setTimeout(() => document.getElementById('titulo-tarefa')?.focus(), 100);
  }

  async salvarNovaTarefa() {
    const titulo = document.getElementById('titulo-tarefa')?.value.trim();
    const descricao = document.getElementById('descricao-tarefa')?.value.trim();
    const idEstagiario = document.getElementById('estagiario-tarefa')?.value;
    const prazo = document.getElementById('prazo-tarefa')?.value;
    const prioridade = document.getElementById('prioridade-tarefa')?.value || 'media';
    const status = document.getElementById('status-tarefa')?.value || 'pendente';
    const arquivoInput = document.getElementById('arquivo-tarefa');

    if (!titulo) { ToastManager.warn('Informe o título da tarefa.'); return; }
    if (!idEstagiario) { ToastManager.warn('Selecione o estagiário responsável.'); return; }
    if (!prazo) { ToastManager.warn('Informe o prazo da tarefa.'); return; }

    let arquivo = null;
    try {
      arquivo = await lerArquivoComoDataURL(arquivoInput?.files?.[0]);
    } catch (e) {
      ToastManager.error(e.message);
      return;
    }

    const btn = document.getElementById('modal-salvar-tarefa');
    if (btn) btn.disabled = true;
    try {
      const criada = await API.criarTarefa({
        titulo, descricao, idEstagiario, prazo, prioridade, status,
        arquivo: arquivo ? { nome: arquivo.nome, tipo: arquivo.tipo, dataUrl: arquivo.dataUrl } : undefined
      });
      Sync.aplicar('tarefas', criada);               // somente após a confirmação do banco
      this.estado = GestagioStore.carregar();
      document.getElementById('modal-nova-tarefa').style.display = 'none';
      this.renderizarTarefas();
      this.atualizarStats();
      ToastManager.success(`Tarefa "${titulo}" atribuída com sucesso!`);
    } catch (e) {
      ToastManager.error('Não foi possível criar a tarefa: ' + e.message, 6000);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // ─── MODAL: EDITAR TAREFA ───────────────────────────────────────────────────
  abrirModalEditarTarefa(id) {
    const tarefa = (this.estado.tarefas || []).find(t => t.id === id);
    if (!tarefa) return;

    const modal = document.getElementById('modal-editar-tarefa');
    if (!modal) return;
    modal.style.display = 'flex';

    const select = document.getElementById('editar-estagiario-tarefa');
    if (select) {
      select.innerHTML = '<option value="">Selecione um estagiário</option>';
      (this.estado.estagiarios || []).forEach(est => {
        const opt = document.createElement('option');
        opt.value = est.id;
        opt.textContent = `${est.nome} (${est.curso})`;
        if (est.id === tarefa.idEstagiario) opt.selected = true;
        select.appendChild(opt);
      });
    }

    document.getElementById('editar-tarefa-id').value = tarefa.id;
    document.getElementById('editar-titulo-tarefa').value = tarefa.titulo;
    document.getElementById('editar-descricao-tarefa').value = tarefa.descricao || '';
    document.getElementById('editar-prazo-tarefa').value = tarefa.prazo || '';
    document.getElementById('editar-prioridade-tarefa').value = tarefa.prioridade || 'media';
    document.getElementById('editar-status-tarefa').value = tarefa.status || 'pendente';

    const preview = document.getElementById('editar-arquivo-tarefa-preview');
    if (preview) {
      preview.innerHTML = tarefa.arquivo
        ? `Arquivo anexado atual: <strong>${escaparHTML(tarefa.arquivo.nome)}</strong> (${formatarTamanhoArquivo(tarefa.arquivo.tamanho)}).`
        : 'Nenhum arquivo anexado.';
    }
  }

  async salvarEdicaoTarefa() {
    const id = document.getElementById('editar-tarefa-id')?.value;
    const titulo = document.getElementById('editar-titulo-tarefa')?.value.trim();
    const descricao = document.getElementById('editar-descricao-tarefa')?.value.trim();
    const idEstagiario = document.getElementById('editar-estagiario-tarefa')?.value;
    const prazo = document.getElementById('editar-prazo-tarefa')?.value;
    const prioridade = document.getElementById('editar-prioridade-tarefa')?.value;
    const status = document.getElementById('editar-status-tarefa')?.value;
    const arquivoInput = document.getElementById('editar-arquivo-tarefa');

    if (!titulo || !idEstagiario || !prazo) {
      ToastManager.warn('Preencha os campos obrigatórios (título, estagiário e prazo).');
      return;
    }

    const tDados = (this.estado.tarefas || []).find(t => t.id === id);
    if (!tDados) return;

    let novoArquivo = null;
    try {
      novoArquivo = await lerArquivoComoDataURL(arquivoInput?.files?.[0]);
    } catch (e) {
      ToastManager.error(e.message);
      return;
    }

    const corpo = { titulo, descricao, idEstagiario, prazo, prioridade, status };
    if (novoArquivo) corpo.arquivo = { nome: novoArquivo.nome, tipo: novoArquivo.tipo, dataUrl: novoArquivo.dataUrl };

    try {
      const atualizada = await API.atualizarTarefa(id, corpo);
      Sync.aplicar('tarefas', atualizada);
      this.estado = GestagioStore.carregar();
      document.getElementById('modal-editar-tarefa').style.display = 'none';
      this.renderizarTarefas();
      this.atualizarStats();
      ToastManager.success('Tarefa atualizada com sucesso!');
    } catch (e) {
      ToastManager.error('Não foi possível atualizar a tarefa: ' + e.message, 6000);
    }
  }

  // ─── MODAL: NOVA AVALIAÇÃO (RF8) ────────────────────────────────────────────
  abrirModalAvaliacao() {
    const modal = document.getElementById('modal-avaliacao');
    if (!modal) return;
    modal.style.display = 'flex';
    document.getElementById('form-avaliacao')?.reset();

    const select = document.getElementById('estagiario-avaliacao');
    if (select) {
      select.innerHTML = '<option value="">Selecione um estagiário</option>';
      (this.estado.estagiarios || []).forEach(est => {
        const opt = document.createElement('option');
        opt.value = est.id;
        opt.textContent = `${est.nome} (${est.curso})`;
        select.appendChild(opt);
      });
    }

    const hoje = new Date();
    const periodoInput = document.getElementById('periodo-avaliacao');
    if (periodoInput) {
      periodoInput.value = `${hoje.getFullYear()}-${hoje.getMonth() < 6 ? '1' : '2'}`;
    }
  }

  async salvarAvaliacao() {
    const idEstagiario = document.getElementById('estagiario-avaliacao')?.value;
    const periodo = document.getElementById('periodo-avaliacao')?.value.trim();
    const pontualidade = Number(document.getElementById('pontualidade-avaliacao')?.value || 5);
    const postura = Number(document.getElementById('postura-avaliacao')?.value || 5);
    const desempenho = Number(document.getElementById('desempenho-avaliacao')?.value || 5);
    const observacao = document.getElementById('observacao-avaliacao')?.value.trim() || '';

    if (!idEstagiario || !periodo) {
      ToastManager.warn('Selecione o estagiário e informe o período da avaliação.');
      return;
    }

    try {
      const criada = await API.criarAvaliacao({ idEstagiario, periodo, pontualidade, postura, desempenho, observacao, data: hojeLocal() });
      Sync.aplicar('avaliacoesCoordenador', criada);
      this.estado = GestagioStore.carregar();
      document.getElementById('modal-avaliacao').style.display = 'none';
      this.renderizarAvaliacoes();
      ToastManager.success('Avaliação periódica de desempenho registrada com sucesso!');
    } catch (e) {
      ToastManager.error('Não foi possível registrar a avaliação: ' + e.message, 6000);
    }
  }

  // ─── REGISTRO DE EVENTOS ────────────────────────────────────────────────────
  registrarEventos() {
    document.getElementById('coord-add-task')?.addEventListener('click', () => this.abrirModalNovaTarefa());
    document.getElementById('coord-add-avaliacao')?.addEventListener('click', () => this.abrirModalAvaliacao());

    this.configurarModal('modal-nova-tarefa', null, 'modal-close-tarefa', () => this.salvarNovaTarefa());
    document.getElementById('modal-cancelar-tarefa')?.addEventListener('click', () => {
      document.getElementById('modal-nova-tarefa').style.display = 'none';
    });

    this.configurarModal('modal-editar-tarefa', null, 'modal-close-editar-tarefa', () => this.salvarEdicaoTarefa());
    document.getElementById('modal-cancelar-editar-tarefa')?.addEventListener('click', () => {
      document.getElementById('modal-editar-tarefa').style.display = 'none';
    });

    this.configurarModal('modal-avaliacao', null, 'modal-close-avaliacao', () => this.salvarAvaliacao());
    document.getElementById('modal-cancelar-avaliacao')?.addEventListener('click', () => {
      document.getElementById('modal-avaliacao').style.display = 'none';
    });

    document.getElementById('arquivo-tarefa')?.addEventListener('change', function() {
      const p = document.getElementById('arquivo-tarefa-preview');
      if (p && this.files?.[0]) p.textContent = `${this.files[0].name} (${formatarTamanhoArquivo(this.files[0].size)})`;
    });

    document.getElementById('editar-arquivo-tarefa')?.addEventListener('change', function() {
      const p = document.getElementById('editar-arquivo-tarefa-preview');
      if (p && this.files?.[0]) p.textContent = `Novo arquivo selecionado: ${this.files[0].name} (${formatarTamanhoArquivo(this.files[0].size)})`;
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new CoordenadorController().init();
});