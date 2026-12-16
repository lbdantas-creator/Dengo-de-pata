// Validação de imagem enviada como data URL (foto do pet e foto do
// serviço).
//
// Antes só o prefixo "data:image/jpeg;base64," era conferido: qualquer
// texto em base64 passava, mesmo não sendo imagem nenhuma. Agora o
// conteúdo é decodificado e conferido de verdade:
// - base64 estrito (alfabeto, tamanho múltiplo de 4 e preenchimento
//   correto — decodificar e recodificar precisa dar o mesmo texto);
// - tamanho decodificado dentro do teto (cerca de 300 KB);
// - "magic bytes" do formato declarado (JPEG, PNG ou WebP): um PNG
//   declarado como JPEG é recusado;
// - dimensões lidas do cabeçalho (PNG IHDR, JPEG SOF, WebP
//   VP8/VP8L/VP8X), entre 1 e 2048 px por lado. O site redimensiona
//   no navegador antes de enviar, então foto legítima cabe folgada;
//   cabeçalho ilegível é recusado.
//
// Isto não é um antivírus nem decodifica a imagem inteira: é a
// barreira para lixo e arquivo disfarçado não irem parar no banco.

const IMAGEM_MAX_BYTES = 300 * 1024;
const IMAGEM_MAX_DIMENSAO = 2048;

function dimensoesPng(buffer) {
    // Assinatura (8) + tamanho do IHDR (4) + "IHDR" (4) + largura e
    // altura em big-endian.
    if (buffer.length < 24 ||
        buffer.toString('ascii', 12, 16) !== 'IHDR') {
        return null;
    }
    return {
        largura: buffer.readUInt32BE(16),
        altura: buffer.readUInt32BE(20)
    };
}

function dimensoesJpeg(buffer) {
    // Percorre os segmentos até um SOF0/SOF1/SOF2, que traz altura e
    // largura. Segmentos têm marcador FF xx + tamanho (inclui os 2
    // bytes do tamanho); RSTn e SOI/EOI não têm tamanho.
    let posicao = 2;
    while (posicao + 4 <= buffer.length) {
        if (buffer[posicao] !== 0xff) {
            return null;
        }
        const marcador = buffer[posicao + 1];
        if (marcador === 0xc0 || marcador === 0xc1 ||
            marcador === 0xc2) {
            if (posicao + 9 > buffer.length) {
                return null;
            }
            return {
                altura: buffer.readUInt16BE(posicao + 5),
                largura: buffer.readUInt16BE(posicao + 7)
            };
        }
        if (marcador === 0xd8 || marcador === 0x01 ||
            (marcador >= 0xd0 && marcador <= 0xd9)) {
            posicao += 2;
            continue;
        }
        const tamanho = buffer.readUInt16BE(posicao + 2);
        if (tamanho < 2) {
            return null;
        }
        posicao += 2 + tamanho;
    }
    return null;
}

function dimensoesWebp(buffer) {
    if (buffer.length < 21) {
        return null;
    }
    const tipo = buffer.toString('ascii', 12, 16);

    if (tipo === 'VP8X') {
        // Canvas: largura-1 e altura-1 em 24 bits little-endian.
        if (buffer.length < 30) {
            return null;
        }
        return {
            largura: buffer.readUIntLE(24, 3) + 1,
            altura: buffer.readUIntLE(27, 3) + 1
        };
    }

    if (tipo === 'VP8L') {
        // Assinatura 0x2f e depois 14 bits de largura-1 e 14 de
        // altura-1, empacotados little-endian.
        if (buffer.length < 25 || buffer[20] !== 0x2f) {
            return null;
        }
        const bits = buffer.readUInt32LE(21);
        return {
            largura: (bits & 0x3fff) + 1,
            altura: ((bits >> 14) & 0x3fff) + 1
        };
    }

    if (tipo === 'VP8 ') {
        // Frame com perdas: start code 9d 01 2a e dimensões em
        // 14 bits (os 2 bits altos são escala).
        if (buffer.length < 30 ||
            buffer[23] !== 0x9d || buffer[24] !== 0x01 ||
            buffer[25] !== 0x2a) {
            return null;
        }
        return {
            largura: buffer.readUInt16LE(26) & 0x3fff,
            altura: buffer.readUInt16LE(28) & 0x3fff
        };
    }

    return null;
}

const FORMATOS = {
    jpeg: {
        magic: buffer => buffer.length >= 3 &&
            buffer[0] === 0xff && buffer[1] === 0xd8 &&
            buffer[2] === 0xff,
        dimensoes: dimensoesJpeg
    },
    png: {
        magic: buffer => buffer.length >= 8 &&
            buffer.subarray(0, 8).equals(Buffer.from([
                0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a
            ])),
        dimensoes: dimensoesPng
    },
    webp: {
        magic: buffer => buffer.length >= 12 &&
            buffer.toString('ascii', 0, 4) === 'RIFF' &&
            buffer.toString('ascii', 8, 12) === 'WEBP',
        dimensoes: dimensoesWebp
    }
};

// Valida uma data URL de imagem. Devolve { ok: true, formato,
// largura, altura, bytes } ou { ok: false }.
function validarDataUrlImagem(valor, { maxBytes = IMAGEM_MAX_BYTES } = {}) {
    if (typeof valor !== 'string') {
        return { ok: false };
    }

    const casamento = valor.match(
        /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/
    );
    if (!casamento) {
        return { ok: false };
    }

    const [, formato, base64] = casamento;
    if (base64.length % 4 !== 0) {
        return { ok: false };
    }

    const buffer = Buffer.from(base64, 'base64');
    // Base64 estrito: recodificar precisa reproduzir o texto. Isso
    // barra preenchimento errado e bits sobrando que o decodificador
    // toleraria em silêncio.
    if (buffer.length === 0 || buffer.length > maxBytes ||
        buffer.toString('base64') !== base64) {
        return { ok: false };
    }

    const definicao = FORMATOS[formato];
    if (!definicao.magic(buffer)) {
        return { ok: false };
    }

    const dimensoes = definicao.dimensoes(buffer);
    if (!dimensoes ||
        dimensoes.largura < 1 || dimensoes.altura < 1 ||
        dimensoes.largura > IMAGEM_MAX_DIMENSAO ||
        dimensoes.altura > IMAGEM_MAX_DIMENSAO) {
        return { ok: false };
    }

    return {
        ok: true,
        formato,
        largura: dimensoes.largura,
        altura: dimensoes.altura,
        bytes: buffer.length
    };
}

module.exports = {
    IMAGEM_MAX_BYTES,
    IMAGEM_MAX_DIMENSAO,
    validarDataUrlImagem
};
