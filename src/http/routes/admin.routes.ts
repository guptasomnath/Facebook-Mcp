/** Admin dashboard: connection status, which pages the AI may use, recent publishes. */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { getDashboardData, setDefaultPage, setPageAiEnabled } from '../../services/admin.service.js';
import { endAdminSession, getAdminId, requireAdmin } from '../adminSession.js';
import { renderDashboard, renderLoginPage } from '../views/adminViews.js';

export const adminRouter = Router();

adminRouter.get('/', async (req, res) => {
  const adminId = getAdminId(req);
  if (!adminId) {
    res.send(renderLoginPage());
    return;
  }
  res.send(renderDashboard({ adminId, ...(await getDashboardData()) }));
});

adminRouter.post('/pages/:id/enable', requireAdmin, async (req, res) => {
  await setPageAiEnabled(pageIdFrom(req), true);
  res.redirect('/admin');
});

adminRouter.post('/pages/:id/disable', requireAdmin, async (req, res) => {
  await setPageAiEnabled(pageIdFrom(req), false);
  res.redirect('/admin');
});

adminRouter.post('/pages/:id/default', requireAdmin, async (req, res) => {
  await setDefaultPage(pageIdFrom(req));
  res.redirect('/admin');
});

adminRouter.post('/logout', (_req, res) => {
  endAdminSession(res);
  res.redirect('/admin');
});

/** Our internal page UUID from the URL (rejects anything else before it reaches the DB). */
function pageIdFrom(req: Request): string {
  return z.uuid().parse(req.params.id);
}
