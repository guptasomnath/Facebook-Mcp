/** Facebook Page lookups. */
import { graphGet, type Paged } from './graphClient.js';

export interface ManagedPage {
  id: string;
  name: string;
  /** Page access token. When fetched with a long-lived user token it does not expire on a timer. */
  access_token: string;
  instagram_business_account?: { id: string; username?: string };
}

/** All Pages the user can manage, with their tokens and linked Instagram account. */
export async function listManagedPages(userToken: string): Promise<ManagedPage[]> {
  const allPages: ManagedPage[] = [];
  let after: string | undefined;

  do {
    const response = await graphGet<Paged<ManagedPage>>('me/accounts', {
      accessToken: userToken,
      params: {
        fields: 'id,name,access_token,instagram_business_account{id,username}',
        limit: 100,
        after,
      },
    });
    allPages.push(...response.data);
    after = response.paging?.next ? response.paging.cursors?.after : undefined;
  } while (after);

  return allPages;
}
