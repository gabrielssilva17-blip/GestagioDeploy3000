let ultimoCNPJ = "";

const campoCNPJ = document.getElementById("cnpj");

campoCNPJ.addEventListener("input", function () {
    const cnpj = this.value.replace(/\D/g, "");
    if (cnpj.length === 14 && cnpj !== ultimoCNPJ) {
        ultimoCNPJ = cnpj;
        consultaCNPJ();
    }
});

function consultaCNPJ() {
    let cnpj = document.getElementById("cnpj").value.replace(/\D/g, "");
    const statusEl = document.getElementById("statusConsulta");
    let url = (window.API_URL || "http://localhost:3000/api") + "/cnpj/" + cnpj;

    if (statusEl) {
        statusEl.textContent = "Consultando CNPJ...";
        statusEl.style.color = "";
    }

    fetch(url)
        .then(response => {
            if (!response.ok) throw new Error("CNPJ não encontrado.");
            return response.json();
        })
        .then(data => {
            if (statusEl) {
                statusEl.textContent = " Dados preenchidos automaticamente";
                statusEl.style.color = "green";
            }

            document.getElementById("empresa").value = data.nome_fantasia || '';
            document.getElementById("rua").value = data.logradouro || '';
            document.getElementById("numero").value = data.numero || '';
            if (document.getElementById("complemento")) document.getElementById("complemento").value = data.complemento || '';
            document.getElementById("bairro").value = data.bairro || '';
            document.getElementById("cidade").value = data.municipio || '';
            document.getElementById("estado").value = data.uf || '';

            if (document.getElementById("cep")) document.getElementById("cep").value = data.cep || '';
            if (document.getElementById("telefone") && data.telefone1) document.getElementById("telefone").value = data.telefone1;
            if (document.getElementById("email") && data.email) document.getElementById("email").value = data.email;
        })
        .catch(error => {
            if (statusEl) {
                statusEl.textContent = "⚠ " + error.message;
                statusEl.style.color = "red";
            }
            console.error(error);
        });
}

async function salvarEmpresa() {
    const botao = document.querySelector('.btn-cadastrar');
    const empresaData = {
        cnpj: document.getElementById('cnpj').value.replace(/\D/g, ''),
        nome: document.getElementById('empresa').value.trim(),
        telefone: document.getElementById('telefone')?.value.replace(/\D/g, '') || '',
        email: document.getElementById('email')?.value.trim() || '',
        senha: document.getElementById('senha')?.value || '',
        area_atuacao: document.getElementById('area_atuacao')?.value.trim() || '',
        endereco: {
            cep: document.getElementById('cep')?.value.replace(/\D/g, '') || '',
            logradouro: document.getElementById('rua')?.value.trim() || '',
            numero: document.getElementById('numero')?.value.trim() || '',
            complemento: document.getElementById('complemento')?.value.trim() || '',
            bairro: document.getElementById('bairro')?.value.trim() || '',
            cidade: document.getElementById('cidade')?.value.trim() || '',
            estado: document.getElementById('estado')?.value.trim().toUpperCase() || '',
            pais: document.getElementById('pais')?.value.trim() || 'Brasil'
        }
    };

    if (typeof validarCNPJ === 'function' && !validarCNPJ(empresaData.cnpj)) {
        alert('CNPJ inválido. Confira o número digitado.');
        return;
    }

    if (botao) botao.disabled = true;
    try {
        // O cadastro só é considerado concluído quando o banco confirma (201).
        await API.criarEmpresa(empresaData);
        const codigo = formatarCNPJ(empresaData.cnpj);
        alert('Empresa cadastrada com sucesso!\n\nUse o CNPJ (' + codigo + ') e a senha cadastrada para entrar no sistema.');
        window.location.href = 'index.html';
    } catch (error) {
        alert('Não foi possível cadastrar a empresa: ' + error.message);
    } finally {
        if (botao) botao.disabled = false;
    }
}

document.querySelector('.cadastro-empresa').addEventListener('submit', function (e) {
    e.preventDefault();
    salvarEmpresa();
});