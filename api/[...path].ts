import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createExpressApp } from '../server';
import type { Request, Response } from 'express';

let appPromise: ReturnType<typeof createExpressApp> | undefined;
export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    appPromise ||= createExpressApp();
    const app = await appPromise;
    return app(req as unknown as Request, res as unknown as Response);
  } catch (error) {
    console.error('[Credvance API bootstrap failure]', error);
    if (!res.headersSent) {
      res.status(500).json({
        error: 'Falha ao inicializar a API.',
        diagnostic: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
