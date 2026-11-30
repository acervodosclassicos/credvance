import fs from 'node:fs';
import path from 'node:path';
import { supabaseAdmin } from '../src/server/supabaseAdmin';

const dataRoot = path.resolve(process.cwd(), 'data');
const statePath = path.join(dataRoot, 'credvance-store.json');
if (!fs.existsSync(statePath)) {
  console.error('Nenhum data/credvance-store.json encontrado. Nenhum dado foi alterado.');
  process.exit(1);
}
const snapshot = JSON.parse(fs.readFileSync(statePath, 'utf8')) as {
  applications?: Array<{ id: string; documents?: Array<{ id: string; storagePath?: string }> }>;
};
const docsDir = path.join(dataRoot, 'documents');
let uploaded = 0;
if (fs.existsSync(docsDir)) {
  for (const application of snapshot.applications || []) {
    for (const document of application.documents || []) {
      if (document.storagePath) continue;
      const localFile = path.join(docsDir, `${document.id}.bin`);
      if (!fs.existsSync(localFile)) continue;
      const storagePath = `client-documents/${application.id}/${document.id}.bin`;
      const { error } = await supabaseAdmin.storage.from('client-documents').upload(storagePath, fs.readFileSync(localFile), {
        upsert: true,
        contentType: 'application/octet-stream',
      });
      if (error) throw error;
      document.storagePath = storagePath;
      uploaded++;
    }
  }
}
const { error } = await supabaseAdmin.from('cv_system_state').upsert({
  id: 'credvance-main-store', snapshot, updated_at: new Date().toISOString(),
});
if (error) throw error;
console.log(`Estado importado. Documentos copiados e vinculados: ${uploaded}.`);
