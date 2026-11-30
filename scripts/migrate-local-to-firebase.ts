import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';

const serviceJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
if (!serviceJson || !bucketName) throw new Error('Defina FIREBASE_SERVICE_ACCOUNT_JSON e FIREBASE_STORAGE_BUCKET antes da migração.');
const serviceAccount = JSON.parse(serviceJson) as Parameters<typeof cert>[0];
const app = getApps()[0] || initializeApp({ credential: cert(serviceAccount), storageBucket: bucketName });
const bucket = getStorage(app).bucket(bucketName);
const root = path.resolve(process.cwd(), 'data');
const statePath = path.join(root, 'credvance-store.json');
if (!fs.existsSync(statePath)) throw new Error('Arquivo data/credvance-store.json não encontrado. O ZIP fornecido não inclui os dados locais do servidor antigo.');

const state = JSON.parse(fs.readFileSync(statePath, 'utf8')) as { applications?: Array<{ id: string; documents?: Array<{ id: string; fileName: string; mimeType?: string; storagePath?: string }> }> };
let copied = 0;
for (const application of state.applications || []) {
  for (const document of application.documents || []) {
    const localPath = path.join(root, 'documents', `${document.id}.bin`);
    if (!fs.existsSync(localPath)) {
      console.warn(`Documento local ausente, mantendo metadados: ${document.id}`);
      continue;
    }
    const storagePath = `client-documents/${application.id}/${document.id}-${path.basename(document.fileName || 'documento')}`;
    await bucket.upload(localPath, { destination: storagePath, metadata: { contentType: document.mimeType || 'application/octet-stream', cacheControl: 'private, no-store' } });
    document.storagePath = storagePath;
    copied += 1;
  }
}
await bucket.file('system/credvance-state.json').save(JSON.stringify(state), { resumable: false, contentType: 'application/json', metadata: { cacheControl: 'no-store' } });
console.log(`Migração concluída: ${state.applications?.length || 0} solicitações e ${copied} documentos enviados ao Firebase.`);
