import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createExpressApp } from '../server';
import type { Request, Response } from 'express';

let appPromise: ReturnType<typeof createExpressApp> | undefined;
export default async function handler(req: VercelRequest, res: VercelResponse) {
  appPromise ||= createExpressApp();
  const app = await appPromise;
  return app(req as unknown as Request, res as unknown as Response);
}
