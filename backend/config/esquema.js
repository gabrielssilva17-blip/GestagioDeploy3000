/**
 * esquema.js — Estrutura mínima que o backend exige do banco.
 * Usada na inicialização (server.js), em /api/health e em `npm run db:verificar`.
 * Se algo daqui faltar, o servidor NÃO sobe: rode `npm run db:criar` (banco novo)
 * ou `npm run db:migrar` (banco existente).
 */
module.exports = {
  endereco: ['endereco_id', 'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'estado'],
  empresa: ['empresa_id', 'endereco_id', 'nome', 'cnpj', 'telefone', 'email', 'area_atuacao'],
  instituicao_ensino: ['instituicao_id', 'endereco_id', 'nome', 'cnpj', 'telefone', 'email'],
  curso: ['curso_id', 'instituicao_id', 'nome', 'grau'],
  supervisor: ['supervisor_id', 'empresa_id', 'nome', 'cpf', 'email', 'telefone'],
  coordenador: ['coordenador_id', 'empresa_id', 'instituicao_id', 'nome', 'email', 'cpf', 'telefone', 'cargo', 'departamento', 'criado_em'],
  estagiario: ['estagiario_id', 'instituicao_id', 'curso_id', 'nome', 'cpf', 'email', 'telefone', 'data_nascimento', 'matricula', 'status', 'observacoes', 'inicio'],
  estagio: ['estagio_id', 'estagiario_id', 'empresa_id', 'supervisor_id'],
  TCE: ['tce_id', 'tipo_atividade', 'carga_horaria', 'bolsa_estagio_valor', 'data_inicio', 'data_fim_prevista', 'status_estagiario', 'estagiario_id', 'instituicao_id', 'empresa_id', 'supervisor_nome', 'orientador_nome', 'status', 'criado_em'],
  tce_assinatura: ['tce_id', 'papel', 'assinado', 'nome', 'assinado_em', 'usuario_id'],
  atividades: ['atividade_id', 'estagio_id'],
  frequencia: ['frequencia_id', 'estagiario_id'],
  usuarios: ['usuario_id', 'tipo', 'codigo', 'email', 'senha_hash', 'nome', 'empresa_id', 'instituicao_id', 'coordenador_id', 'estagiario_id'],
  tarefa: ['tarefa_id', 'estagiario_id', 'coordenador_id', 'titulo', 'descricao', 'status', 'prioridade', 'prazo', 'progresso', 'resposta_em', 'criado_em'],
  tarefa_arquivo: ['arquivo_id', 'tarefa_id', 'tipo', 'nome', 'mime', 'tamanho', 'conteudo', 'enviado_em'],
  relatorio: ['relatorio_id', 'estagiario_id', 'titulo', 'conteudo', 'data_envio'],
  ponto: ['ponto_id', 'estagiario_id', 'dia', 'hora_entrada', 'hora_saida'],
  avaliacao: ['avaliacao_id', 'tce_id', 'estagiario_id', 'coordenador_id', 'periodo', 'pontualidade', 'postura', 'desempenho', 'observacao', 'data_avaliacao'],
  autoavaliacao: ['autoavaliacao_id', 'estagiario_id', 'satisfacao', 'clareza', 'nota_empresa', 'nota_coordenador', 'comentario', 'data_avaliacao'],
  mensagem: ['mensagem_id', 'remetente_tipo', 'remetente_nome', 'remetente_usuario_id', 'destinatario_id', 'texto', 'data_hora']
};
