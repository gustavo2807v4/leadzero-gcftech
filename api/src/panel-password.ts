/**
 * Define a senha do painel. Rodar no servidor, com terminal interativo:
 *   docker exec -it leadzero_api npx tsx src/panel-password.ts
 * A senha é digitada sem aparecer na tela e só o hash vai para o banco.
 */
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { closeDb, setPanelPassword } from './db.js';
import { hashPassword } from './panel-auth.js';

function ask(question: string): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

if (!process.stdin.isTTY) {
  console.error('Rode com terminal interativo: docker exec -it leadzero_api npx tsx src/panel-password.ts');
  process.exit(1);
}
const first = await ask('Nova senha do painel (mínimo 12 caracteres): ');
if (first.length < 12) {
  console.error('Senha curta demais. Nada foi alterado.');
  process.exit(1);
}
if ((await ask('Repita a senha: ')) !== first) {
  console.error('As senhas não conferem. Nada foi alterado.');
  process.exit(1);
}
await setPanelPassword(await hashPassword(first));
await closeDb();
console.log('Senha do painel definida. Sessões abertas com a senha anterior foram encerradas.');
