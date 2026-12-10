document.addEventListener("DOMContentLoaded", () => {
  const abertura = document.getElementById("abertura");
  const painel = document.getElementById("painel");
  const texto = document.getElementById("texto-boas-vindas");
  const subtexto = document.getElementById("subtexto");
  if (!abertura || !texto || !subtexto) return;

  const usuario = (window.Sessao && Sessao.usuario()) || {};

  const mapa = {
    coordenador: "Coordenador",
    empresa: "Empresa",
    instituicao: "Instituição",
    estagiario: "Estagiário"
  };
  const tipo = mapa[String(usuario.tipo || "").toLowerCase()] || "Usuário";
  const mensagem = `Bem-vindo, ${tipo}!`;
  let posicao = 0;

  texto.textContent = "";
  if (painel) painel.classList.remove("visivel");

  function escrever() {
    if (posicao < mensagem.length) {
      texto.textContent += mensagem.charAt(posicao++);
      setTimeout(escrever, 65);
      return;
    }
    subtexto.classList.add("aparecer");
    setTimeout(() => {
      abertura.classList.add("saindo");
      if (painel) painel.classList.add("visivel");
      else document.querySelector(".app")?.classList.add("visivel");
    }, 1800);
  }

  setTimeout(escrever, 500);
});
