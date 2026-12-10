/**
 * migracao.js — Migração controlada dos dados antigos do LocalStorage para o MySQL.
 *
 *  1. Identifica as chaves antigas ("app-state", "usuarios", "usuarioLogado", "lembrarCodigo").
 *  2. "Analisar" envia os dados à API em modo simulação: nada é gravado; cada registro volta
 *     classificado como migrável / já existe no banco / não migrável (com o motivo).
 *  3. "Migrar" grava somente os válidos, sem duplicar (a API confere chaves naturais).
 *  4. Os dados antigos permanecem no navegador até o usuário confirmar a limpeza (passo 3).
 */
const CHAVES_ANTIGAS = ['app-state', 'usuarios', 'usuarioLogado'];

function lerLocal(chave) {
  try { return JSON.parse(localStorage.getItem(chave)); } catch { return null; }
}

function contarColecoes(estado) {
  return Object.entries(estado || {}).filter(([, v]) => Array.isArray(v) && v.length).map(([k, v]) => `${k}: ${v.length}`);
}

function renderizarChaves() {
  const el = document.getElementById('mig-chaves');
  const estado = lerLocal('app-state');
  const contas = lerLocal('usuarios');
  const presentes = CHAVES_ANTIGAS.filter(k => localStorage.getItem(k) !== null);
  if (!presentes.length) {
    el.innerHTML = '<p class="ok"><strong>Nenhum dado antigo encontrado neste navegador.</strong> Não há nada a migrar.</p>';
    document.getElementById('mig-analisar').disabled = true;
    return;
  }
  el.innerHTML = '<p><strong>Dados antigos encontrados:</strong></p><ul>' +
    presentes.map(k => {
      const extra = k === 'app-state' ? contarColecoes(estado).join(', ')
        : k === 'usuarios' ? `${(contas || []).length} conta(s) local(is) (senhas só serão usadas para recriar contas no banco, com hash)` : '';
      return `<li><code>${escaparHTML(k)}</code>${extra ? ' — ' + escaparHTML(extra) : ''}</li>`;
    }).join('') + '</ul>';
}

const ROTULOS = {
  migrado: ['ok', 'Migrado'], ja_existe: ['ja', 'Já existe'], nao_migrado: ['nao', 'Não migrado'], ignorado_demo: ['demo', 'Ignorado (demonstração)']
};

function mostrarResultado(r) {
  document.getElementById('mig-resultado').style.display = 'block';
  document.getElementById('mig-titulo').textContent = r.simulacao ? 'Resultado da análise (nada foi gravado)' : 'Resultado da migração';
  const s = r.resumo;
  document.getElementById('mig-resumo').innerHTML =
    `<p>${r.simulacao ? 'Seriam migrados' : 'Migrados'}: <strong>${s.migrado}</strong> · Já existiam: <strong>${s.ja_existe}</strong> · ` +
    `Não migrados: <strong>${s.nao_migrado}</strong> · Demonstração ignorada: <strong>${s.ignorado_demo}</strong></p>`;
  document.getElementById('mig-itens').innerHTML = r.itens.length
    ? r.itens.map(i => {
        const [cls, txt] = ROTULOS[i.resultado] || ['', i.resultado];
        return `<tr><td>${escaparHTML(i.tipo)}</td><td>${escaparHTML(i.registro)}</td><td class="${cls}">${txt}</td><td>${escaparHTML(i.motivo)}</td></tr>`;
      }).join('')
    : '<tr><td colspan="4" class="muted">Nada aplicável ao seu perfil nos dados locais.</td></tr>';
  document.getElementById('mig-executar').disabled = !(r.simulacao && s.migrado > 0);
  document.getElementById('mig-limpeza').style.display = (!r.simulacao && s.nao_migrado === 0) || (!r.simulacao) ? 'flex' : 'none';
}

async function chamar(confirmar) {
  const botoes = document.querySelectorAll('.acoes button');
  botoes.forEach(b => { b.disabled = true; });
  try {
    const r = await API.migrarLocal({ confirmar, estado: lerLocal('app-state') || {}, usuarios: lerLocal('usuarios') || [] });
    mostrarResultado(r);
  } catch (e) {
    alert('Não foi possível concluir: ' + e.message);
  } finally {
    document.getElementById('mig-analisar').disabled = false;
    document.getElementById('mig-voltar').style.pointerEvents = '';
  }
}

document.getElementById('mig-analisar').addEventListener('click', () => chamar(false));
document.getElementById('mig-executar').addEventListener('click', () => {
  if (confirm('Migrar para o banco todos os registros marcados como migráveis?\n\nOs dados antigos continuarão no navegador até você apagá-los.')) chamar(true);
});
document.getElementById('mig-apagar').addEventListener('click', () => {
  if (!confirm('Apagar do navegador os dados antigos (app-state, usuarios, usuarioLogado, lembrarCodigo)?\n\nConfira antes o relatório: registros "Não migrados" serão perdidos.')) return;
  ['app-state', 'usuarios', 'usuarioLogado', 'lembrarCodigo'].forEach(k => localStorage.removeItem(k));
  alert('Dados antigos removidos deste navegador.');
  renderizarChaves();
  document.getElementById('mig-resultado').style.display = 'none';
});

const u = Sessao.usuario();
if (u) document.getElementById('mig-voltar').href = Sessao.paginaInicial(u.tipo);
renderizarChaves();
