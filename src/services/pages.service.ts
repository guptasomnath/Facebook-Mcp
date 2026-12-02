import { adminUrl } from '../config/env.js';
import { pagesRepo } from '../repositories/pages.repo.js';

/** Pages the AI is allowed to use (enabled by the admin). */
export async function listPagesForAi() {
  const pages = await pagesRepo.listAiEnabled();

  return {
    pages: pages.map((page) => ({
      pageId: page.fbPageId,
      name: page.name,
      isDefault: page.isDefault,
      instagram: page.igUserId ? { id: page.igUserId, username: page.igUsername } : null,
    })),
    note:
      pages.length === 0
        ? `No pages are enabled for AI yet. An admin must log in at ${adminUrl} and enable a page.`
        : undefined,
  };
}
