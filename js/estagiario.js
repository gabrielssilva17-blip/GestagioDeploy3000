/**
 * estagiario.js — Controlador da Área do Estagiário
 * Orientado a Objetos (EstagiarioController extends BaseController)
 * Integração com Classes de Domínio. Dados vêm e vão exclusivamente pela API (MySQL).
 */

class EstagiarioController extends BaseController {
  constructor() {
    super();
    this.estagiarioAtual = this.obterEstagiarioAtual();
  }

  init() {
    this.aplicarIdentificacao();
    this.renderizarTudo();
    this.registrarEventos();
    this.inicializarConexao();
  }

  obterEstagiarioAtual() {
    const lista = this.estado.estagiarios || [];
    const u = this.usuario;
    if (!u) return null;
    // O backend já devolve somente o próprio estagiário; a comparação é estritamente por ID.
    const dados = lista.find(est => String(est.id) === String(u.id));
    return dados ? new Estagiario(dados) : null;
  }

  aplicarIdentificacao() {
    if (typeof aplicarSessao === 'function') {
      const nome = this.estagiarioAtual ? this.estagiarioAtual.nome : 'Estagiário';
      aplicarSessao(`Estagiário: ${nome}`);
    }
  }

  onEstadoAtualizado() {
    this.estagiarioAtual = this.obterEstagiarioAtual();
    this.renderizarTudo();
  }

  renderizarTudo() {
    this.renderizarResumo();
    this.renderizarTarefas();
    this.renderizarRelatorios();
    this.renderizarPonto();
    this.renderizarQuestionario();
  }

  // ─── RESUMO ACADÊMICO E EFETIVIDADE ──────────────────────────────────────────
  renderizarResumo() {
    const container = document.getElementById('intern-summary');
    if (!container) return;

    const est = this.estagiarioAtual;
    if (!est) {
      container.innerHTML = '<div class="muted">Nenhum estagiário selecionado ou disponível na simulação.</div>';
      return;
    }

    const tarefas = (this.estado.tarefas || []).filter(t => t.idEstagiario === est.id);
    const concluidas = tarefas.filter(t => t.status === 'finalizado').length;
    const tceDados = (this.estado.tces || []).find(t => t.idEstagiario === est.id);
    const tce = tceDados ? new TCE(tceDados) : null;

    let tceHtml = '<span class="muted" style="font-size:13px">Nenhum TCE vinculado no momento.</span>';
    if (tce) {
      tceHtml = `
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          ${badgeStatus(tce.status)}
          <span style="font-size:13px;font-weight:600">${escaparHTML(tce.empresa)}</span>
          <span class="muted" style="font-size:12px">· ${escaparHTML(tce.cargaHoraria)}</span>
        </div>`;
    }

    const efetividade = IndicadorCompetencia.calcular(this.estado, est.id);
    let efetividadeHtml = '<span class="muted" style="font-size:12px">Registre ponto, entregue tarefas e receba avaliações para compor o índice.</span>';
    if (efetividade) {
      const cor = efetividade.apto ? '#10B981' : '#F59E0B';
      efetividadeHtml = `
        <div style="display:flex;align-items:center;gap:12px">
          <div style="font-size:24px;font-weight:800;color:${cor}">${efetividade.efetividade}%</div>
          <div>
            <div style="font-size:12px;font-weight:700;color:${cor}">
              ${efetividade.apto ? '✓ Apto à efetivação (Índice ≥ 70%)' : '⚠ Em desenvolvimento (< 70%)'}
            </div>
            <div class="muted" style="font-size:11px">
              Tarefas: ${efetividade.detalhes.notaTarefas ?? '—'}% · Pontualidade: ${efetividade.detalhes.notaPontualidade ?? '—'}% · Avaliações: ${efetividade.detalhes.notaAvaliacoes ?? '—'}%
            </div>
          </div>
        </div>`;
    }

    container.innerHTML = `
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:14px">
        ${avatar(est.nome, 48)}
        <div>
          <div style="font-weight:700;font-size:16px">${escaparHTML(est.nome)}</div>
          <div class="muted" style="font-size:12px">${escaparHTML(est.formatarInfoAcademica())}</div>
        </div>
      </div>
      <div class="stats-grid" style="grid-template-columns:repeat(2,1fr);margin-bottom:14px">
        <div class="stat-card"><div class="stat-valor">${tarefas.length}</div><div class="stat-rotulo">Tarefas</div></div>
        <div class="stat-card"><div class="stat-valor">${concluidas}</div><div class="stat-rotulo">Concluídas</div></div>
      </div>
      <div class="field" style="margin-bottom:12px">
        <label style="display:block;font-size:11px;text-transform:uppercase;color:var(--muted);margin-bottom:4px">Termo de Compromisso (TCE)</label>
        ${tceHtml}
      </div>
      <div class="field">
        <label style="display:block;font-size:11px;text-transform:uppercase;color:var(--muted);margin-bottom:4px">Índice de Competência / Efetivação</label>
        ${efetividadeHtml}
      </div>
    `;
  }

  // ─── TAREFAS ────────────────────────────────────────────────────────────────
  // ─── TAREFAS ────────────────────────────────────────────────────────────────
  renderizarTarefas() {
    const container = document.getElementById('intern-tasks');
    if (!container) return;
    container.innerHTML = '';

    const est = this.estagiarioAtual;
    if (!est) {
      container.innerHTML = '<div class="muted">Nenhum estagiário selecionado.</div>';
      return;
    }

    const tarefas = (this.estado.tarefas || [])
      .filter(t => t.idEstagiario === est.id)
      .map(t => new Tarefa(t));

    if (!tarefas.length) {
      container.innerHTML = '<div class="muted">Nenhuma tarefa atribuída a você no momento.</div>';
      return;
    }

    const paleta = { finalizado: '#10B981', emandamento: '#4F8EF7', pendente: '#F59E0B' };

    container.innerHTML = tarefas.map(tarefa => {
      const isDone = tarefa.status === 'finalizado';
      const cor = paleta[tarefa.status] || paleta.pendente;
      const arquivosEntrega = tarefa.entregaArquivos;

      return `
        <div class="task-card ${isDone ? 'done' : ''}">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
            <div style="display:flex;gap:10px;align-items:flex-start;flex:1;min-width:0">
              <span style="width:8px;height:8px;border-radius:50%;background:${cor};margin-top:5px;flex-shrink:0"></span>
              <div>
                <div class="task-title">${escaparHTML(tarefa.titulo)}</div>
                <div class="task-meta">Prazo: ${escaparHTML(tarefa.prazo || 'Sem prazo')} ${tarefa.isAtrasada() ? '<span style="color:#EF4444;font-weight:700">(Atrasada)</span>' : ''}</div>
                ${tarefa.descricao ? `<div class="muted" style="font-size:12px;margin-top:4px">${escaparHTML(tarefa.descricao)}</div>` : ''}
              </div>
            </div>
            ${badgeStatus(tarefa.status)}
          </div>

          ${tarefa.arquivo ? `
            <div style="margin-top:10px;padding:9px 10px;border-radius:9px;background:#F8FAFC;border:1px solid var(--borda)">
              <div style="font-size:12px;font-weight:700">📎 Material do Coordenador:</div>
              <div class="muted" style="font-size:12px;margin:3px 0 7px">${escaparHTML(tarefa.arquivo.nome)} · ${formatarTamanhoArquivo(tarefa.arquivo.tamanho)}</div>
              ${criarLinkArquivo(tarefa.arquivo, 'Baixar anexo', tarefa.id)}
            </div>` : ''}

          ${arquivosEntrega.length ? `
            <div style="margin-top:10px;padding:10px;border-radius:9px;background:#F8FAFC;border:1px solid var(--borda)">
              <div style="font-size:12px;font-weight:700;margin-bottom:7px">✓ Entregas enviadas (${arquivosEntrega.length})</div>
              ${arquivosEntrega.map((arq, idx) => `
                <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding:6px 0;border-top:${idx ? '1px solid #E2E8F0' : '0'}">
                  <span style="font-size:12px;flex:1;min-width:180px">📎 ${escaparHTML(arq.nome)} <span class="muted">· ${formatarTamanhoArquivo(arq.tamanho)}</span></span>
                  ${criarLinkArquivo(arq, 'Visualizar', tarefa.id)}
                  <button type="button" class="btn sm danger" data-acao="remover-arquivo" data-id="${tarefa.id}" data-indice="${idx}">Remover</button>
                </div>
              `).join('')}
            </div>` : ''}

          <div class="task-actions" style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn sm ${isDone ? '' : 'accent'}" data-acao="toggle-status" data-id="${tarefa.id}">
              ${isDone ? '↩ Reabrir Tarefa' : '✓ Concluir Tarefa'}
            </button>
            <button class="btn sm" data-acao="adicionar-arquivos" data-id="${tarefa.id}">
              📎 ${arquivosEntrega.length ? 'Adicionar mais arquivos' : 'Anexar entrega'}
            </button>
            <input type="file" data-upload-input="${tarefa.id}" multiple style="display:none">
          </div>
        </div>
      `;
    }).join('');
  }

  // ─── PONTO ELETRÔNICO (RF5 / LEI 11.788) ────────────────────────────────────
  renderizarPonto() {
    const container = document.getElementById('intern-ponto');
    if (!container) return;

    const est = this.estagiarioAtual;
    if (!est) return;

    const hoje = hojeLocal();
    const pontos = (this.estado.pontos || [])
      .filter(p => p.idEstagiario === est.id)
      .map(p => new RegistroPonto(p))
      .sort((a, b) => (a.data < b.data ? 1 : -1));

    const registroHoje = pontos.find(p => p.data === hoje);
    const ultimos = pontos.slice(0, 5);

    const totalHoras = ultimos.reduce((acc, p) => acc + p.calcularHoras(), 0).toFixed(1);

    let acaoHtml;
    if (!registroHoje) {
      acaoHtml = `<button class="btn accent sm" id="btn-bater-entrada">⏰ Registrar Entrada</button>`;
    } else if (!registroHoje.saida) {
      acaoHtml = `
        <div class="badge green" style="margin-bottom:8px">Entrada registrada às ${registroHoje.entrada}</div><br>
        <button class="btn accent sm" id="btn-bater-saida">🏁 Registrar Saída</button>`;
    } else {
      const hTrabalhadas = registroHoje.calcularHoras();
      acaoHtml = `
        <div class="badge blue">Ponto concluído hoje: ${registroHoje.entrada} → ${registroHoje.saida} (${hTrabalhadas}h)</div>
        ${hTrabalhadas > 6 ? '<div style="color:#EF4444;font-size:11px;margin-top:4px">⚠ Atenção: jornada diária excedeu o limite legal de 6 horas (Lei 11.788).</div>' : ''}
      `;
    }

    container.innerHTML = `
      <div class="muted" style="margin-bottom:8px">Registro de Ponto Eletrônico</div>
      <div class="card" style="flex-direction:column;align-items:flex-start;gap:10px;padding:16px">
        ${acaoHtml}
        <div class="muted" style="font-size:11px;margin-top:4px">Total acumulado nas últimas marcações: <strong>${totalHoras}h</strong></div>
      </div>
      <div style="margin-top:10px;display:flex;flex-direction:column;gap:6px">
        ${ultimos.map(p => `
          <div class="muted" style="font-size:12px;display:flex;justify-content:space-between">
            <span>${p.data}</span>
            <span>${p.entrada || '—'} → ${p.saida || '…'} ${p.saida ? `(${p.calcularHoras()}h)` : ''}</span>
          </div>
        `).join('') || '<span class="muted" style="font-size:12px">Nenhuma marcação registrada.</span>'}
      </div>
    `;

    document.getElementById('btn-bater-entrada')?.addEventListener('click', () => this.baterEntrada());
    document.getElementById('btn-bater-saida')?.addEventListener('click', () => this.baterSaida(registroHoje));
  }

  async baterEntrada() {
    const est = this.estagiarioAtual;
    if (!est) return;
    const hora = new Date().toTimeString().slice(0, 5);
    try {
      const ponto = await API.criarPonto({ data: hojeLocal(), entrada: hora });
      Sync.aplicar('pontos', ponto);
      this.estado = GestagioStore.carregar();
      this.renderizarPonto();
      this.renderizarResumo();
      ToastManager.success(`Entrada registrada com sucesso às ${ponto.entrada}`);
    } catch (e) {
      ToastManager.error('Não foi possível registrar a entrada: ' + e.message, 6000);
    }
  }

  async baterSaida(registroHoje) {
    if (!registroHoje) return;
    const hora = new Date().toTimeString().slice(0, 5);
    try {
      // atualiza o MESMO registro do dia (não cria outro)
      const ponto = await API.atualizarPonto(registroHoje.id, { saida: hora });
      Sync.aplicar('pontos', ponto);
      this.estado = GestagioStore.carregar();
      this.renderizarPonto();
      this.renderizarResumo();
      ToastManager.success(`Saída registrada às ${ponto.saida}`);
    } catch (e) {
      ToastManager.error('Não foi possível registrar a saída: ' + e.message, 6000);
    }
  }

  // ─── RELATÓRIOS ─────────────────────────────────────────────────────────────
  renderizarRelatorios() {
    const container = document.getElementById('sent-reports');
    if (!container) return;

    const est = this.estagiarioAtual;
    if (!est) return;

    const rels = (this.estado.relatorios || [])
      .filter(r => r.idEstagiario === est.id)
      .sort((a, b) => (a.data < b.data ? 1 : -1));

    if (!rels.length) {
      container.innerHTML = '<div class="muted" style="font-size:12px">Nenhum relatório enviado ainda.</div>';
      return;
    }

    container.innerHTML = rels.map(r => `
      <div class="card" style="flex-direction:column;align-items:flex-start;gap:4px;padding:12px">
        <div class="muted" style="font-size:11px">${escaparHTML(r.data)}</div>
        <div style="font-size:13px;line-height:1.5">${escaparHTML(r.texto)}</div>
      </div>
    `).join('');
  }

  async enviarRelatorio() {
    const txtEl = document.getElementById('report-text');
    const texto = txtEl?.value.trim() || '';
    const statusEl = document.getElementById('report-status');

    if (!texto) {
      ToastManager.warn('Digite o conteúdo do relatório antes de enviar.');
      return;
    }

    const est = this.estagiarioAtual;
    if (!est) return;

    const botao = document.getElementById('send-report');
    if (botao) botao.disabled = true;
    try {
      const rel = await API.enviarRelatorio({ texto });
      Sync.aplicar('relatorios', rel);
      this.estado = GestagioStore.carregar();
      txtEl.value = '';
      if (statusEl) {
        statusEl.textContent = 'Relatório enviado!';
        statusEl.style.color = '#10B981';
        setTimeout(() => { statusEl.textContent = ''; }, 3000);
      }
      this.renderizarRelatorios();
      ToastManager.success('Relatório de atividades enviado com sucesso!');
    } catch (e) {
      ToastManager.error('Não foi possível enviar o relatório: ' + e.message, 6000);
    } finally {
      if (botao) botao.disabled = false;
    }
  }

  // ─── AUTOAVALIAÇÃO E SATISFAÇÃO (RF9 / RF10) ────────────────────────────────
  renderizarQuestionario() {
    const container = document.getElementById('intern-questionario');
    if (!container) return;

    const est = this.estagiarioAtual;
    if (!est) return;

    const historico = (this.estado.autoavaliacoes || [])
      .filter(a => a.idEstagiario === est.id)
      .sort((a, b) => (a.data < b.data ? 1 : -1));

    const options = [
      { val: 1, label: '1 — Muito baixo / Insatisfeito' },
      { val: 2, label: '2 — Baixo / Regular' },
      { val: 3, label: '3 — Médio / Adequado' },
      { val: 4, label: '4 — Bom / Satisfeito' },
      { val: 5, label: '5 — Excelente / Muito satisfeito' }
    ].map(o => `<option value="${o.val}" ${o.val === 4 ? 'selected' : ''}>${o.label}</option>`).join('');

    container.innerHTML = `
      <div class="card" style="flex-direction:column;align-items:stretch;gap:14px;padding:18px;max-width:560px">
        <div class="form-group">
          <label>Minha satisfação geral com a aprendizagem no estágio</label>
          <select id="q-satisfacao">${options}</select>
        </div>
        <div class="form-group">
          <label>Clareza e adequação das atividades orientadas</label>
          <select id="q-clareza">${options}</select>
        </div>
        <div class="form-group">
          <label>Avaliação da Empresa concedente (infraestrutura e suporte)</label>
          <select id="q-nota-empresa">${options}</select>
        </div>
        <div class="form-group">
          <label>Avaliação da orientação do Coordenador / Supervisor</label>
          <select id="q-nota-coordenador">${options}</select>
        </div>
        <div class="form-group">
          <label>Observações ou sugestões (opcional)</label>
          <textarea id="q-comentario" rows="2" placeholder="Descreva sua experiência ou pontos de melhoria..."></textarea>
        </div>
        <button type="button" class="btn accent" id="btn-enviar-questionario" style="align-self:flex-start">
          ✓ Enviar Questionário
        </button>
      </div>

      ${historico.length ? `
        <div class="muted" style="margin:16px 0 8px">Respostas enviadas anteriormente</div>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${historico.map(h => `
            <div class="card" style="flex-direction:column;align-items:flex-start;gap:4px;padding:12px">
              <div class="muted" style="font-size:11px">${escaparHTML(h.data)}</div>
              <div style="font-size:13px">Satisfação: ${h.satisfacao}/5 · Atividades: ${h.clareza}/5 · Empresa: ${h.notaEmpresa}/5 · Coordenador: ${h.notaCoordenador}/5</div>
              ${h.comentario ? `<div class="muted" style="font-size:12px">"${escaparHTML(h.comentario)}"</div>` : ''}
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;

    document.getElementById('btn-enviar-questionario')?.addEventListener('click', () => this.enviarQuestionario());
  }

  async enviarQuestionario() {
    const est = this.estagiarioAtual;
    if (!est) return;

    const num = (id) => Number(document.getElementById(id).value);
    try {
      const criada = await API.criarAutoavaliacao({
        data: hojeLocal(),
        satisfacao: num('q-satisfacao'),
        clareza: num('q-clareza'),
        notaEmpresa: num('q-nota-empresa'),
        notaCoordenador: num('q-nota-coordenador'),
        comentario: document.getElementById('q-comentario').value.trim()
      });
      Sync.aplicar('autoavaliacoes', criada);
      this.estado = GestagioStore.carregar();
      this.renderizarQuestionario();
      ToastManager.success('Autoavaliação registrada com sucesso!');
    } catch (e) {
      ToastManager.error('Não foi possível registrar a autoavaliação: ' + e.message, 6000);
    }
  }

  // ─── EVENTOS GERAIS ─────────────────────────────────────────────────────────
  registrarEventos() {
    const containerTarefas = document.getElementById('intern-tasks');

    containerTarefas?.addEventListener('click', async (e) => {
      const btnToggle = e.target.closest('[data-acao="toggle-status"]');
      if (btnToggle) {
        await this.alternarStatusTarefa(btnToggle.dataset.id);
        return;
      }

      const btnUpload = e.target.closest('[data-acao="adicionar-arquivos"]');
      if (btnUpload) {
        containerTarefas.querySelector(`[data-upload-input="${btnUpload.dataset.id}"]`)?.click();
        return;
      }

      const btnRemoverArquivo = e.target.closest('[data-acao="remover-arquivo"]');
      if (btnRemoverArquivo) {
        await this.removerArquivoTarefa(btnRemoverArquivo.dataset.id, Number(btnRemoverArquivo.dataset.indice));
        return;
      }
    });

    containerTarefas?.addEventListener('input', (e) => {
      if (e.target.matches('[data-acao="progresso"]')) {
        const id = e.target.dataset.id;
        const label = document.querySelector(`[data-progresso-label="${id}"]`);
        if (label) label.textContent = `${e.target.value}%`;
      }
    });

    containerTarefas?.addEventListener('change', async (e) => {
      if (e.target.matches('[data-acao="progresso"]')) {
        await this.atualizarProgressoTarefa(e.target.dataset.id, e.target.value);
      } else if (e.target.hasAttribute('data-upload-input')) {
        const id = e.target.getAttribute('data-upload-input');
        const arquivos = Array.from(e.target.files || []);
        await this.anexarArquivosTarefa(id, arquivos);
        e.target.value = '';
      }
    });

    document.getElementById('send-report')?.addEventListener('click', () => this.enviarRelatorio());

    document.getElementById('intern-refresh')?.addEventListener('click', async () => {
      ToastManager.info('Atualizando dados...');
      const r = await GestagioStore.sincronizarComAPI();
      this.estado = GestagioStore.carregar();
      this.estagiarioAtual = this.obterEstagiarioAtual();
      this.renderizarTudo();
      await this.renderizarBadgeBanco(r);
      if (r.ok) ToastManager.success('Dados atualizados a partir do banco!');
    });
  }

  async alternarStatusTarefa(idTarefa) {
    const tDados = (this.estado.tarefas || []).find(t => t.id === idTarefa);
    if (!tDados) return;
    const novoStatus = tDados.status === 'finalizado' ? 'pendente' : 'finalizado';
    try {
      const atualizada = await API.atualizarTarefa(idTarefa, { status: novoStatus });
      Sync.aplicar('tarefas', atualizada);
      this.estado = GestagioStore.carregar();
      this.renderizarTarefas();
      this.renderizarResumo();
      ToastManager.info(novoStatus === 'finalizado' ? 'Tarefa concluída! ✓' : 'Tarefa reaberta');
    } catch (e) {
      ToastManager.error('Não foi possível atualizar a tarefa: ' + e.message);
    }
  }

  async atualizarProgressoTarefa(idTarefa, valor) {
    const tDados = (this.estado.tarefas || []).find(t => t.id === idTarefa);
    if (!tDados) return;
    const progresso = Math.max(0, Math.min(100, Number(valor) || 0));
    const status = progresso >= 100 ? 'finalizado' : progresso > 0 ? 'emandamento' : 'pendente';
    try {
      const atualizada = await API.atualizarTarefa(idTarefa, { status, progresso });
      Sync.aplicar('tarefas', atualizada);
      this.estado = GestagioStore.carregar();
      this.renderizarTarefas();
      this.renderizarResumo();
    } catch (e) {
      ToastManager.error('Não foi possível atualizar o progresso: ' + e.message);
    }
  }

  async anexarArquivosTarefa(idTarefa, arquivos) {
    if (!arquivos.length) return;
    if (!(this.estado.tarefas || []).find(t => t.id === idTarefa)) return;

    // um arquivo por requisição: mantém cada envio abaixo do limite de tamanho do servidor
    let enviados = 0;
    for (const arq of arquivos) {
      try {
        const anexo = await lerArquivoComoDataURL(arq);
        const atualizada = await API.anexarEntrega(idTarefa, { nome: anexo.nome, tipo: anexo.tipo, dataUrl: anexo.dataUrl });
        Sync.aplicar('tarefas', atualizada);
        this.estado = GestagioStore.carregar();
        enviados++;
      } catch (erro) {
        ToastManager.error(`Não foi possível enviar "${arq.name}": ${erro.message}`, 6000);
      }
    }
    this.renderizarTarefas();
    if (enviados) ToastManager.success(`${enviados} arquivo(s) anexado(s) com sucesso à tarefa!`);
  }

  async removerArquivoTarefa(idTarefa, indice) {
    const tDados = (this.estado.tarefas || []).find(t => t.id === idTarefa);
    const arquivo = tDados && Array.isArray(tDados.entregaArquivos) ? tDados.entregaArquivos[indice] : null;
    if (!arquivo) return;
    if (!confirm('Deseja realmente remover este arquivo da entrega?')) return;

    try {
      const atualizada = await API.removerEntrega(idTarefa, arquivo.id);
      Sync.aplicar('tarefas', atualizada);
      this.estado = GestagioStore.carregar();
      this.renderizarTarefas();
      ToastManager.info('Arquivo removido da entrega.');
    } catch (e) {
      ToastManager.error('Não foi possível remover o arquivo: ' + e.message);
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new EstagiarioController().init();
});