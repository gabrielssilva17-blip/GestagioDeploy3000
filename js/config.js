// Configuração por ambiente. Carregue este arquivo ANTES de api.js em cada página.
// Para fixar a URL da API manualmente, defina window.API_URL antes deste script.
(function () {
  if (window.API_URL) return;
  const { protocol, hostname, port, origin } = window.location;

  if (protocol === 'file:' || !hostname) {
    // Aberto direto do disco: aponta para a API local na porta 3000.
    window.API_URL = 'http://localhost:3000/api';
  } else if ((hostname === 'localhost' || hostname === '127.0.0.1') && port && !['80', '443', '3000'].includes(port)) {
    // Servidor estático local (Live Server, Live Preview, etc.): API Node.js na porta 3000.
    window.API_URL = `http://${hostname}:3000/api`;
  } else {
    // Mesma origem (API servindo o frontend na porta 3000, Docker/Nginx, HTTPS ou proxy reverso).
    window.API_URL = `${origin}/api`;
  }
})();
