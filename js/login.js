
class LoginController {
  constructor({
    formSelector = "form",
    codigoSelector = 'input[type="text"]',
    senhaSelector = 'input[type="password"]',
    lembrarSelector = 'input[type="checkbox"]',
  } = {}) {
    this.form = document.querySelector(formSelector);
    this.inputCodigo = document.querySelector(codigoSelector);
    this.inputSenha = document.querySelector(senhaSelector);
    this.inputLembrar = document.querySelector(lembrarSelector);

    this.rotas = {
      instituicao: "instituicao.html",
      empresa: "empresa.html",
      coordenador: "coordenador.html",
      estagiario: "estagiario.html",
    };

    this.mensagemErro = null;
  }

  init() {
    if (!this.form) {
      console.error("LoginController: formulário não encontrado.");
      return;
    }
    this.criarMensagemErro();
    this.form.addEventListener("submit", (evento) => this.handleSubmit(evento));
    const aviso = Sessao.avisoPendente();
    if (aviso) this.exibirErro(aviso);
    if (typeof aplicarMascaraDocumento === 'function') aplicarMascaraDocumento(this.inputCodigo);
  }

  criarMensagemErro() {
    this.mensagemErro = this.form.querySelector(".mensagem-erro");
    if (!this.mensagemErro) {
      this.mensagemErro = document.createElement("p");
      this.mensagemErro.className = "mensagem-erro";
      this.mensagemErro.style.color = "#d93025";
      this.mensagemErro.style.fontSize = "13px";
      this.mensagemErro.style.marginTop = "8px";
      this.mensagemErro.style.display = "none";
      const botao = this.form.querySelector('button[type="submit"]');
      this.form.insertBefore(this.mensagemErro, botao);
    }
  }

  exibirErro(texto) {
    this.mensagemErro.textContent = texto;
    this.mensagemErro.style.display = "block";
  }

  limparErro() {
    this.mensagemErro.style.display = "none";
    this.mensagemErro.textContent = "";
  }

  async handleSubmit(evento) {
    evento.preventDefault();
    this.limparErro();

    const identificador = this.inputCodigo.value.trim();
    const senha = this.inputSenha.value;

    if (!identificador || !senha) {
      this.exibirErro("Preencha o CPF/CNPJ e a senha.");
      return;
    }

    const botao = this.form.querySelector('button[type="submit"]');
    if (botao) botao.disabled = true;

    try {
      // A autenticação é feita exclusivamente pelo backend (MySQL + bcrypt).
      const resp = await API.login(identificador, senha);
      this.salvarSessao(resp, identificador);
      this.redirecionar(resp.usuario.tipo);
    } catch (e) {
      // 401 = credenciais inválidas; qualquer outra falha (servidor/banco fora do ar etc.) é informada como tal.
      this.exibirErro(e.status === 401 ? "CPF/CNPJ ou senha inválidos." : e.message);
    } finally {
      if (botao) botao.disabled = false;
    }
  }

  /** Guarda só o token de sessão (sessionStorage). A senha nunca é armazenada. */
  salvarSessao(resp, identificador) {
    Sessao.iniciar(resp);
    void identificador;
  }

  redirecionar(tipo) {
    const destino = this.rotas[tipo];
    if (!destino) {
      this.exibirErro("Tipo de usuário não reconhecido.");
      return;
    }
    window.location.replace(destino);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  new LoginController().init();
});