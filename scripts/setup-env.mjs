import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const ROOT_DIR = process.cwd();
const ENV_EXAMPLE_PATH = path.join(ROOT_DIR, '.env.example');
const ENV_PATH = path.join(ROOT_DIR, '.env');

function ensureDataDirectories() {
  const dirs = [
    'data',
    'data/uploads',
    'data/outputs',
    'data/thumbs',
    'data/audit_frames',
    'data/tmp',
  ];
  for (const rel of dirs) {
    const target = path.join(ROOT_DIR, rel);
    if (!fs.existsSync(target)) {
      fs.mkdirSync(target, { recursive: true });
    }
  }
  console.log('✓ Diretórios de dados (data/*) verificados.');
  console.log('  - Vídeos cortados (.mp4 / .srt): data/outputs/');
  console.log('  - Vídeos enviados (brutos):      data/uploads/');
}

function setOrUpdateEnvLine(content, key, value) {
  const escaped = value.replace(/"/g, '\\"');
  const line = `${key}="${escaped}"`;
  const regex = new RegExp(`^${key}=.*$`, 'm');
  if (regex.test(content)) {
    return content.replace(regex, line);
  }
  return `${content.trimEnd()}\n${line}\n`;
}

async function main() {
  ensureDataDirectories();

  if (fs.existsSync(ENV_PATH)) {
    console.log('✓ Arquivo .env já existe e foi preservado sem alterações.');
    return;
  }

  if (!fs.existsSync(ENV_EXAMPLE_PATH)) {
    throw new Error('Arquivo .env.example não encontrado na raiz do projeto.');
  }

  let envContent = fs.readFileSync(ENV_EXAMPLE_PATH, 'utf8');

  // Generate strong 256-bit SESSION_SECRET automatically for local installs
  const generatedSessionSecret = crypto.randomBytes(32).toString('hex');
  envContent = setOrUpdateEnvLine(envContent, 'SESSION_SECRET', generatedSessionSecret);
  envContent = setOrUpdateEnvLine(envContent, 'TRUST_PROXY', 'false');
  envContent = setOrUpdateEnvLine(envContent, 'SMTP_SEND_ENABLED', 'false');
  envContent = setOrUpdateEnvLine(envContent, 'APP_URL', 'http://localhost:3000');

  const isInteractive = Boolean(input.isTTY && output.isTTY);
  if (isInteractive) {
    const rl = readline.createInterface({ input, output });
    try {
      console.log('\n--- Configuração Inicial (.env local) ---');
      console.log('Pressione Enter para pular qualquer campo opcional (pode editar o .env depois).\n');

      const safeAsk = async (promptText) => {
        try {
          return (await rl.question(promptText)).trim();
        } catch {
          return '';
        }
      };

      const geminiKey = await safeAsk('GEMINI_API_KEY (chave da API Gemini): ');
      if (geminiKey) {
        envContent = setOrUpdateEnvLine(envContent, 'GEMINI_API_KEY', geminiKey);
      }

      const adminPass = await safeAsk(
        'ADMIN_PASSCODE (senha de login do painel, mín. 8 caracteres; Enter = definir na tela inicial): ',
      );
      if (adminPass) {
        envContent = setOrUpdateEnvLine(envContent, 'ADMIN_PASSCODE', adminPass);
      }

      const youtubeKey = await safeAsk(
        'YOUTUBE_API_KEY (opcional, para buscas do Radar no YouTube): ',
      );
      if (youtubeKey) {
        envContent = setOrUpdateEnvLine(envContent, 'YOUTUBE_API_KEY', youtubeKey);
      }
    } finally {
      rl.close();
    }
  } else {
    console.log('Modo não interativo detectado: .env criado com SESSION_SECRET automático.');
  }

  fs.writeFileSync(ENV_PATH, envContent, { encoding: 'utf8', mode: 0o600 });
  console.log('✓ Arquivo .env criado com SESSION_SECRET (256 bits) e TRUST_PROXY="false".');
}

main().catch((err) => {
  console.error('Erro ao configurar ambiente:', err instanceof Error ? err.message : err);
  process.exit(1);
});
