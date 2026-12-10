-- =============================================================================
-- Gestágio — estrutura COMPLETA do banco (MySQL 8+ / MariaDB 10.5+)
--
--  * Banco NOVO ........ importe este arquivo:   npm run db:criar
--  * Banco EXISTENTE ... NÃO reimporte; atualize sem perder dados: npm run db:migrar
--
-- O servidor não cria nem altera tabelas sozinho: ele apenas verifica este esquema
-- ao iniciar (npm run db:verificar) e recusa subir se algo estiver faltando.
-- Todas as senhas ficam somente em usuarios.senha_hash (bcrypt).
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS `gestagio_banco` DEFAULT CHARACTER SET utf8mb4;
USE `gestagio_banco`;

-- ─────────────────────────── Cadastros base ───────────────────────────

CREATE TABLE IF NOT EXISTS `endereco` (
    endereco_id INT AUTO_INCREMENT PRIMARY KEY,
    cep CHAR(8) NOT NULL,
    logradouro VARCHAR(255) NOT NULL,
    numero VARCHAR(20),
    complemento VARCHAR(100),
    bairro VARCHAR(100) NOT NULL,
    cidade VARCHAR(100) NOT NULL,
    estado CHAR(2) NOT NULL,
    pais VARCHAR(50) DEFAULT 'Brasil'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `empresa` (
    empresa_id INT AUTO_INCREMENT PRIMARY KEY,
    endereco_id INT,
    nome VARCHAR(350) NOT NULL,
    cnpj CHAR(14) NOT NULL,
    telefone CHAR(11),
    email VARCHAR(254) NOT NULL,
    area_atuacao VARCHAR(254),
    criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_empresa_cnpj (cnpj),
    FOREIGN KEY (endereco_id) REFERENCES endereco(endereco_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `instituicao_ensino` (
    instituicao_id INT AUTO_INCREMENT PRIMARY KEY,
    endereco_id INT,
    nome VARCHAR(254) NOT NULL,
    cnpj CHAR(14) NOT NULL,
    telefone CHAR(11),
    email VARCHAR(254) NOT NULL,
    criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_instituicao_cnpj (cnpj),
    FOREIGN KEY (endereco_id) REFERENCES endereco(endereco_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `curso` (
    curso_id INT AUTO_INCREMENT PRIMARY KEY,
    instituicao_id INT NOT NULL,
    nome VARCHAR(254) NOT NULL,
    grau VARCHAR(254),
    UNIQUE KEY uq_curso_instituicao_nome (instituicao_id, nome),
    FOREIGN KEY (instituicao_id) REFERENCES instituicao_ensino(instituicao_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Supervisor (modelo original). Ainda sem tela no sistema; mantido por compatibilidade.
CREATE TABLE IF NOT EXISTS `supervisor` (
    supervisor_id INT AUTO_INCREMENT PRIMARY KEY,
    empresa_id INT NOT NULL,
    nome VARCHAR(254),
    cpf CHAR(11),
    email VARCHAR(254),
    telefone CHAR(11),
    FOREIGN KEY (empresa_id) REFERENCES empresa(empresa_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Coordenador pertence a uma empresa (cadastrado pela própria empresa).
-- instituicao_id é mantido do modelo anterior e não é usado pelas telas atuais.
CREATE TABLE IF NOT EXISTS `coordenador` (
    coordenador_id INT AUTO_INCREMENT PRIMARY KEY,
    empresa_id INT NOT NULL,
    instituicao_id INT NULL,
    nome VARCHAR(254) NOT NULL,
    email VARCHAR(254) NOT NULL,
    cpf CHAR(11) NOT NULL,
    telefone VARCHAR(20),
    cargo VARCHAR(100),
    departamento VARCHAR(100),
    criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_coordenador_cpf (cpf),
    FOREIGN KEY (empresa_id) REFERENCES empresa(empresa_id),
    FOREIGN KEY (instituicao_id) REFERENCES instituicao_ensino(instituicao_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `estagiario` (
    estagiario_id INT AUTO_INCREMENT PRIMARY KEY,
    instituicao_id INT NOT NULL,
    curso_id INT NOT NULL,
    nome VARCHAR(254) NOT NULL,
    cpf CHAR(11) NOT NULL,
    email VARCHAR(254),
    telefone CHAR(11),
    data_nascimento DATE,
    matricula VARCHAR(250) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pendente',   -- pendente | ativo | finalizado
    observacoes TEXT,
    inicio DATE,
    UNIQUE KEY uq_estagiario_cpf (cpf),
    UNIQUE KEY uq_estagiario_matricula (instituicao_id, matricula),
    FOREIGN KEY (instituicao_id) REFERENCES instituicao_ensino(instituicao_id),
    FOREIGN KEY (curso_id) REFERENCES curso(curso_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─────────────────────── Autenticação (login) ───────────────────────
-- Uma linha por conta. O login usa `codigo` (CPF/CNPJ só com dígitos) + senha.
-- Exatamente UMA das quatro FKs é preenchida, conforme `tipo` (garantido pela API).
CREATE TABLE IF NOT EXISTS `usuarios` (
    usuario_id INT AUTO_INCREMENT PRIMARY KEY,
    tipo ENUM('empresa','instituicao','coordenador','estagiario') NOT NULL,
    codigo VARCHAR(14) NOT NULL,
    email VARCHAR(254),
    senha_hash VARCHAR(100) NOT NULL,
    nome VARCHAR(254),
    empresa_id INT NULL,
    instituicao_id INT NULL,
    coordenador_id INT NULL,
    estagiario_id INT NULL,
    criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_usuarios_codigo (codigo),
    UNIQUE KEY uq_usuarios_email (email),
    FOREIGN KEY (empresa_id) REFERENCES empresa(empresa_id) ON DELETE CASCADE,
    FOREIGN KEY (instituicao_id) REFERENCES instituicao_ensino(instituicao_id) ON DELETE CASCADE,
    FOREIGN KEY (coordenador_id) REFERENCES coordenador(coordenador_id) ON DELETE CASCADE,
    FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ───────────────────── Estágio, TCE e assinaturas ─────────────────────

-- Modelo original (estagiário × empresa × supervisor). Ainda sem tela; mantido.
CREATE TABLE IF NOT EXISTS `estagio` (
    estagio_id INT AUTO_INCREMENT PRIMARY KEY,
    estagiario_id INT NOT NULL,
    empresa_id INT NOT NULL,
    supervisor_id INT NOT NULL,
    data_inicio DATE,
    data_fim_prevista DATE,
    data_fim_real DATE,
    FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id),
    FOREIGN KEY (empresa_id) REFERENCES empresa(empresa_id),
    FOREIGN KEY (supervisor_id) REFERENCES supervisor(supervisor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- TCE: vínculo tripartite estagiário × empresa × instituição.
CREATE TABLE IF NOT EXISTS `TCE` (
    tce_id INT AUTO_INCREMENT PRIMARY KEY,
    tipo_atividade VARCHAR(1000),
    carga_horaria INT NOT NULL,                 -- horas semanais
    jornada_diaria INT,
    bolsa_estagio_valor DECIMAL(10,2),
    valor_auxilio_transporte DECIMAL(10,2),
    data_inicio DATE NOT NULL,
    data_fim_prevista DATE,
    status_estagiario BOOLEAN NOT NULL DEFAULT FALSE,   -- TRUE quando as 3 partes assinaram
    estagiario_id INT NOT NULL,
    instituicao_id INT NOT NULL,
    empresa_id INT NOT NULL,
    supervisor_nome VARCHAR(254),
    orientador_nome VARCHAR(254),
    status VARCHAR(20) NOT NULL DEFAULT 'pendente',     -- pendente | aguardando | assinado
    criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_tce_estagiario_empresa_inicio (estagiario_id, empresa_id, data_inicio),
    FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id),
    FOREIGN KEY (instituicao_id) REFERENCES instituicao_ensino(instituicao_id),
    FOREIGN KEY (empresa_id) REFERENCES empresa(empresa_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `tce_assinatura` (
    tce_id INT NOT NULL,
    papel ENUM('empresa','instituicao','estagiario') NOT NULL,
    assinado BOOLEAN NOT NULL DEFAULT FALSE,
    nome VARCHAR(254) NOT NULL DEFAULT '',
    assinado_em DATETIME NULL,
    usuario_id INT NULL,                         -- conta que assinou (trilha de auditoria)
    PRIMARY KEY (tce_id, papel),
    FOREIGN KEY (tce_id) REFERENCES TCE(tce_id) ON DELETE CASCADE,
    FOREIGN KEY (usuario_id) REFERENCES usuarios(usuario_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Modelos originais ainda sem tela: atividades (por estágio) e frequencia.
-- O registro de ponto usado pelo sistema hoje é a tabela `ponto`.
CREATE TABLE IF NOT EXISTS `atividades` (
    atividade_id INT AUTO_INCREMENT PRIMARY KEY,
    estagio_id INT NOT NULL,
    descricao_atividade VARCHAR(2500),
    data_inicio DATE,
    data_entrega DATE,
    FOREIGN KEY (estagio_id) REFERENCES estagio(estagio_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `frequencia` (
    frequencia_id INT AUTO_INCREMENT PRIMARY KEY,
    dia DATE,
    hora_entrada TIME,
    hora_saida TIME,
    estagiario_id INT NOT NULL,
    FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ───────────────────── Acompanhamento do estágio ─────────────────────

CREATE TABLE IF NOT EXISTS `tarefa` (
    tarefa_id INT AUTO_INCREMENT PRIMARY KEY,
    estagiario_id INT NOT NULL,
    coordenador_id INT NULL,                     -- quem atribuiu
    titulo VARCHAR(254) NOT NULL,
    descricao TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'pendente',   -- pendente | emandamento | finalizado
    prioridade VARCHAR(10) NOT NULL DEFAULT 'media',  -- baixa | media | alta
    prazo DATE NOT NULL,
    progresso TINYINT UNSIGNED NOT NULL DEFAULT 0,
    resposta_em DATETIME NULL,                   -- última entrega do estagiário
    criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id),
    FOREIGN KEY (coordenador_id) REFERENCES coordenador(coordenador_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Anexos das tarefas: 'material' (do coordenador, no máx. 1) e 'entrega' (do estagiário).
CREATE TABLE IF NOT EXISTS `tarefa_arquivo` (
    arquivo_id INT AUTO_INCREMENT PRIMARY KEY,
    tarefa_id INT NOT NULL,
    tipo ENUM('material','entrega') NOT NULL,
    nome VARCHAR(255) NOT NULL,
    mime VARCHAR(150) NOT NULL,
    tamanho INT NOT NULL,
    conteudo LONGBLOB NOT NULL,
    enviado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (tarefa_id) REFERENCES tarefa(tarefa_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `relatorio` (
    relatorio_id INT AUTO_INCREMENT PRIMARY KEY,
    estagiario_id INT NOT NULL,
    titulo VARCHAR(254),
    conteudo TEXT NOT NULL,
    data_envio DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Registro de ponto: no máximo uma linha por estagiário por dia.
CREATE TABLE IF NOT EXISTS `ponto` (
    ponto_id INT AUTO_INCREMENT PRIMARY KEY,
    estagiario_id INT NOT NULL,
    dia DATE NOT NULL,
    hora_entrada TIME NULL,
    hora_saida TIME NULL,
    UNIQUE KEY uq_ponto_estagiario_dia (estagiario_id, dia),
    FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Avaliação periódica do coordenador (notas de 1 a 5), vinculada ao TCE vigente.
CREATE TABLE IF NOT EXISTS `avaliacao` (
    avaliacao_id INT AUTO_INCREMENT PRIMARY KEY,
    tce_id INT NOT NULL,
    estagiario_id INT NOT NULL,
    coordenador_id INT NULL,
    periodo VARCHAR(20) NOT NULL,
    pontualidade TINYINT NOT NULL,
    postura TINYINT NOT NULL,
    desempenho TINYINT NOT NULL,
    observacao TEXT,
    data_avaliacao DATE NOT NULL,
    FOREIGN KEY (tce_id) REFERENCES TCE(tce_id),
    FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id),
    FOREIGN KEY (coordenador_id) REFERENCES coordenador(coordenador_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `autoavaliacao` (
    autoavaliacao_id INT AUTO_INCREMENT PRIMARY KEY,
    estagiario_id INT NOT NULL,
    satisfacao TINYINT NOT NULL,
    clareza TINYINT NOT NULL,
    nota_empresa TINYINT NOT NULL,
    nota_coordenador TINYINT NOT NULL,
    comentario TEXT,
    data_avaliacao DATE NOT NULL,
    FOREIGN KEY (estagiario_id) REFERENCES estagiario(estagiario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `mensagem` (
    mensagem_id INT AUTO_INCREMENT PRIMARY KEY,
    remetente_tipo VARCHAR(30) NOT NULL,
    remetente_nome VARCHAR(254),
    remetente_usuario_id INT NULL,
    destinatario_id INT NOT NULL,                -- estagiário destinatário
    texto TEXT NOT NULL,
    data_hora DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (remetente_usuario_id) REFERENCES usuarios(usuario_id) ON DELETE SET NULL,
    FOREIGN KEY (destinatario_id) REFERENCES estagiario(estagiario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

