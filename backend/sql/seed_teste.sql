-- =============================================================================
-- Gestágio — Dados de teste para os 4 perfis (empresa, instituição, coordenador/supervisor, estagiário)
--
-- Login do Coordenador / Supervisor de teste:
--   CPF:   52998224725
--   Senha: 123
-- =============================================================================

USE `gestagio_banco`;

-- 1. Coordenador (pertence à empresa_id = 1)
INSERT IGNORE INTO `coordenador`
  (`coordenador_id`, `empresa_id`, `instituicao_id`, `nome`, `email`, `cpf`, `telefone`, `cargo`, `departamento`)
VALUES
  (1, 1, 1, 'Supervisor de Demonstração', 'supervisor.teste@gestagio.local', '52998224725', '11999990001', 'Supervisor de Estágios', 'Tecnologia');

-- 2. Supervisor (tabela de compatibilidade do modelo original)
INSERT IGNORE INTO `supervisor`
  (`supervisor_id`, `empresa_id`, `nome`, `cpf`, `email`, `telefone`)
VALUES
  (1, 1, 'Supervisor de Demonstração', '52998224725', 'supervisor.teste@gestagio.local', '11999990001');

-- 3. Usuário de login do Coordenador / Supervisor (senha: 123)
INSERT INTO `usuarios`
  (`tipo`, `codigo`, `email`, `senha_hash`, `nome`, `coordenador_id`)
VALUES
  ('coordenador', '52998224725', 'supervisor.teste@gestagio.local', '$2a$10$ws4ned5EjvtDEAbc73QN0u4SOI410UlRL/02.2TrK/V9kkb.NMAUq', 'Supervisor de Demonstração', 1)
ON DUPLICATE KEY UPDATE
  `senha_hash` = VALUES(`senha_hash`),
  `nome` = VALUES(`nome`),
  `coordenador_id` = VALUES(`coordenador_id`);

-- 4. TCE vinculando os 3 perfis institucionais (estagiário 1, empresa 1, instituição 1)
INSERT IGNORE INTO `TCE`
  (`tce_id`, `tipo_atividade`, `carga_horaria`, `jornada_diaria`, `bolsa_estagio_valor`, `valor_auxilio_transporte`, `data_inicio`, `data_fim_prevista`, `status_estagiario`, `estagiario_id`, `instituicao_id`, `empresa_id`, `supervisor_nome`, `orientador_nome`, `status`)
VALUES
  (1, 'Desenvolvimento e suporte de sistemas web', 30, 6, 1500.00, 220.00, '2026-02-01', '2026-12-31', TRUE, 1, 1, 1, 'Supervisor de Demonstração', 'Orientador de Demonstração', 'assinado');

-- 5. Assinaturas do TCE (empresa, instituição e estagiário)
INSERT IGNORE INTO `tce_assinatura`
  (`tce_id`, `papel`, `assinado`, `nome`, `assinado_em`, `usuario_id`)
VALUES
  (1, 'empresa',     TRUE, 'Empresa de Demonstração',     '2026-02-01 10:00:00', 1),
  (1, 'instituicao', TRUE, 'Instituição de Demonstração', '2026-02-01 11:00:00', 2),
  (1, 'estagiario',  TRUE, 'Estagiário de Demonstração',  '2026-02-01 12:00:00', 4);

-- 6. Tarefas atribuídas pelo coordenador 1 ao estagiário 1
INSERT IGNORE INTO `tarefa`
  (`tarefa_id`, `estagiario_id`, `coordenador_id`, `titulo`, `descricao`, `status`, `prioridade`, `prazo`, `progresso`)
VALUES
  (1, 1, 1, 'Configurar ambiente local', 'Subir os serviços via Docker Compose e validar o acesso.', 'finalizado', 'alta', '2026-03-15', 100),
  (2, 1, 1, 'Documentar endpoints da API', 'Revisar rotas de autenticação e listar exemplos de uso.', 'emandamento', 'media', '2026-12-15', 50);

-- 7. Relatório enviado pelo estagiário 1
INSERT IGNORE INTO `relatorio`
  (`relatorio_id`, `estagiario_id`, `titulo`, `conteudo`, `data_envio`)
VALUES
  (1, 1, 'Relatório Mensal — Atividades Iniciais', 'Integração com a equipe, revisão da arquitetura do Gestágio e validação dos fluxos de estágio.', '2026-03-01 17:00:00');

-- 8. Avaliação periódica do coordenador 1 sobre o estagiário 1 (vinculada ao TCE 1)
INSERT IGNORE INTO `avaliacao`
  (`avaliacao_id`, `tce_id`, `estagiario_id`, `coordenador_id`, `periodo`, `pontualidade`, `postura`, `desempenho`, `observacao`, `data_avaliacao`)
VALUES
  (1, 1, 1, 1, '1º Trimestre', 5, 5, 5, 'Excelente evolução técnica e comprometimento.', '2026-05-01');

-- 9. Mensagem do coordenador/supervisor para o estagiário 1
INSERT IGNORE INTO `mensagem`
  (`mensagem_id`, `remetente_tipo`, `remetente_nome`, `remetente_usuario_id`, `destinatario_id`, `texto`, `data_hora`)
SELECT
  1, 'coordenador', 'Supervisor de Demonstração', u.usuario_id, 1, 'Bem-vindo ao estágio! Confira suas tarefas iniciais no painel.', '2026-02-02 09:00:00'
FROM `usuarios` u
WHERE u.codigo = '52998224725'
LIMIT 1;
