const { pool, fechar } = require('../config/database');

const indices = [
  ['tarefa', 'ix_tarefa_estagiario_status', 'CREATE INDEX ix_tarefa_estagiario_status ON tarefa(estagiario_id, status)'],
  ['tarefa', 'ix_tarefa_prazo', 'CREATE INDEX ix_tarefa_prazo ON tarefa(prazo)'],
  ['ponto', 'ix_ponto_estagiario_dia', 'CREATE INDEX ix_ponto_estagiario_dia ON ponto(estagiario_id, dia)'],
  ['relatorio', 'ix_relatorio_estagiario_envio', 'CREATE INDEX ix_relatorio_estagiario_envio ON relatorio(estagiario_id, data_envio)'],
  ['mensagem', 'ix_mensagem_destinatario_data', 'CREATE INDEX ix_mensagem_destinatario_data ON mensagem(destinatario_id, data_hora)'],
  ['TCE', 'ix_tce_estagiario_empresa', 'CREATE INDEX ix_tce_estagiario_empresa ON TCE(estagiario_id, empresa_id)']
];

(async () => {
  for (const [tabela, nome, sql] of indices) {
    const [rows] = await pool.query(
      'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
      [tabela, nome]
    );
    if (!rows.length) await pool.query(sql);
  }
  console.log('Índices conferidos.');
  await fechar();
})().catch(async (erro) => {
  console.error('Falha ao criar índices:', erro.message);
  await fechar();
  process.exit(1);
});
