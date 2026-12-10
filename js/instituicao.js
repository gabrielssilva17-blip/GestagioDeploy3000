// ─── INSTITUIÇÃO ──────────────────────────────────────────────────────────────

let estado = carregarEstado();

function renderizarLista() {
  const lista = document.getElementById('inst-list');
  if (!lista) return;
  lista.innerHTML = '';

  if (!estado.estagiarios || !estado.estagiarios.length) {
    lista.innerHTML = '<div class="muted" style="padding:20px;text-align:center;">Nenhum estagiário cadastrado.</div>';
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
          <div class="muted" style="font-size:12px">${escaparHTML(est.curso)} · ${escaparHTML(est.email || "sem e-mail")}</div>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
        ${badgeStatus(est.status)}
        <button class="btn sm" data-acao="selecionar" data-id="${escaparHTML(est.id)}">Detalhes</button>
        <button class="btn sm accent" data-acao="aprovar" data-id="${escaparHTML(est.id)}">Aprovar</button>
        <button class="btn sm danger"  data-acao="rejeitar" data-id="${escaparHTML(est.id)}">Rejeitar</button>
      </div>
    `;
    lista.appendChild(card);
  });

  lista.querySelectorAll('button[data-acao]').forEach(btn => {
    const { acao, id } = btn.dataset;
    if (acao === 'selecionar') btn.addEventListener('click', () => renderizarDetalhe(id));
    if (acao === 'aprovar')    btn.addEventListener('click', () => atualizarStatus(id, 'ativo'));
    if (acao === 'rejeitar')   btn.addEventListener('click', () => atualizarStatus(id, 'finalizado'));
  });
}

function renderizarDetalhe(id) {
  const est = estado.estagiarios.find(e => e.id === id);
  if (!est) return;

  const painel = document.getElementById('inst-detail');
  painel.innerHTML = `
    <div class="detail-panel">
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px">
        ${avatar(est.nome, 52)}
        <div>
          <div style="font-weight:700;font-size:16px">${escaparHTML(est.nome)}</div>
          <div class="muted" style="font-size:12px">${escaparHTML(est.curso)} · ${escaparHTML(est.email || "sem e-mail")}</div>
          <div style="margin-top:6px">${badgeStatus(est.status)}</div>
        </div>
      </div>

      <div class="field"><label>ID</label><span>${escaparHTML(est.id)}</span></div>
      <div class="field"><label>Início</label><span>${escaparHTML(est.inicio || "—")}</span></div>
      ${est.observacoes ? `<div class="field"><label>Observações</label><span>${escaparHTML(est.observacoes)}</span></div>` : ''}

      <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
        <button class="btn sm accent" data-acao="aprovar"   data-id="${escaparHTML(est.id)}">✓ Aprovar</button>
        <button class="btn sm danger"  data-acao="rejeitar"  data-id="${escaparHTML(est.id)}">✗ Rejeitar</button>
        <button class="btn sm"         data-acao="mensagem"  data-id="${escaparHTML(est.id)}">✉ Mensagem</button>
      </div>
    </div>
  `;

  painel.querySelectorAll('button[data-acao]').forEach(btn => {
    const { acao, id } = btn.dataset;
    if (acao === 'aprovar')  btn.addEventListener('click', () => atualizarStatus(id, 'ativo'));
    if (acao === 'rejeitar') btn.addEventListener('click', () => atualizarStatus(id, 'finalizado'));
    if (acao === 'mensagem') btn.addEventListener('click', () => abrirModalMensagem(id));
  });
}

function renderizarMensagens() {
  const container = document.getElementById('inst-messages');
  if (!container) return;
  const mensagens = (estado.mensagens || []).filter(m => m.remetenteTipo === 'instituicao')
    .sort((a, b) => (a.dataHora < b.dataHora ? 1 : -1));
  if (!mensagens.length) {
    container.innerHTML = '<div class="muted">Nenhuma mensagem enviada ainda.</div>';
    return;
  }
  container.innerHTML = mensagens.map(m => {
    const destinatario = encontrarNomeEstagiario(estado, m.destinatarioId);
    return `<div class="card" style="display:block">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:7px">
        <strong>Para: ${escaparHTML(destinatario)}</strong>
        <span class="muted" style="font-size:11px">${escaparHTML(m.dataHoraFormatada || m.dataHora || '')}</span>
      </div>
      <div style="font-size:13px;line-height:1.55;white-space:pre-wrap">${escaparHTML(m.texto)}</div>
    </div>`;
  }).join('');
}

function abrirModalMensagem(idEstagiario) {
  const est = estado.estagiarios.find(e => e.id === idEstagiario);
  if (!est) return;
  document.getElementById('mensagem-destinatario-id').value = est.id;
  document.getElementById('mensagem-destinatario-nome').value = `${est.nome}${est.email ? ' · ' + est.email : ''}`;
  document.getElementById('mensagem-texto').value = '';
  document.getElementById('modal-mensagem').style.display = 'flex';
  setTimeout(() => document.getElementById('mensagem-texto').focus(), 100);
}

function fecharModalMensagem() {
  const m = document.getElementById('modal-mensagem');
  if (m) m.style.display = 'none';
}

async function enviarMensagemInstituicao() {
  const destinatarioId = document.getElementById('mensagem-destinatario-id').value;
  const texto = document.getElementById('mensagem-texto').value.trim();
  if (!destinatarioId || !texto) {
    alert('Digite uma mensagem antes de enviar.');
    return;
  }
  const btn = document.getElementById('modal-enviar-mensagem');
  if (btn) btn.disabled = true;
  try {
    const msg = await API.enviarMensagem({ destinatarioId, texto });   // só aparece na tela se o banco confirmar
    Sync.aplicar('mensagens', msg);
    estado = carregarEstado();
    fecharModalMensagem();
    renderizarMensagens();
    toast('Mensagem enviada com sucesso!');
  } catch (e) {
    alert('Não foi possível enviar a mensagem: ' + e.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function atualizarStatus(id, novoStatus) {
  try {
    const atualizado = await API.atualizarEstagiario(id, { status: novoStatus });
    Sync.aplicar('estagiarios', atualizado);
    estado = carregarEstado();
    renderizarLista();
    atualizarStats();
    const painel = document.getElementById('inst-detail');
    if (painel.querySelector(`[data-id="${id}"]`)) renderizarDetalhe(id);
    toast('Status atualizado');
  } catch (e) {
    alert('Não foi possível atualizar o status: ' + e.message);
  }
}

// ====== MODAL NOVO ESTAGIÁRIO ======

document.getElementById('inst-add').addEventListener('click', function() {
  abrirModalNovoEstagiario();
});

function abrirModalNovoEstagiario() {
  const modal = document.getElementById('modal-novo-estagiario');
  modal.style.display = 'flex';
  document.getElementById('form-novo-estagiario').reset();
  document.getElementById('inicio-estagiario').value = hojeLocal();
  setTimeout(() => document.getElementById('nome-estagiario').focus(), 100);
}

function fecharModalNovoEstagiario() {
  const m = document.getElementById('modal-novo-estagiario');
  if (m) m.style.display = 'none';
}

if (typeof aplicarMascaraDocumento === 'function') {
  aplicarMascaraDocumento(document.getElementById('cpf-estagiario'));
}

async function criarEstagiarioViaModal() {
  const valor = (id) => (document.getElementById(id)?.value || '').trim();
  const nome = valor('nome-estagiario');
  const curso = valor('curso-estagiario');
  const grauCurso = valor('grau-curso-estagiario');
  const cpf = valor('cpf-estagiario');
  const matricula = valor('matricula-estagiario');
  const email = valor('email-estagiario');
  const telefone = valor('telefone-estagiario');
  const dataNascimento = valor('nascimento-estagiario');
  const inicio = valor('inicio-estagiario');
  const status = valor('status-estagiario');
  const observacoes = valor('obs-estagiario');
  const senhaInformada = valor('senha-estagiario');

  if (!nome) { alert('Por favor, informe o nome do estagiário.'); document.getElementById('nome-estagiario').focus(); return; }
  if (!curso) { alert('Por favor, informe o curso do estagiário.'); document.getElementById('curso-estagiario').focus(); return; }
  if (typeof validarCPF === 'function' && !validarCPF(cpf)) {
    alert('Por favor, informe um CPF válido (RF3).');
    document.getElementById('cpf-estagiario').focus();
    return;
  }
  if (!matricula) { alert('Por favor, informe a matrícula (RF3).'); document.getElementById('matricula-estagiario').focus(); return; }
  if (senhaInformada && senhaInformada.length < 8) {
    alert('A senha deve ter pelo menos 8 caracteres (ou deixe em branco para gerar uma automaticamente).');
    document.getElementById('senha-estagiario').focus();
    return;
  }

  const senhaGerada = senhaInformada || gerarSenhaTemporaria();
  const btn = document.getElementById('modal-salvar-estagiario');
  if (btn) btn.disabled = true;

  try {
    // Nenhum dado é inventado: e-mail e telefone vazios ficam vazios. O curso é sempre da própria instituição.
    const criado = await API.criarEstagiario({
      nome, curso, grauCurso, cpf: cpf.replace(/\D/g, ''), matricula,
      email, telefone: telefone.replace(/\D/g, ''), dataNascimento,
      inicio, status, observacoes, senha: senhaGerada
    });
    Sync.aplicar('estagiarios', criado);          // confirmado pelo banco
    estado = carregarEstado();
    fecharModalNovoEstagiario();
    renderizarLista();
    atualizarStats();
    renderizarDetalhe(criado.id);
    toast(`Estagiário ${nome} adicionado com sucesso!`);
    alert('Estagiário cadastrado!\n\nLogin: CPF ' + (typeof formatarCPF === 'function' ? formatarCPF(cpf) : cpf) +
          '\nSenha para acesso: ' + senhaGerada +
          '\nOriente o estagiário a alterá-la no primeiro acesso (tela "Alterar senha" do login).');
  } catch (e) {
    alert('Não foi possível cadastrar o estagiário: ' + e.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ====== EVENT LISTENERS DO MODAL ======

document.getElementById('modal-close-estagiario').addEventListener('click', fecharModalNovoEstagiario);
document.getElementById('modal-cancelar-estagiario').addEventListener('click', fecharModalNovoEstagiario);
document.getElementById('modal-salvar-estagiario').addEventListener('click', criarEstagiarioViaModal);

document.getElementById('modal-novo-estagiario').addEventListener('click', function(e) {
  if (e.target === this) fecharModalNovoEstagiario();
});

document.addEventListener('keydown', function(e) {
  if (e.key === 'Escape') fecharModalNovoEstagiario();
});

document.getElementById('form-novo-estagiario').addEventListener('keypress', function(e) {
  if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') {
    e.preventDefault();
    criarEstagiarioViaModal();
  }
});

// ====== AUXILIARES ======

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

document.getElementById('modal-close-mensagem')?.addEventListener('click', fecharModalMensagem);
document.getElementById('modal-cancelar-mensagem')?.addEventListener('click', fecharModalMensagem);
document.getElementById('modal-enviar-mensagem')?.addEventListener('click', enviarMensagemInstituicao);
document.getElementById('modal-mensagem')?.addEventListener('click', function(e) {
  if (e.target === this) fecharModalMensagem();
});

// ====== STATS ======

function atualizarStats() {
  const total = estado.estagiarios.length;
  const ativos = estado.estagiarios.filter(e => e.status === 'ativo').length;
  const pendentes = estado.estagiarios.filter(e => e.status === 'pendente').length;
  const elTotal = document.getElementById('stat-total');
  const elAtivos = document.getElementById('stat-ativos');
  const elPendentes = document.getElementById('stat-pendentes');
  if (elTotal) elTotal.textContent = total;
  if (elAtivos) elAtivos.textContent = ativos;
  if (elPendentes) elPendentes.textContent = pendentes;
}

// ====== INICIALIZAÇÃO ======

if (typeof aplicarSessao === 'function') aplicarSessao('Tela: Instituição');

// Carrega do banco; se falhar, informa (não exibe "lista vazia" como se fosse resultado válido)
(async () => {
  const r = await GestagioStore.sincronizarComAPI();
  estado = carregarEstado();
  if (!r.ok) {
    const lista = document.getElementById('inst-list');
    if (lista) lista.innerHTML = '<div class="muted" style="padding:20px;text-align:center;">Não foi possível carregar os dados do banco. Verifique se o servidor está em execução.</div>';
    toast('Servidor indisponível: ' + r.erro);
    return;
  }
  renderizarLista();
  renderizarMensagens();
  atualizarStats();
  // cursos já cadastrados na instituição alimentam a sugestão do campo "Curso"
  try {
    const cursos = await API.getCursos();
    const dl = document.getElementById('lista-cursos');
    if (dl) dl.innerHTML = cursos.map(c => `<option value="${escaparHTML(c.nome)}">`).join('');
  } catch (_) { /* sugestão é opcional */ }
})();
