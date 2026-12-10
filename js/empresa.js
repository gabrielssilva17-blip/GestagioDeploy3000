// ─── EMPRESA ──────────────────────────────────────────────────────────────────

let estado = carregarEstado();   // espelho em memória do que veio do MySQL (nunca persistido no navegador)

// ─── RENDERIZAÇÃO ─────────────────────────────────────────────────────────────

function renderizarCoordenadores() {
  const lista = document.getElementById('coord-list');
  if (!lista) return;
  lista.innerHTML = '';

  if (!estado.coordenadores.length) {
    lista.innerHTML = '<div class="muted">Nenhum coordenador cadastrado.</div>';
    return;
  }

  estado.coordenadores.forEach(coord => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;flex:1;min-width:0">
        ${avatar(coord.nome)}
        <div style="min-width:0">
          <div style="font-weight:600">${escaparHTML(coord.nome)}</div>
          <div class="muted" style="font-size:12px">${escaparHTML(coord.email)}</div>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-shrink:0">
        <button class="btn sm" data-acao="contato" data-id="${escaparHTML(coord.id)}">Contato</button>
        <button class="btn sm danger" data-acao="remover" data-id="${escaparHTML(coord.id)}">Remover</button>
      </div>
    `;
    lista.appendChild(card);
  });

  lista.querySelectorAll('button[data-acao]').forEach(btn => {
    const { acao, id } = btn.dataset;
    if (acao === 'contato') btn.addEventListener('click', () => {
      const c = estado.coordenadores.find(x => String(x.id) === String(id));
      if (c && c.email) window.location.href = 'mailto:' + c.email; else toast('Coordenador sem e-mail cadastrado.');
    });
    if (acao === 'remover') btn.addEventListener('click', () => removerCoordenador(id));
  });
}

function renderizarEstagiarios() {
  const lista = document.getElementById('company-interns');
  if (!lista) return;
  lista.innerHTML = '';

  if (!estado.estagiarios.length) {
    lista.innerHTML = '<div class="muted">Nenhum estagiário disponível.</div>';
    return;
  }

  estado.estagiarios.forEach(est => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;flex:1;min-width:0">
        ${avatar(est.nome)}
        <div style="min-width:0">
          <div style="font-weight:600">${escaparHTML(est.nome)}</div>
          <div class="muted" style="font-size:12px">${escaparHTML(est.curso)} · ${escaparHTML(est.instituicaoNome || "")}</div>
        </div>
      </div>
      <div style="flex-shrink:0">
        ${badgeStatus(est.status)}
        <button class="btn sm" style="margin-left:8px" data-acao="vincular" data-id="${escaparHTML(est.id)}">Vincular</button>
      </div>
    `;
    lista.appendChild(card);
  });

  lista.querySelectorAll('button[data-acao]').forEach(btn => {
    const { id } = btn.dataset;
    // "Vincular" = formalizar o vínculo pelo TCE (empresa × instituição × estagiário)
    btn.addEventListener('click', () => { window.location.href = 'tce.html?novo=' + encodeURIComponent(id); });
  });
}

function atualizarStats() {
  const elCoord = document.getElementById('stat-coordenadores');
  const elEst = document.getElementById('stat-estagiarios');
  if (elCoord) elCoord.textContent = estado.coordenadores.length;
  if (elEst) elEst.textContent = estado.estagiarios.length;
}

// ─── AÇÕES ────────────────────────────────────────────────────────────────────

async function removerCoordenador(id) {
  const c = estado.coordenadores.find(x => String(x.id) === String(id));
  if (!confirm('Remover o coordenador' + (c ? ' ' + c.nome : '') + '? O acesso dele ao sistema será encerrado.')) return;
  try {
    await API.deletarCoordenador(id);          // só altera a tela depois da confirmação do banco
    Sync.remover('coordenadores', id);
    estado = carregarEstado();
    renderizarCoordenadores();
    atualizarStats();
    toast('Coordenador removido');
  } catch (e) {
    alert('Não foi possível remover o coordenador: ' + e.message);
  }
}

// ─── MODAL NOVO COORDENADOR ───────────────────────────────────────────────────

function abrirModalNovoCoordenador() {
  const modal = document.getElementById('modal-novo-coordenador');
  if (!modal) return;
  modal.style.display = 'flex';
  document.getElementById('form-novo-coordenador').reset();
  setTimeout(() => {
    document.getElementById('nome-coordenador').focus();
  }, 100);
}

function fecharModalNovoCoordenador() {
  const modal = document.getElementById('modal-novo-coordenador');
  if (modal) modal.style.display = 'none';
}

async function criarCoordenadorViaModal() {
  const nome = document.getElementById('nome-coordenador').value.trim();
  const email = document.getElementById('email-coordenador').value.trim();
  const cpf = document.getElementById('cpf-coordenador').value.trim();
  const telefone = document.getElementById('telefone-coordenador').value.trim();
  const cargo = document.getElementById('cargo-coordenador').value.trim();
  const departamento = document.getElementById('departamento-coordenador').value.trim();
  const senhaInformada = document.getElementById('senha-coordenador')?.value.trim() || '';

  if (!nome) {
    alert('Por favor, informe o nome do coordenador.');
    document.getElementById('nome-coordenador').focus();
    return;
  }
  if (!email) {
    alert('Por favor, informe o e-mail do coordenador.');
    document.getElementById('email-coordenador').focus();
    return;
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    alert('Por favor, informe um e-mail valido.');
    document.getElementById('email-coordenador').focus();
    return;
  }

  if (typeof validarCPF === 'function' && !validarCPF(cpf)) {
    alert('Por favor, informe um CPF válido (RF4).');
    document.getElementById('cpf-coordenador').focus();
    return;
  }
  if (senhaInformada && senhaInformada.length < 8) {
    alert('A senha deve ter pelo menos 8 caracteres (ou deixe em branco para gerar uma automaticamente).');
    document.getElementById('senha-coordenador').focus();
    return;
  }

  const senhaGerada = senhaInformada || gerarSenhaTemporaria();
  const btn = document.getElementById('modal-salvar-coordenador');
  if (btn) btn.disabled = true;

  try {
    const criado = await API.criarCoordenador({
      nome, email,
      cpf: cpf.replace(/\D/g, ''),
      telefone: telefone.replace(/\D/g, ''),
      cargo, departamento,
      senha: senhaGerada
    });
    Sync.aplicar('coordenadores', criado);       // confirmado pelo banco
    estado = carregarEstado();
    fecharModalNovoCoordenador();
    renderizarCoordenadores();
    atualizarStats();
    toast('Coordenador ' + nome + ' adicionado com sucesso');
    alert('Coordenador cadastrado!\n\nLogin: CPF ' + (typeof formatarCPF === 'function' ? formatarCPF(cpf) : cpf) +
          '\nSenha para acesso: ' + senhaGerada +
          '\nOriente o coordenador a alterá-la no primeiro acesso (tela "Alterar senha" do login).');
  } catch (e) {
    alert('Não foi possível cadastrar o coordenador: ' + e.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ─── EVENT LISTENERS ──────────────────────────────────────────────────────────

if (typeof aplicarMascaraDocumento === 'function') {
  const cpfInput = document.getElementById('cpf-coordenador');
  if (cpfInput) aplicarMascaraDocumento(cpfInput);
}

const btnAddCoordenador = document.getElementById('company-add');
if (btnAddCoordenador) btnAddCoordenador.addEventListener('click', abrirModalNovoCoordenador);

const btnCloseCoord = document.getElementById('modal-close-coordenador');
const btnCancelarCoord = document.getElementById('modal-cancelar-coordenador');
const btnSalvarCoord = document.getElementById('modal-salvar-coordenador');

if (btnCloseCoord) btnCloseCoord.addEventListener('click', fecharModalNovoCoordenador);
if (btnCancelarCoord) btnCancelarCoord.addEventListener('click', fecharModalNovoCoordenador);
if (btnSalvarCoord) btnSalvarCoord.addEventListener('click', criarCoordenadorViaModal);

const modalCoord = document.getElementById('modal-novo-coordenador');
if (modalCoord) {
  modalCoord.addEventListener('click', function (e) {
    if (e.target === this) fecharModalNovoCoordenador();
  });
}

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') fecharModalNovoCoordenador();
});

const formNovoCoord = document.getElementById('form-novo-coordenador');
if (formNovoCoord) {
  formNovoCoord.addEventListener('keypress', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      criarCoordenadorViaModal();
    }
  });
}

// ─── TOAST ────────────────────────────────────────────────────────────────────

function toast(mensagem) {
  const toastExistente = document.querySelector('.toast');
  if (toastExistente) toastExistente.remove();

  const div = document.createElement('div');
  div.className = 'toast';
  div.textContent = mensagem;
  document.body.appendChild(div);

  setTimeout(() => {
    div.style.opacity = '0';
    div.style.transition = 'opacity 0.3s';
    setTimeout(() => div.remove(), 300);
  }, 3000);
}

// ─── SINCRONIZAÇÃO COM O BANCO ────────────────────────────────────────────────

async function sincronizarDadosBanco() {
  const r = await GestagioStore.sincronizarComAPI();
  estado = carregarEstado();
  renderizarCoordenadores();
  renderizarEstagiarios();
  atualizarStats();
  if (!r.ok) {
    toast('Servidor indisponível: não foi possível carregar os dados do banco.');
    const lc = document.getElementById('coord-list'); if (lc) lc.innerHTML = '<div class="muted">Não foi possível carregar os dados do banco.</div>';
    const li = document.getElementById('company-interns'); if (li) li.innerHTML = '<div class="muted">Não foi possível carregar os dados do banco.</div>';
  }
}

// ─── INICIALIZAÇÃO ────────────────────────────────────────────────────────────

if (typeof aplicarSessao === 'function') aplicarSessao('Tela: Empresa');

sincronizarDadosBanco();