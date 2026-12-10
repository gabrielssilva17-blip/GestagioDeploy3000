/** util.js — helpers de validação, erros HTTP e formatação (sem dependência de Express). */
const { validarCPF, validarCNPJ } = require('./documentos');

const digits = (s) => String(s ?? '').replace(/\D/g, '');

function httpError(status, message, detalhes) {
  const e = new Error(message);
  e.status = status;
  if (detalhes) e.detalhes = detalhes;
  return e;
}

const bad = (msg) => httpError(400, msg);

/** Texto aparado; '' / undefined / null viram null. */
function texto(v, { max = 255, obrigatorio = false, campo = 'campo' } = {}) {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (!s) {
    if (obrigatorio) throw bad(`${campo} é obrigatório.`);
    return null;
  }
  if (s.length > max) throw bad(`${campo} excede o limite de ${max} caracteres.`);
  return s;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function email(v, { obrigatorio = false, campo = 'E-mail' } = {}) {
  const s = texto(v, { max: 254, obrigatorio, campo });
  if (s === null) return null;
  if (!EMAIL_RE.test(s)) throw bad(`${campo} inválido.`);
  return s.toLowerCase();
}

function telefone(v, { obrigatorio = false, campo = 'Telefone' } = {}) {
  const d = digits(v);
  if (!d) {
    if (obrigatorio) throw bad(`${campo} é obrigatório.`);
    return null;
  }
  if (d.length < 10 || d.length > 11) throw bad(`${campo} inválido: informe DDD + número (10 ou 11 dígitos).`);
  return d;
}

function cpf(v, { obrigatorio = true, campo = 'CPF' } = {}) {
  const d = digits(v);
  if (!d) {
    if (obrigatorio) throw bad(`${campo} é obrigatório.`);
    return null;
  }
  if (!validarCPF(d)) throw bad(`${campo} inválido.`);
  return d;
}

function cnpj(v, { campo = 'CNPJ' } = {}) {
  const d = digits(v);
  if (!d) throw bad(`${campo} é obrigatório.`);
  if (!validarCNPJ(d)) throw bad(`${campo} inválido.`);
  return d;
}

const SENHA_MIN = 8;
function senha(v, { campo = 'Senha' } = {}) {
  const s = v === undefined || v === null ? '' : String(v);
  if (!s) throw bad(`${campo} é obrigatória.`);
  if (s.length < SENHA_MIN) throw bad(`${campo} deve ter pelo menos ${SENHA_MIN} caracteres.`);
  if (s.length > 72) throw bad(`${campo} deve ter no máximo 72 caracteres.`); // limite do bcrypt
  return s;
}

/** 'YYYY-MM-DD' real (rejeita 2025-02-31). */
function data(v, { obrigatorio = false, campo = 'Data' } = {}) {
  const s = v === undefined || v === null ? '' : String(v).trim().slice(0, 10);
  if (!s) {
    if (obrigatorio) throw bad(`${campo} é obrigatória.`);
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw bad(`${campo} inválida (use AAAA-MM-DD).`);
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw bad(`${campo} inválida.`);
  return s;
}

function hora(v, { obrigatorio = false, campo = 'Hora' } = {}) {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (!s) {
    if (obrigatorio) throw bad(`${campo} é obrigatória.`);
    return null;
  }
  const m = s.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!m) throw bad(`${campo} inválida (use HH:MM).`);
  return `${m[1]}:${m[2]}:${m[3] || '00'}`;
}

function inteiro(v, { min = -Infinity, max = Infinity, obrigatorio = false, campo = 'Valor' } = {}) {
  if (v === undefined || v === null || v === '') {
    if (obrigatorio) throw bad(`${campo} é obrigatório.`);
    return null;
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${campo} deve ser um número inteiro entre ${min} e ${max}.`);
  return n;
}

function idParam(v, campo = 'id') {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw bad(`${campo} inválido.`);
  return n;
}

function enumerado(v, permitidos, { campo = 'Valor', padrao } = {}) {
  if (v === undefined || v === null || v === '') {
    if (padrao !== undefined) return padrao;
    throw bad(`${campo} é obrigatório.`);
  }
  if (!permitidos.includes(v)) throw bad(`${campo} inválido. Valores aceitos: ${permitidos.join(', ')}.`);
  return v;
}

/** "R$ 1.234,56" | "800,50" | "800.50" | 800.5 -> number (ou null). */
function dinheiro(v, { campo = 'Valor' } = {}) {
  if (v === undefined || v === null || v === '' || v === '—') return null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) throw bad(`${campo} inválido.`);
    return Math.round(v * 100) / 100;
  }
  let s = String(v).replace(/[^\d,.-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); // pt-BR
  const n = parseFloat(s);
  if (Number.isNaN(n) || n < 0 || n > 99999999.99) throw bad(`${campo} inválido.`);
  return Math.round(n * 100) / 100;
}

const formatMoney = (n) =>
  n === null || n === undefined ? '—' : 'R$ ' + Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const hhmm = (t) => (t ? String(t).slice(0, 5) : '');
const soData = (d) => (d ? String(d).slice(0, 10) : '');
const dataHoraBR = (d) => {
  if (!d) return '';
  const dt = new Date(String(d).replace(' ', 'T'));
  return Number.isNaN(dt.getTime()) ? String(d) : dt.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
};

/** Objeto de endereço do corpo -> colunas validadas (sem preencher nada por conta própria). */
function endereco(e) {
  if (!e || typeof e !== 'object') throw bad('Endereço é obrigatório.');
  const cep = digits(e.cep);
  if (cep.length !== 8) throw bad('CEP inválido: informe 8 dígitos.');
  const uf = String(e.estado ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(uf)) throw bad('Estado inválido: informe a sigla com 2 letras (ex.: BA).');
  return {
    cep,
    logradouro: texto(e.logradouro, { max: 255, obrigatorio: true, campo: 'Rua' }),
    numero: texto(e.numero, { max: 20, obrigatorio: true, campo: 'Número' }),
    complemento: texto(e.complemento, { max: 100 }),
    bairro: texto(e.bairro, { max: 100, obrigatorio: true, campo: 'Bairro' }),
    cidade: texto(e.cidade, { max: 100, obrigatorio: true, campo: 'Cidade' }),
    estado: uf,
    pais: texto(e.pais, { max: 50, campo: 'País' }) || 'Brasil'
  };
}

module.exports = {
  digits, httpError, bad, texto, email, telefone, cpf, cnpj, senha, SENHA_MIN, data, hora, inteiro,
  idParam, enumerado, dinheiro, formatMoney, hhmm, soData, dataHoraBR, endereco
};
