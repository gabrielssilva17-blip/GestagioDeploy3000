#!/usr/bin/env node
/**
 * seed-logins.js — insere/atualiza 4 contas de acesso (empresa, instituição,
 * coordenador e estagiário), todas com senha "123" e vínculo via TCE assinado.
 * Idempotente: pode ser executado várias vezes sem duplicar registros.
 */
const bcrypt = require('bcryptjs');
const { pool, testarConexao, fechar } = require('../config/database');
const { comTransacao } = require('../lib/db');

const CONTAS = {
  empresa: {
    nome: 'TechNova Soluções Ltda',
    cnpj: '11222333000181',
    telefone: '7133330001',
    email: 'empresa@gestagio.local',
    area: 'Tecnologia da Informação',
    endereco: {
      cep: '40020000',
      logradouro: 'Av. Sete de Setembro',
      numero: '100',
      complemento: 'Sala 201',
      bairro: 'Centro',
      cidade: 'Salvador',
      estado: 'BA',
      pais: 'Brasil'
    }
  },
  instituicao: {
    nome: 'Instituto Federal de Tecnologia',
    cnpj: '22333444000181',
    telefone: '7133330002',
    email: 'instituicao@gestagio.local',
    endereco: {
      cep: '40301155',
      logradouro: 'Rua Emídio dos Santos',
      numero: '250',
      complemento: 'Campus Central',
      bairro: 'Barbalho',
      cidade: 'Salvador',
      estado: 'BA',
      pais: 'Brasil'
    }
  },
  coordenador: {
    nome: 'Carlos Coordenador',
    cpf: '52998224725',
    email: 'coordenador@gestagio.local',
    telefone: '71999990001',
    cargo: 'Supervisor de Estágios',
    departamento: 'Desenvolvimento'
  },
  estagiario: {
    nome: 'Ana Estagiária',
    cpf: '11144477735',
    email: 'estagiario@gestagio.local',
    telefone: '71999990002',
    dataNascimento: '2003-05-15',
    matricula: '2026001',
    status: 'ativo',
    inicio: '2026-02-01',
    curso: 'Análise e Desenvolvimento de Sistemas',
    grau: 'Tecnólogo'
  }
};

async function inserirEndereco(conn, e) {
  const [r] = await conn.query(
    `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, estado, pais)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [e.cep, e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.estado, e.pais]
  );
  return r.insertId;
}

async function upsertUsuario(conn, { tipo, codigo, email, senhaHash, nome, fkCol, fkId }) {
  const [existentes] = await conn.query('SELECT usuario_id FROM usuarios WHERE codigo = ?', [codigo]);
  if (existentes.length) {
    await conn.query(
      `UPDATE usuarios SET tipo = ?, email = ?, senha_hash = ?, nome = ?,
        empresa_id = NULL, instituicao_id = NULL, coordenador_id = NULL, estagiario_id = NULL,
        ${fkCol} = ?
       WHERE usuario_id = ?`,
      [tipo, email, senhaHash, nome, fkId, existentes[0].usuario_id]
    );
    return existentes[0].usuario_id;
  }
  const [ins] = await conn.query(
    `INSERT INTO usuarios (tipo, codigo, email, senha_hash, nome, ${fkCol}) VALUES (?, ?, ?, ?, ?, ?)`,
    [tipo, codigo, email, senhaHash, nome, fkId]
  );
  return ins.insertId;
}

async function main() {
  await testarConexao();
  const senhaHash = await bcrypt.hash('123', 12);

  await comTransacao(async (conn) => {
    // 1. Empresa
    let [rows] = await conn.query('SELECT empresa_id FROM empresa WHERE cnpj = ?', [CONTAS.empresa.cnpj]);
    let empresaId;
    if (rows.length) {
      empresaId = rows[0].empresa_id;
    } else {
      const endId = await inserirEndereco(conn, CONTAS.empresa.endereco);
      const [ins] = await conn.query(
        'INSERT INTO empresa (endereco_id, nome, cnpj, telefone, email, area_atuacao) VALUES (?, ?, ?, ?, ?, ?)',
        [endId, CONTAS.empresa.nome, CONTAS.empresa.cnpj, CONTAS.empresa.telefone, CONTAS.empresa.email, CONTAS.empresa.area]
      );
      empresaId = ins.insertId;
    }
    const uEmpresaId = await upsertUsuario(conn, {
      tipo: 'empresa',
      codigo: CONTAS.empresa.cnpj,
      email: CONTAS.empresa.email,
      senhaHash,
      nome: CONTAS.empresa.nome,
      fkCol: 'empresa_id',
      fkId: empresaId
    });

    // 2. Instituição
    [rows] = await conn.query('SELECT instituicao_id FROM instituicao_ensino WHERE cnpj = ?', [CONTAS.instituicao.cnpj]);
    let instituicaoId;
    if (rows.length) {
      instituicaoId = rows[0].instituicao_id;
    } else {
      const endId = await inserirEndereco(conn, CONTAS.instituicao.endereco);
      const [ins] = await conn.query(
        'INSERT INTO instituicao_ensino (endereco_id, nome, cnpj, telefone, email) VALUES (?, ?, ?, ?, ?)',
        [endId, CONTAS.instituicao.nome, CONTAS.instituicao.cnpj, CONTAS.instituicao.telefone, CONTAS.instituicao.email]
      );
      instituicaoId = ins.insertId;
    }
    const uInstId = await upsertUsuario(conn, {
      tipo: 'instituicao',
      codigo: CONTAS.instituicao.cnpj,
      email: CONTAS.instituicao.email,
      senhaHash,
      nome: CONTAS.instituicao.nome,
      fkCol: 'instituicao_id',
      fkId: instituicaoId
    });

    // 3. Curso
    [rows] = await conn.query(
      'SELECT curso_id FROM curso WHERE instituicao_id = ? AND nome = ?',
      [instituicaoId, CONTAS.estagiario.curso]
    );
    let cursoId;
    if (rows.length) {
      cursoId = rows[0].curso_id;
    } else {
      const [ins] = await conn.query(
        'INSERT INTO curso (instituicao_id, nome, grau) VALUES (?, ?, ?)',
        [instituicaoId, CONTAS.estagiario.curso, CONTAS.estagiario.grau]
      );
      cursoId = ins.insertId;
    }

    // 4. Coordenador
    [rows] = await conn.query('SELECT coordenador_id FROM coordenador WHERE cpf = ?', [CONTAS.coordenador.cpf]);
    let coordenadorId;
    if (rows.length) {
      coordenadorId = rows[0].coordenador_id;
    } else {
      const [ins] = await conn.query(
        `INSERT INTO coordenador (empresa_id, instituicao_id, nome, email, cpf, telefone, cargo, departamento)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [empresaId, instituicaoId, CONTAS.coordenador.nome, CONTAS.coordenador.email, CONTAS.coordenador.cpf,
          CONTAS.coordenador.telefone, CONTAS.coordenador.cargo, CONTAS.coordenador.departamento]
      );
      coordenadorId = ins.insertId;
    }
    await upsertUsuario(conn, {
      tipo: 'coordenador',
      codigo: CONTAS.coordenador.cpf,
      email: CONTAS.coordenador.email,
      senhaHash,
      nome: CONTAS.coordenador.nome,
      fkCol: 'coordenador_id',
      fkId: coordenadorId
    });

    // 5. Estagiário
    [rows] = await conn.query('SELECT estagiario_id FROM estagiario WHERE cpf = ?', [CONTAS.estagiario.cpf]);
    let estagiarioId;
    if (rows.length) {
      estagiarioId = rows[0].estagiario_id;
    } else {
      const [ins] = await conn.query(
        `INSERT INTO estagiario (instituicao_id, curso_id, nome, cpf, email, telefone, data_nascimento, matricula, status, inicio)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [instituicaoId, cursoId, CONTAS.estagiario.nome, CONTAS.estagiario.cpf, CONTAS.estagiario.email,
          CONTAS.estagiario.telefone, CONTAS.estagiario.dataNascimento, CONTAS.estagiario.matricula,
          CONTAS.estagiario.status, CONTAS.estagiario.inicio]
      );
      estagiarioId = ins.insertId;
    }
    const uEstId = await upsertUsuario(conn, {
      tipo: 'estagiario',
      codigo: CONTAS.estagiario.cpf,
      email: CONTAS.estagiario.email,
      senhaHash,
      nome: CONTAS.estagiario.nome,
      fkCol: 'estagiario_id',
      fkId: estagiarioId
    });

    // 6. TCE assinado vinculando estagiário + empresa + instituição (permite que coordenador veja o estagiário)
    [rows] = await conn.query(
      'SELECT tce_id FROM TCE WHERE estagiario_id = ? AND empresa_id = ? LIMIT 1',
      [estagiarioId, empresaId]
    );
    if (!rows.length) {
      const [insTce] = await conn.query(
        `INSERT INTO TCE (tipo_atividade, carga_horaria, jornada_diaria, bolsa_estagio_valor, valor_auxilio_transporte,
                          data_inicio, data_fim_prevista, status_estagiario, estagiario_id, instituicao_id, empresa_id,
                          supervisor_nome, orientador_nome, status)
         VALUES (?, 30, 6, 1500.00, 220.00, '2026-02-01', '2026-12-31', TRUE, ?, ?, ?, ?, 'Orientador Acadêmico', 'assinado')`,
        ['Desenvolvimento e suporte de sistemas web', estagiarioId, instituicaoId, empresaId, CONTAS.coordenador.nome]
      );
      const tceId = insTce.insertId;
      await conn.query(
        `INSERT IGNORE INTO tce_assinatura (tce_id, papel, assinado, nome, assinado_em, usuario_id) VALUES
         (?, 'empresa',     TRUE, ?, NOW(), ?),
         (?, 'instituicao', TRUE, ?, NOW(), ?),
         (?, 'estagiario',  TRUE, ?, NOW(), ?)`,
        [
          tceId, CONTAS.empresa.nome, uEmpresaId,
          tceId, CONTAS.instituicao.nome, uInstId,
          tceId, CONTAS.estagiario.nome, uEstId
        ]
      );
    }
  });

  console.log('✅ 4 logins criados/atualizados com senha "123":');
  console.log('   - Empresa (CNPJ):     11222333000181 (11.222.333/0001-81)');
  console.log('   - Instituição (CNPJ): 22333444000181 (22.333.444/0001-81)');
  console.log('   - Coordenador (CPF):  52998224725    (529.982.247-25)');
  console.log('   - Estagiário (CPF):   11144477735    (111.444.777-35)');
}

main()
  .catch((e) => {
    console.error('❌ Erro ao inserir logins:', e.message);
    process.exitCode = 1;
  })
  .finally(() => fechar());
