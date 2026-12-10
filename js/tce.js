/**
 * tce.js — Controlador do Termo de Compromisso de Estágio (TCE)
 * Orientado a Objetos (TCEController extends BaseController)
 * Modelo de Domínio: TCE com Validação da Lei nº 11.788/2008 e Assinatura Digital Tripartite.
 * Empresa, instituição e estagiário são vinculados por ID (selecionados a partir do banco); cada parte só assina por si.
 */

class TCEController extends BaseController {
  constructor() {
    super();
    // O perfil logado define a "parte" que assina; o backend valida isso de novo em cada assinatura.
    const tipo = this.usuario?.tipo;
    this.papelAtual = ['empresa', 'instituicao', 'estagiario'].includes(tipo) ? tipo : null;
    this.podeCriar = ['empresa', 'instituicao'].includes(tipo);
    this.empresas = [];
    this.tceSelecionadoId = (this.estado.tces && this.estado.tces.length) ? this.estado.tces[0].id : null;
  }

  nomeEstagiario(tceId, idEstagiario) {
    const raw = (this.estado.tces || []).find(t => t.id === tceId);
    return (raw && raw.estagiarioNome) || encontrarNomeEstagiario(this.estado, idEstagiario);
  }

  aplicarIdentificacao() {
    if (typeof aplicarSessao === 'function') {
      aplicarSessao('Gestão de Termos de Compromisso (TCE)');
    }
  }

  onEstadoAtualizado() {
    if (!this.tceSelecionadoId && this.estado.tces?.length) {
      this.tceSelecionadoId = this.estado.tces[0].id;
    }
    this.renderizarTudo();
  }

  renderizarTudo() {
    this.renderizarSeletorPapel();
    this.renderizarLista();
    this.renderizarDetalhe();
  }

  renderizarSeletorPapel() {
    document.querySelectorAll('.papel-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.papel === this.papelAtual);
    });
  }

  renderizarLista() {
    const lista = document.getElementById('tce-list');
    if (!lista) return;
    lista.innerHTML = '';

    const tces = (this.estado.tces || []).map(t => new TCE(t));

    if (!tces.length) {
      lista.innerHTML = '<div class="muted">Nenhum TCE formalizado ainda. Clique em "+ Novo TCE" para iniciar.</div>';
      return;
    }

    lista.innerHTML = tces.map(tce => {
      const nomeEst = this.nomeEstagiario(tce.id, tce.idEstagiario);
      const isSelected = tce.id === this.tceSelecionadoId;
      const cores = { assinado: '#10B981', aguardando: '#4F8EF7', pendente: '#F59E0B' };
      const labels = { assinado: 'Assinado (Ativo)', aguardando: 'Aguardando partes', pendente: 'Pendente de assinatura' };
      const cor = cores[tce.status] || cores.pendente;
      const label = labels[tce.status] || tce.status;

      return `
        <div class="card tce-item ${isSelected ? 'selected' : ''}" data-id="${escaparHTML(tce.id)}" style="cursor:pointer">
          <div style="display:flex;align-items:center;gap:12px;flex:1;min-width:0">
            ${avatar(nomeEst)}
            <div style="min-width:0">
              <div style="font-weight:600">${escaparHTML(nomeEst)}</div>
              <div class="muted" style="font-size:12px">${escaparHTML(tce.empresa)} · ${escaparHTML(tce.instituicao)}</div>
            </div>
          </div>
          <span class="badge" style="background:${cor}20;color:${cor};font-weight:700">${label}</span>
        </div>
      `;
    }).join('');

    lista.querySelectorAll('.tce-item').forEach(item => {
      item.addEventListener('click', () => {
        this.tceSelecionadoId = item.dataset.id;
        this.renderizarLista();
        this.renderizarDetalhe();
      });
    });
  }

  renderizarDetalhe() {
    const painel = document.getElementById('tce-detail');
    if (!painel) return;

    const tceDados = (this.estado.tces || []).find(t => t.id === this.tceSelecionadoId);
    if (!tceDados) {
      painel.innerHTML = '<div class="detail-panel"><div class="muted">Selecione um termo de compromisso para visualizar os detalhes legais.</div></div>';
      return;
    }

    const tce = new TCE(tceDados);
    const nomeEst = this.nomeEstagiario(tce.id, tce.idEstagiario);
    const conformidade = tce.validarConformidadeLei();

    const cores = { assinado: '#10B981', aguardando: '#4F8EF7', pendente: '#F59E0B' };
    const labels = { assinado: 'Assinado pelas 3 partes (Vigente)', aguardando: 'Assinaturas parciais', pendente: 'Pendente' };
    const cor = cores[tce.status] || cores.pendente;

    painel.innerHTML = `
      <div class="detail-panel tce-detail">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;flex-wrap:wrap">
          <div>
            <div style="font-weight:700;font-size:16px">Termo de Compromisso de Estágio Supervisionado</div>
            <div class="muted" style="font-size:12px">Documento oficial nº TCE-${escaparHTML(String(tce.id).toUpperCase())}</div>
          </div>
          <span class="badge" style="background:${cor}20;color:${cor};font-weight:700">${labels[tce.status] || tce.status}</span>
        </div>

        ${!conformidade.valido ? `
          <div style="background:#FEF2F2;border:1px solid #FCA5A5;color:#991B1B;padding:10px 14px;border-radius:8px;margin-bottom:14px;font-size:12px">
            <strong>⚠ Inconformidade com a Lei nº 11.788/2008 detectada:</strong>
            <ul style="margin:4px 0 0 16px;padding:0">
              ${conformidade.problemas.map(p => `<li>${escaparHTML(p)}</li>`).join('')}
            </ul>
          </div>
        ` : ''}

        <div class="tce-clausulas">
          <div class="field"><label>Estagiário(a)</label><span>${escaparHTML(nomeEst)}</span></div>
          <div class="field"><label>Curso / Área</label><span>${escaparHTML(tce.curso)}</span></div>
          <div class="field"><label>Parte Concedente (Empresa)</label><span>${escaparHTML(tce.empresa)}</span></div>
          <div class="field"><label>Instituição de Ensino</label><span>${escaparHTML(tce.instituicao)}</span></div>
          <div class="field"><label>Supervisor (Empresa)</label><span>${escaparHTML(tce.supervisorEmpresa)}</span></div>
          <div class="field"><label>Orientador (Instituição)</label><span>${escaparHTML(tce.orientadorInstituicao)}</span></div>
          <div class="field"><label>Período de Vigência</label><span>${escaparHTML(tce.dataInicio)} até ${escaparHTML(tce.dataFim)}</span></div>
          <div class="field"><label>Jornada Semanal</label><span>${escaparHTML(tce.cargaHoraria)} (máx. legal 30h)</span></div>
          ${tce.jornadaDiaria ? `<div class="field"><label>Jornada Diária</label><span>${escaparHTML(String(tce.jornadaDiaria))}h por dia</span></div>` : ''}
          <div class="field"><label>Bolsa-Auxílio</label><span>${escaparHTML(tce.bolsa)}</span></div>
          <div class="field"><label>Auxílio-Transporte</label><span>${escaparHTML(tce.auxilioTransporte)}</span></div>
        </div>

        <div class="muted" style="font-size:12px;margin:20px 0 10px;font-weight:700">
          Assinaturas Digitais Tripartites (Exigência legal do Art. 3º da Lei 11.788/2008)
        </div>

        <div class="assinaturas-grid">
          ${this.criarBlocoAssinatura(tce, 'empresa', 'Empresa Concedente')}
          ${this.criarBlocoAssinatura(tce, 'instituicao', 'Instituição de Ensino')}
          ${this.criarBlocoAssinatura(tce, 'estagiario', 'Estagiário(a)')}
        </div>

        ${tce.isTotalmenteAssinado() ? `
          <div class="tce-concluido" style="margin-top:16px;background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;padding:12px;border-radius:8px;font-weight:600">
            ✓ Termo assinado por todas as partes. Estágio formalmente ativado e em plena vigência legal.
          </div>
        ` : ''}
      </div>
    `;

    painel.querySelectorAll('[data-assinar]').forEach(btn => {
      btn.addEventListener('click', () => this.assinarTCE(tce.id, btn.dataset.assinar));
    });
  }

  criarBlocoAssinatura(tce, papel, rotulo) {
    const info = tce.assinaturas[papel];
    const podeAssinar = this.papelAtual === papel && !info.assinado && !tce.isTotalmenteAssinado();

    if (info.assinado) {
      return `
        <div class="assinatura-bloco assinado">
          <div class="selo" style="background:#10B981;color:#fff;border-radius:50%;width:24px;height:24px;display:flex;align-items:center;justify-content:center;font-size:13px">✓</div>
          <div>
            <div class="assinatura-parte" style="font-weight:700;font-size:12px">${rotulo}</div>
            <div class="assinatura-nome" style="font-size:13px;font-weight:600">${escaparHTML(info.nome)}</div>
            <div class="muted" style="font-size:11px">Assinado eletronicamente em ${escaparHTML(info.data)}</div>
          </div>
        </div>
      `;
    }

    return `
      <div class="assinatura-bloco pendente" style="border:1px dashed #CBD5E1;padding:12px;border-radius:8px">
        <div class="selo vazio" style="border:2px dashed #94A3B8;border-radius:50%;width:20px;height:20px"></div>
        <div style="flex:1">
          <div class="assinatura-parte" style="font-weight:700;font-size:12px">${rotulo}</div>
          <div class="muted" style="font-size:12px">Aguardando assinatura digital</div>
          ${podeAssinar ? `
            <button class="btn sm accent" data-assinar="${papel}" style="margin-top:8px">
              ✍ Assinar como ${rotulo}
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }

  async assinarTCE(id, papel) {
    const tceDados = (this.estado.tces || []).find(t => t.id === id);
    if (!tceDados) return;

    const rotulos = { empresa: 'Representante da Empresa', instituicao: 'Orientador da Instituição', estagiario: 'Estagiário(a)' };
    const nomePadrao = this.usuario?.nome || '';
    const nome = prompt(`Confirme o nome completo do representante (${rotulos[papel]}) para formalizar a assinatura digital:`, nomePadrao);
    if (!nome || !nome.trim()) return;

    try {
      const atualizado = await API.assinarTCE(id, papel, nome.trim());   // o banco valida perfil e vínculo
      Sync.aplicar('tces', atualizado);
      if (atualizado.status === 'assinado') await GestagioStore.sincronizarComAPI(); // o estagiário passou a "ativo"
      this.estado = GestagioStore.carregar();
      this.renderizarLista();
      this.renderizarDetalhe();
      ToastManager.success(atualizado.status === 'assinado' ? 'TCE 100% assinado pelas 3 partes! Estágio formalmente ativado.' : `Assinatura de ${rotulos[papel]} registrada!`);
    } catch (e) {
      ToastManager.error('Não foi possível registrar a assinatura: ' + e.message, 6000);
    }
  }

  async abrirModalNovoTCE(estagiarioPreSelecionado) {
    if (!this.podeCriar) {
      ToastManager.warn('Somente a empresa ou a instituição de ensino podem cadastrar um TCE.');
      return;
    }
    const modal = document.getElementById('modal-novo-tce');
    if (!modal) return;
    modal.style.display = 'flex';
    document.getElementById('form-novo-tce-modal')?.reset();

    const select = document.getElementById('estagiario-modal');
    if (select) {
      select.innerHTML = '<option value="">Selecione o estudante...</option>';
      (this.estado.estagiarios || []).forEach(est => {
        const opt = document.createElement('option');
        opt.value = est.id;
        opt.textContent = `${est.nome} (${est.curso || 'sem curso'})`;
        select.appendChild(opt);
      });
      if (estagiarioPreSelecionado) select.value = estagiarioPreSelecionado;
      select.onchange = () => this.preencherInstituicaoDoEstagiario();
    }
    this.preencherInstituicaoDoEstagiario();

    // Empresa: lista real do banco (a empresa logada só pode firmar TCE em nome dela mesma)
    const selEmp = document.getElementById('empresa-modal');
    if (selEmp) {
      selEmp.innerHTML = '<option value="">Carregando empresas...</option>';
      try {
        this.empresas = await API.getEmpresas();
        const lista = this.usuario.tipo === 'empresa'
          ? this.empresas.filter(e => String(e.id) === String(this.usuario.id))
          : this.empresas;
        selEmp.innerHTML = '<option value="">Selecione a empresa...</option>' +
          lista.map(e => `<option value="${escaparHTML(e.id)}">${escaparHTML(e.nome)}</option>`).join('');
        if (this.usuario.tipo === 'empresa' && lista.length === 1) { selEmp.value = lista[0].id; selEmp.disabled = true; }
        else selEmp.disabled = false;
      } catch (e) {
        selEmp.innerHTML = '<option value="">Não foi possível carregar as empresas</option>';
        ToastManager.error('Não foi possível carregar as empresas: ' + e.message);
      }
    }

    const inicioInput = document.getElementById('inicio-modal');
    if (inicioInput) inicioInput.value = hojeLocal();
  }

  /** A instituição do TCE é sempre a do estagiário escolhido (vem do banco, não é digitada). */
  preencherInstituicaoDoEstagiario() {
    const campo = document.getElementById('instituicao-modal');
    if (!campo) return;
    const id = document.getElementById('estagiario-modal')?.value;
    const est = (this.estado.estagiarios || []).find(e => String(e.id) === String(id));
    campo.value = est ? (est.instituicaoNome || '') : '';
  }

  async criarTCEViaModal() {
    const v = (id) => (document.getElementById(id)?.value || '').trim();
    const idEstagiario = v('estagiario-modal');
    const empresaId = document.getElementById('empresa-modal')?.value;
    const supervisor = v('supervisor-modal');
    const orientador = v('orientador-modal');
    const carga = v('carga-modal');
    const jornada = v('jornada-modal');
    const auxilio = v('auxilio-modal');
    const inicio = v('inicio-modal');

    if (!idEstagiario || !empresaId || !supervisor || !orientador) {
      ToastManager.warn('Preencha os campos obrigatórios (estagiário, empresa, supervisor e orientador).');
      return;
    }
    if (!/\d+/.test(carga)) { ToastManager.warn('Informe a carga horária semanal (ex.: 30h).'); return; }
    if (!inicio) { ToastManager.warn('Informe a data de início.'); return; }

    const btn = document.getElementById('modal-salvar');
    if (btn) btn.disabled = true;
    try {
      const criado = await API.criarTCE({
        idEstagiario, empresaId,
        supervisorEmpresa: supervisor,
        orientadorInstituicao: orientador,
        cargaHoraria: carga,
        bolsa: v('bolsa-modal'),
        jornadaDiaria: jornada,
        valorAuxilioTransporte: auxilio,
        tipoAtividade: v('tipo-atividade-modal'),
        dataInicio: inicio,
        dataFim: v('fim-modal')
      });
      Sync.aplicar('tces', criado);                   // somente após a confirmação do banco
      this.estado = GestagioStore.carregar();
      document.getElementById('modal-novo-tce').style.display = 'none';
      this.tceSelecionadoId = criado.id;
      this.renderizarLista();
      this.renderizarDetalhe();
      ToastManager.success('Termo de Compromisso criado com sucesso! Prossiga com as assinaturas.');
    } catch (e) {
      ToastManager.error('Não foi possível criar o TCE: ' + e.message, 6000);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  registrarEventos() {
    // Cada usuário assina apenas por si: o seletor de papel deixa de ser necessário.
    const seletor = document.querySelector('.papel-btn')?.parentElement;
    if (seletor) seletor.style.display = 'none';

    const btnNovo = document.getElementById('tce-add');
    if (btnNovo) {
      if (!this.podeCriar) btnNovo.style.display = 'none';
      btnNovo.addEventListener('click', () => this.abrirModalNovoTCE());
    }
    this.configurarModal('modal-novo-tce', null, 'modal-close', () => this.criarTCEViaModal());
    document.getElementById('modal-cancelar')?.addEventListener('click', () => {
      document.getElementById('modal-novo-tce').style.display = 'none';
    });
  }

  /** tce.html?novo=<idEstagiario> (botão "Vincular" da empresa) abre o formulário já com o estudante. */
  async abrirNovoSePedido() {
    const alvo = new URLSearchParams(location.search).get('novo');
    if (alvo && this.podeCriar) await this.abrirModalNovoTCE(alvo);
  }

  async init() {
    this.aplicarIdentificacao();
    this.renderizarTudo();
    this.registrarEventos();
    await this.inicializarConexao();
    await this.abrirNovoSePedido();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new TCEController().init();
});