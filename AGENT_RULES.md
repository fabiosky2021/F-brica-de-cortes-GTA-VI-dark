# AGENT_RULES.md — Regras Obrigatórias para Agentes e Futuras Sessões

## 1. REGRA DE CONTINUIDADE
Em toda nova sessão, o agente deve obrigatoriamente ler:
1. `PROJECT_MEMORY.md`
2. `OPERATIONS_STATUS.md`
3. `PROJECT_CHANGELOG.md`
Nunca reiniciar a fábrica do zero se a infraestrutura e os dados já estiverem persistidos.

## 2. PROIBIÇÃO DE ALucINAÇÃO E DADOS FICTÍCIOS
- Nunca inventar timestamps, métricas, cortes ou aprovações.
- Todo material audiovisual deve passar por verificação de hash SHA-256 e auditoria do VERIFICADOR.
- Paródias geradas por IA ou ilustrações estáticas devem ser categorizadas imediatamente como `rejected_content_mismatch`.

## 3. SEGURANÇA DE DIREITOS AUTORAIS E COMERCIAIS
- A licença CC BY do publicador não substitui os direitos autorais da Rockstar Games / Take-Two Interactive sobre a propriedade intelectual de GTA VI.
- Toda monetização ou veiculação comercial de gameplay de GTA VI permanece pendente de aprovação expressa até validação documental.
- Fila de publicação permanece em `awaiting_approval` até despacho humano.

## 4. PROTEÇÃO DE SEGREDOS E VARIÁVEIS DE AMBIENTE
- Nunca expor chaves de API, senhas ou tokens (`SESSION_SECRET`, `YOUTUBE_API_KEY`, etc.) em chats ou arquivos públicos.
- Manter `SMTP_SEND_ENABLED="false"` por padrão.
