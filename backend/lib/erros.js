/**
 * erros.js — middleware final: converte qualquer erro em JSON { erro } com o
 * código HTTP correto (400/401/403/404/409/413/429/500). Nunca devolve SQL ao cliente.
 */
const DUPLICADOS = [
  [/uq_usuarios_codigo|uq_codigo|usuarios.*codigo/i, 'CPF/CNPJ já cadastrado.'],
  [/uq_usuarios_email|uq_email|usuarios.*email/i, 'E-mail já cadastrado.'],
  [/uq_empresa_cnpj|uq_instituicao_cnpj/i, 'CNPJ já cadastrado.'],
  [/uq_estagiario_cpf|uq_coordenador_cpf/i, 'CPF já cadastrado.'],
  [/uq_estagiario_matricula/i, 'Matrícula já cadastrada nesta instituição.'],
  [/uq_curso_instituicao_nome/i, 'Curso já cadastrado nesta instituição.'],
  [/uq_ponto_estagiario_dia/i, 'O ponto deste dia já foi registrado.'],
  [/uq_tce_estagiario_empresa_inicio/i, 'Já existe um TCE deste estagiário com esta empresa na mesma data de início.']
];

function traduzirMysql(err, req) {
  switch (err.code) {
    case 'ER_DUP_ENTRY': {
      if (req && /\/api\/(empresas|instituicoes)(\/|$)/.test(req.originalUrl || '')) {
        return { status: 409, msg: 'Não foi possível concluir o cadastro com os dados informados.' };
      }
      const hit = DUPLICADOS.find(([re]) => re.test(err.sqlMessage || err.message));
      return { status: 409, msg: hit ? hit[1] : 'Registro duplicado.' };
    }
    case 'ER_NO_REFERENCED_ROW_2':
    case 'ER_NO_REFERENCED_ROW':
      return { status: 400, msg: 'Referência inválida: um dos registros relacionados não existe.' };
    case 'ER_ROW_IS_REFERENCED_2':
    case 'ER_ROW_IS_REFERENCED':
      return { status: 409, msg: 'Não é possível excluir: o registro possui vínculos com outros dados.' };
    case 'ER_DATA_TOO_LONG':
    case 'ER_WARN_DATA_OUT_OF_RANGE':
    case 'ER_TRUNCATED_WRONG_VALUE':
    case 'ER_BAD_NULL_ERROR':
      return { status: 400, msg: 'Dados inválidos: um campo excede o tamanho permitido ou está vazio.' };
    default:
      return null;
  }
}

// eslint-disable-next-line no-unused-vars
function tratadorDeErros(err, req, res, _next) {
  if (res.headersSent) return;
  let status = err.status || err.statusCode;
  let msg = err.message;

  if (err.type === 'entity.too.large') { status = 413; msg = 'Arquivo ou requisição grande demais.'; }
  else if (err.type === 'entity.parse.failed') { status = 400; msg = 'JSON inválido na requisição.'; }
  else if (err.code && String(err.code).startsWith('ER_')) {
    const t = traduzirMysql(err, req);
    if (t) { status = t.status; msg = t.msg; }
  }

  if (['ECONNREFUSED', 'PROTOCOL_CONNECTION_LOST', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNRESET', 'EAI_AGAIN', 'ER_CON_COUNT_ERROR', 'ER_ACCESS_DENIED_ERROR', 'ER_SERVER_SHUTDOWN'].includes(err.code)) {
    console.error(`[${new Date().toISOString()}] banco indisponível (${err.code}) em ${req.method} ${req.originalUrl}`);
    return res.status(503).json({ erro: 'Banco de dados indisponível. Tente novamente em instantes.' });
  }

  if (!status || status >= 500) {
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} ->`, err);
    return res.status(500).json({ erro: 'Erro interno do servidor.' });
  }
  res.status(status).json({ erro: msg, ...(err.detalhes ? { detalhes: err.detalhes } : {}) });
}

function naoEncontrado(req, res) {
  res.status(404).json({ erro: `Rota não encontrada: ${req.method} ${req.originalUrl}` });
}

module.exports = { tratadorDeErros, naoEncontrado };
