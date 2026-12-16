// Promove uma conta existente a dono da Dengo de Pata.
//
// A conta de dono nunca nasce pelo site: primeiro a pessoa se cadastra
// normalmente (como cliente) e depois quem tem acesso ao servidor roda
// este script uma única vez para promovê-la. É a partir dessa conta que
// os funcionários são criados pela área do dono.
//
// Uso (a partir da pasta backend, com o .env configurado):
//   node scripts/promover-dono.js email@exemplo.com
//   npm run promover-dono -- email@exemplo.com
//
// O e-mail também pode vir da variável PROMOVER_DONO_EMAIL. Nenhum
// segredo é impresso; a saída mostra só nome, e-mail e o novo papel.

const pool = require('../database');

async function promoverDono() {
    const email = (process.argv[2] || process.env.PROMOVER_DONO_EMAIL || '')
        .trim()
        .toLowerCase();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        console.error(
            'Informe o e-mail da conta: ' +
            'node scripts/promover-dono.js email@exemplo.com'
        );
        process.exitCode = 1;
        return;
    }

    try {
        const resultado = await pool.query(
            `UPDATE customers
             SET role = 'dono', ativo = TRUE
             WHERE LOWER(email) = $1
             RETURNING id, full_name, email, role`,
            [email]
        );

        if (resultado.rows.length === 0) {
            console.error(
                'Nenhuma conta encontrada com este e-mail. ' +
                'A pessoa precisa se cadastrar no site primeiro, ' +
                'e a migração 002 precisa já ter sido aplicada.'
            );
            process.exitCode = 1;
            return;
        }

        const conta = resultado.rows[0];

        console.log(
            `Conta promovida a dono: ${conta.full_name} ` +
            `<${conta.email}> (id ${conta.id}).`
        );
        console.log(
            'Agora ela entra pelo login normal do site e cai na área ' +
            'do dono, onde pode criar os funcionários.'
        );

    } catch (erro) {
        console.error('Erro ao promover a conta:', erro.message);
        process.exitCode = 1;

    } finally {
        await pool.end();
    }
}

promoverDono();
