# Deploy CredVance com Supabase + Vercel

## 1. Variáveis de ambiente na Vercel

Configure para Production, Preview e Development conforme necessário:

- `NEXT_PUBLIC_SUPABASE_URL`: `https://ayjalnzpvmvmzftowjhc.supabase.co`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: a chave publishable fornecida para este projeto.
- `SUPABASE_SECRET_KEY`: chave secreta do projeto (`sb_secret_...`), exclusivamente no servidor. Nunca use prefixo `NEXT_PUBLIC_` nem a inclua no repositório.
- `SESSION_SECRET`: segredo aleatório forte com pelo menos 32 caracteres.
- `ADMIN_PASSCODE`: senha administrativa já usada pelo servidor, se aplicável.
- `GEMINI_API_KEY`: se o recurso de IA estiver habilitado.
- `APP_URL`: domínio público do site.

## 2. Preparar o banco Supabase

No painel do Supabase, abra SQL Editor, cole e execute o arquivo `supabase/migrations/202611300001_initial_schema.sql`.
Isso cria as tabelas, índices, políticas RLS, funções transacionais e o bucket privado `client-documents`.

## 3. Autenticação administrativa Google

Em Authentication > Providers, habilite Google e configure o OAuth Client ID e Client Secret do Google. Em Authentication > URL Configuration, inclua o domínio Vercel em Site URL / Redirect URLs (por exemplo `https://SEU-DOMINIO/**`). O e-mail autorizado permanece `wesleycorreacdm2023@gmail.com`.

## 4. Publicar

Envie os arquivos ao GitHub e importe o repositório na Vercel. Use `npm install` e `npm run build` como comandos de instalação/build. Depois de configurar as variáveis e executar o SQL, faça um novo deploy.

## 5. Persistência e documentos

O estado principal do sistema, carteiras, indicações e saques são armazenados em tabelas Supabase. Os documentos usam o bucket privado `client-documents` com URLs assinadas temporárias. A chave secreta é utilizada somente no servidor.

## 6. Migração de dados existentes

O ZIP de origem não contém uma pasta `data/` com o banco local nem exportação dos dados do banco anterior. Por isso, este pacote não inventa nem apaga registros antigos. Se houver um arquivo `data/credvance-store.json` e `data/documents/` de uma instalação anterior, faça backup antes de importar. Os novos registros passam a ser persistidos no Supabase após o deploy.
