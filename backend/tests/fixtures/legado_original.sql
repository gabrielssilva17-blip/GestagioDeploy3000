CREATE schema IF NOT EXISTS `gestagio_banco`;
USE gestagio_banco;



create table if not exists `endereco` (
    endereco_id int auto_increment primary key,
    cep CHAR(8) NOT NULL,
    logradouro VARCHAR(255) NOT NULL,
    numero VARCHAR(20),
    complemento VARCHAR(100),
    bairro VARCHAR(100) NOT NULL,
    cidade VARCHAR(100) NOT NULL,
    estado CHAR(2) NOT NULL,
    pais VARCHAR(50) DEFAULT 'Brasil'
);

create table if not exists `empresa` (
    empresa_id int auto_increment primary key,
    endereco_id int,
    nome VARCHAR(350),
    cnpj char(14),
    telefone char(11),
    email varchar(254),
    area_atuacao varchar(254),
    foreign key (endereco_id) references endereco(endereco_id)
);

create table if not exists `instituicao_ensino`(
    instituicao_id int auto_increment primary key,
    endereco_id int,
    nome varchar(254),
    cnpj char(14),
    telefone char(11),
    email varchar(254),
    foreign key (endereco_id) references endereco(endereco_id)
);

create table if not exists `curso`(
    curso_id int auto_increment primary key,
    instituicao_id INT NOT NULL,
    nome varchar(254),
    grau varchar(254),
    foreign key (instituicao_id) references instituicao_ensino(instituicao_id)
);

create table if not exists `supervisor`(
    supervisor_id int auto_increment primary key,
    empresa_id int not null,
    nome varchar(254),
    cpf char(11),
    email varchar(254),
    telefone char(11),
    foreign key (empresa_id) references empresa(empresa_id)
);

create table if not exists `estagiario`(
    estagiario_id int auto_increment primary key,
    instituicao_id int not null,
    curso_id int not null,
    nome varchar(254),
    cpf char(11),
    email varchar(254),
    telefone char(11),
    data_nascimento date,
    matricula varchar(250),
    foreign key (instituicao_id) references instituicao_ensino(instituicao_id),
    foreign key (curso_id) references curso(curso_id)
);

-- Tabela de relacionamento das entidades --

create table if not exists `estagio`(
    estagio_id int auto_increment primary key,
    estagiario_id int not null,
    empresa_id int not null,
    supervisor_id int not null,
    data_inicio date,
    data_fim_prevista date,
    data_fim_real date,
    foreign key (estagiario_id) references estagiario(estagiario_id),
    foreign key (empresa_id) references empresa(empresa_id),
    foreign key (supervisor_id) references supervisor(supervisor_id)
);

-- Tabela vinculo do estagio (TCE) --

create table if not exists `TCE`(
    tce_id int auto_increment primary key,
    tipo_atividade varchar(1000),
    carga_horaria int,
    jornada_diaria int,
    bolsa_estagio_valor decimal(10,2),
    valor_auxilio_transporte decimal(10,2),
    data_inicio date,
    data_fim_prevista date,
    status_estagiario BOOLEAN,
    estagiario_id int not null,
    instituicao_id int not null,
    empresa_id int not null,
    foreign key (estagiario_id) references estagiario(estagiario_id),
    foreign key (instituicao_id) references instituicao_ensino(instituicao_id),
    foreign key (empresa_id) references empresa(empresa_id)
);

-- Atividades --

create table if not exists `atividades`(
    atividade_id int auto_increment primary key,
    estagio_id int not null,
    descricao_atividade varchar(2500),
    data_inicio date,
    data_entrega date,
    foreign key (estagio_id) references estagio(estagio_id)
);

-- Frequencia --

create table if not exists `frequencia`(
    frequencia_id int auto_increment primary key,
    dia date,
    hora_entrada time,
    hora_saida time,
    estagiario_id int not null,
    foreign key(estagiario_id) references estagiario(estagiario_id)
);

-- Avaliacao --

create table if not exists `avaliacao`(
    avaliacao_id int auto_increment primary key,
    tce_id int not null,
    estagiario_id int not null,
    nota int,
    avaliacao varchar(1500),
    data_avaliacao date,
    foreign key (tce_id) references TCE(tce_id),
    foreign key (estagiario_id) references estagiario(estagiario_id)
);
