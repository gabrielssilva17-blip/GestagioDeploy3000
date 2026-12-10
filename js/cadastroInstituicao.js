let consultando = false;

const campoCNPJ = document.getElementById("cnpj");

campoCNPJ.addEventListener("input", function () {
    const cnpj = this.value.replace(/\D/g, "");
    if (cnpj.length === 14 && !consultando) {
        consultaCNPJ();
    }
});

function consultaCNPJ() {
    consultando = true;
    let cnpj = document.getElementById("cnpj").value.replace(/\D/g, "");
    let url = (window.API_URL || "http://localhost:3000/api") + "/cnpj/" + cnpj;

    fetch(url)
        .then(response => {
            if (!response.ok) throw new Error("CNPJ não encontrado.");
            return response.json();
        })
        .then(data => {
            const principal = String(data.cnae_fiscal).startsWith("85");
            const secundario = (data.cnaes_secundarios || []).some(cnae =>
                String(cnae.codigo).startsWith("85")
            );

            if (!principal && !secundario) {
                alert("Este CNPJ não pertence a uma instituição de ensino.");
                document.getElementById("cnpj").value = "";
                document.getElementById("cnpj").focus();
                return;
            }

            document.getElementById("empresa").value = data.nome_fantasia || data.razao_social || '';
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
            alert(error.message);
            document.getElementById("cnpj").value = "";
            document.getElementById("cnpj").focus();
            console.error(error);
        })
        .finally(() => {
            consultando = false;
        });
}

async function salvarInstituicao() {
    const botao = document.querySelector('.btn-cadastrar');
    const instituicaoData = {
        nome: document.getElementById('empresa').value.trim(),
        cnpj: document.getElementById('cnpj').value.replace(/\D/g, ''),
        telefone: document.getElementById('telefone')?.value.replace(/\D/g, '') || '',
        email: document.getElementById('email')?.value.trim() || '',
        senha: document.getElementById('senha')?.value || '',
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

    if (typeof validarCNPJ === 'function' && !validarCNPJ(instituicaoData.cnpj)) {
        alert('CNPJ inválido. Confira o número digitado.');
        return;
    }

    if (botao) botao.disabled = true;
    try {
        // O cadastro só é considerado concluído quando o banco confirma (201).
        await API.criarInstituicao(instituicaoData);
        const codigo = formatarCNPJ(instituicaoData.cnpj);
        alert('Instituição cadastrada com sucesso!\n\nUse o CNPJ (' + codigo + ') e a senha cadastrada para entrar no sistema.');
        window.location.href = 'index.html';
    } catch (error) {
        alert('Não foi possível cadastrar a instituição: ' + error.message);
    } finally {
        if (botao) botao.disabled = false;
    }
}

const formInstituicao = document.querySelector('.cadastro-instituicao') || document.querySelector('form');
if (formInstituicao) {
    formInstituicao.addEventListener('submit', function (e) {
        e.preventDefault();
        salvarInstituicao();
    });
} else {
    console.error('cadastroInstituicao.js: formulário de cadastro não encontrado.');
}